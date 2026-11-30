import * as THREE from 'three';

const GLB_MAGIC = 0x46546c67;

export async function fetchGlbBuffer(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Could not load ${url}: HTTP ${res.status}`);
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 12 || new DataView(buf).getUint32(0, true) !== GLB_MAGIC) {
    throw new Error(`${url} is not a GLB file`);
  }
  return buf;
}

/**
 * Minimal GLB reader for the exported container shells: one mesh, indexed triangle primitives,
 * POSITION / NORMAL / TEXCOORD_0, and a PBR material with embedded images.
 * Applies the node translation so vertices are recentered.
 */
export async function loadGLB(url) {
  const buf = await fetchGlbBuffer(url);
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const binStart = 20 + jsonLen + 8;
  const view = (i) => {
    const bv = json.bufferViews[i];
    return { off: binStart + (bv.byteOffset || 0), len: bv.byteLength };
  };
  const TYPES = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array };
  const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const accessor = (i) => {
    const a = json.accessors[i];
    const v = view(a.bufferView);
    const T = TYPES[a.componentType];
    const start = v.off + (a.byteOffset || 0);
    return new T(buf.slice(start, start + a.count * SIZES[a.type] * T.BYTES_PER_ELEMENT));
  };
  const texCache = {};
  const texture = async (ref, srgb) => {
    if (!ref) return null;
    const key = ref.index + (srgb ? 's' : 'l');
    if (texCache[key]) return texCache[key];
    const img = json.images[json.textures[ref.index].source];
    const v = view(img.bufferView);
    const blob = new Blob([new Uint8Array(buf, v.off, v.len)], { type: img.mimeType });
    const bmp = await createImageBitmap(blob, { imageOrientation: 'none' });
    const t = new THREE.Texture(bmp);
    t.flipY = false;
    t.anisotropy = 16;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    t.userData.bitmap = bmp;
    return (texCache[key] = t);
  };
  const out = [];
  for (const prim of json.meshes[0].primitives) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(accessor(prim.attributes.POSITION), 3));
    if (prim.attributes.NORMAL !== undefined) {
      g.setAttribute('normal', new THREE.BufferAttribute(accessor(prim.attributes.NORMAL), 3));
    }
    if (prim.attributes.TEXCOORD_0 !== undefined) {
      g.setAttribute('uv', new THREE.BufferAttribute(accessor(prim.attributes.TEXCOORD_0), 2));
    }
    g.setIndex(new THREE.BufferAttribute(accessor(prim.indices), 1));
    const m = json.materials[prim.material] || {};
    const pbr = m.pbrMetallicRoughness || {};
    const mat = new THREE.MeshStandardMaterial({
      map: await texture(pbr.baseColorTexture, true),
      normalMap: await texture(m.normalTexture, false),
      roughnessMap: await texture(pbr.metallicRoughnessTexture, false),
      metalnessMap: await texture(pbr.metallicRoughnessTexture, false),
      roughness: pbr.roughnessFactor ?? 1,
      metalness: pbr.metallicFactor ?? 1,
      side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    });
    const nd = (json.nodes || []).find((n) => n.mesh === 0);
    if (nd && nd.translation) {
      g.translate(nd.translation[0], nd.translation[1], nd.translation[2]);
    }
    g.computeBoundingBox();
    out.push({ geometry: g, material: mat });
  }
  return out;
}

/**
 * Average color of a texture's bitmap, for tinting distant stand-in boxes to match.
 */
export function avgColor(tex) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  g.drawImage(tex.userData.bitmap, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data;
  let r = 0;
  let gg = 0;
  let b = 0;
  for (let i = 0; i < d.length; i += 4) {
    r += d[i];
    gg += d[i + 1];
    b += d[i + 2];
  }
  const n = d.length / 4;
  return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
}

/**
 * Multi-node GLB reader for the sliced models: walks the scene's nodes (TRS),
 * builds every primitive with its PBR material.
 */
export async function loadGLBScene(url) {
  const buf = await fetchGlbBuffer(url);
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const bin = 20 + jsonLen + 8;
  const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array };
  const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const acc = (i) => {
    const a = json.accessors[i];
    const bv = json.bufferViews[a.bufferView];
    const C = T[a.componentType];
    const o = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
    return new C(buf.slice(o, o + a.count * N[a.type] * C.BYTES_PER_ELEMENT));
  };
  const tex = {};
  const getTex = async (ref, srgb) => {
    if (!ref) return null;
    const k = ref.index + (srgb ? 's' : 'l');
    if (tex[k]) return tex[k];
    const img = json.images[json.textures[ref.index].source];
    const bv = json.bufferViews[img.bufferView];
    const bmp = await createImageBitmap(
      new Blob([new Uint8Array(buf, bin + (bv.byteOffset || 0), bv.byteLength)], { type: img.mimeType }),
      { imageOrientation: 'none' },
    );
    const t = new THREE.Texture(bmp);
    t.flipY = false;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return (tex[k] = t);
  };
  const mats = await Promise.all(
    (json.materials || []).map(async (m) => {
      const p = m.pbrMetallicRoughness || {};
      const c = p.baseColorFactor || [1, 1, 1, 1];
      const mr = await getTex(p.metallicRoughnessTexture, false);
      return new THREE.MeshStandardMaterial({
        color: new THREE.Color().setRGB(c[0], c[1], c[2]),
        map: await getTex(p.baseColorTexture, true),
        normalMap: await getTex(m.normalTexture, false),
        roughnessMap: mr,
        metalnessMap: mr,
        roughness: p.roughnessFactor ?? 1,
        metalness: p.metallicFactor ?? 1,
        side: THREE.DoubleSide,
        transparent: m.alphaMode === 'BLEND',
        alphaTest: m.alphaMode === 'MASK' ? (m.alphaCutoff ?? 0.5) : 0,
      });
    }),
  );
  const def = new THREE.MeshStandardMaterial({ color: '#888', roughness: 0.8 });
  const build = (ni) => {
    const nd = json.nodes[ni];
    const o = new THREE.Group();
    o.name = nd.name || '';
    if (nd.matrix) new THREE.Matrix4().fromArray(nd.matrix).decompose(o.position, o.quaternion, o.scale);
    if (nd.translation) o.position.fromArray(nd.translation);
    if (nd.rotation) o.quaternion.fromArray(nd.rotation);
    if (nd.scale) o.scale.fromArray(nd.scale);
    if (nd.mesh !== undefined) {
      for (const pr of json.meshes[nd.mesh].primitives) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(acc(pr.attributes.POSITION), 3));
        if (pr.attributes.NORMAL !== undefined) {
          g.setAttribute('normal', new THREE.BufferAttribute(acc(pr.attributes.NORMAL), 3));
        } else {
          g.computeVertexNormals();
        }
        if (pr.attributes.TEXCOORD_0 !== undefined) {
          g.setAttribute('uv', new THREE.BufferAttribute(acc(pr.attributes.TEXCOORD_0), 2));
        }
        if (pr.indices !== undefined) {
          g.setIndex(new THREE.BufferAttribute(acc(pr.indices), 1));
        }
        const me = new THREE.Mesh(g, mats[pr.material] || def);
        me.castShadow = me.receiveShadow = true;
        o.add(me);
      }
    }
    for (const c of nd.children || []) o.add(build(c));
    return o;
  };
  const root = new THREE.Group();
  for (const ni of json.scenes[json.scene || 0].nodes) root.add(build(ni));
  return root;
}

// Minimal GLB reader for the exported container shells: one mesh, indexed triangle primitives,
// POSITION / NORMAL / TEXCOORD_0, and a PBR material with embedded images.
window.loadGLB = async function (THREE, url) {
  const L = window.glbLog || (() => {}); const buf = await (await fetch(url)).arrayBuffer(); L('buf');
  const dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
  const binStart = 20 + jsonLen + 8;
  const view = (i) => { const bv = json.bufferViews[i]; return { off: binStart + (bv.byteOffset || 0), len: bv.byteLength }; };
  const TYPES = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array };
  const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const accessor = (i) => {
    const a = json.accessors[i], v = view(a.bufferView), T = TYPES[a.componentType];
    return new T(buf.slice(v.off + (a.byteOffset || 0), v.off + (a.byteOffset || 0) + a.count * SIZES[a.type] * T.BYTES_PER_ELEMENT));
  };
  const texCache = {};
  const texture = async (ref, srgb) => {
    if (!ref) return null;
    const key = ref.index + (srgb ? 's' : 'l');
    if (texCache[key]) return texCache[key];
    const img = json.images[json.textures[ref.index].source], v = view(img.bufferView);
    const bmp = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('image decode failed'));
      im.src = URL.createObjectURL(new Blob([new Uint8Array(buf, v.off, v.len)], { type: img.mimeType })); });
    L('tex ' + ref.index); const t = new THREE.Texture(bmp); t.flipY = false; t.anisotropy = 16;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true; t.userData.bitmap = bmp;
    return (texCache[key] = t);
  };
  const out = [];
  for (const prim of json.meshes[0].primitives) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(accessor(prim.attributes.POSITION), 3));
    if (prim.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(accessor(prim.attributes.NORMAL), 3));
    if (prim.attributes.TEXCOORD_0 !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(accessor(prim.attributes.TEXCOORD_0), 2));
    g.setIndex(new THREE.BufferAttribute(accessor(prim.indices), 1));
    const m = json.materials[prim.material] || {}, pbr = m.pbrMetallicRoughness || {};
    const mat = new THREE.MeshStandardMaterial({
      map: await texture(pbr.baseColorTexture, true),
      normalMap: await texture(m.normalTexture, false),
      roughnessMap: await texture(pbr.metallicRoughnessTexture, false),
      metalnessMap: await texture(pbr.metallicRoughnessTexture, false),
      roughness: pbr.roughnessFactor ?? 1, metalness: pbr.metallicFactor ?? 1,
      side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide
    });
    const nd = (json.nodes || []).find(n => n.mesh === 0); if (nd && nd.translation) g.translate(nd.translation[0], nd.translation[1], nd.translation[2]);
    g.computeBoundingBox(); L('prim'); out.push({ geometry: g, material: mat });
  }
  return out;
};

// Average color of a texture's bitmap, for tinting distant stand-in boxes to match.
window.avgColor = function (THREE, tex) {
  const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
  g.drawImage(tex.userData.bitmap, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data; let r = 0, gg = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4;
  return new THREE.Color().setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
};

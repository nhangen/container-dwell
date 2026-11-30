// Multi-node GLB reader for the sliced models: walks the scene's nodes (TRS), builds every primitive with its PBR material.
window.loadGLBScene = async function (THREE, url) {
  const buf = await (await fetch(url)).arrayBuffer(), dv = new DataView(buf);
  const jsonLen = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen))), bin = 20 + jsonLen + 8;
  const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }, N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const acc = (i) => { const a = json.accessors[i], bv = json.bufferViews[a.bufferView], C = T[a.componentType], o = bin + (bv.byteOffset || 0) + (a.byteOffset || 0);
    return new C(buf.slice(o, o + a.count * N[a.type] * C.BYTES_PER_ELEMENT)); };
  const tex = {}, getTex = async (ref, srgb) => {
    if (!ref) return null; const k = ref.index + (srgb ? 's' : 'l'); if (tex[k]) return tex[k];
    const img = json.images[json.textures[ref.index].source], bv = json.bufferViews[img.bufferView];
    const bmp = await createImageBitmap(new Blob([new Uint8Array(buf, bin + (bv.byteOffset || 0), bv.byteLength)], { type: img.mimeType }), { imageOrientation: 'none' });
    const t = new THREE.Texture(bmp); t.flipY = false; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
    return (tex[k] = t);
  };
  const mats = await Promise.all((json.materials || []).map(async (m) => { const p = m.pbrMetallicRoughness || {}, c = p.baseColorFactor || [1, 1, 1, 1];
    const mr = await getTex(p.metallicRoughnessTexture, false);
    return new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(c[0], c[1], c[2]), map: await getTex(p.baseColorTexture, true), normalMap: await getTex(m.normalTexture, false),
      roughnessMap: mr, metalnessMap: mr, roughness: p.roughnessFactor ?? 1, metalness: p.metallicFactor ?? 1, side: THREE.DoubleSide,
      transparent: m.alphaMode === 'BLEND', alphaTest: m.alphaMode === 'MASK' ? (m.alphaCutoff ?? 0.5) : 0 }); }));
  const def = new THREE.MeshStandardMaterial({ color: '#888', roughness: 0.8 });
  const build = (ni) => { const nd = json.nodes[ni], o = new THREE.Group(); o.name = nd.name || '';
    if (nd.matrix) new THREE.Matrix4().fromArray(nd.matrix).decompose(o.position, o.quaternion, o.scale);
    if (nd.translation) o.position.fromArray(nd.translation); if (nd.rotation) o.quaternion.fromArray(nd.rotation); if (nd.scale) o.scale.fromArray(nd.scale);
    if (nd.mesh !== undefined) for (const pr of json.meshes[nd.mesh].primitives) { const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(acc(pr.attributes.POSITION), 3));
      if (pr.attributes.NORMAL !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(acc(pr.attributes.NORMAL), 3)); else g.computeVertexNormals();
      if (pr.attributes.TEXCOORD_0 !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(acc(pr.attributes.TEXCOORD_0), 2));
      if (pr.indices !== undefined) g.setIndex(new THREE.BufferAttribute(acc(pr.indices), 1));
      const me = new THREE.Mesh(g, mats[pr.material] || def); me.castShadow = me.receiveShadow = true; o.add(me); }
    for (const c of nd.children || []) o.add(build(c)); return o; };
  const root = new THREE.Group(); for (const ni of json.scenes[json.scene || 0].nodes) root.add(build(ni)); return root;
};

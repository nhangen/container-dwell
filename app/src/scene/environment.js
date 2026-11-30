import * as THREE from 'three';

export const VIEW_PRESETS = {
  harbor: {
    pos: [-700, 430, 5000],
    lookAt: [330, -30, 1350],
    sunTarget: [0, 0, 1500],
    shadowBounds: { left: -3400, right: 3400, top: 3400, bottom: -3400 },
  },
  quay: {
    pos: [-150, 40, 1600],
    lookAt: [150, 16, 760],
    sunTarget: [100, 0, 900],
    shadowBounds: { left: -900, right: 900, top: 900, bottom: -900 },
  },
};

export function createEnvironment(canvas, width, height) {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  if (!gl) {
    return null;
  }

  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.78;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, width / height, 1, 90000);

  const sunDir = new THREE.Vector3(-0.9, 0.045, 0.42).normalize();
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sun: { value: sunDir } },
    vertexShader:
      'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 sun; varying vec3 d; void main(){ vec3 n = normalize(d); float y = n.y;
      vec3 zen = vec3(0.03,0.05,0.10), mid = vec3(0.16,0.19,0.27), hor = vec3(0.80,0.44,0.26), low = vec3(0.14,0.14,0.17);
      vec3 c = y > 0.0 ? mix(hor, mix(mid, zen, smoothstep(0.12,0.7,y)), smoothstep(0.0,0.14,y)) : mix(hor, low, smoothstep(0.0,0.08,-y));
      float s = max(dot(n, sun), 0.0); c += vec3(1.0,0.62,0.32) * (pow(s, 6.0) * 0.55 + pow(s, 64.0) * 1.2) + vec3(1.0,0.9,0.75) * pow(s, 900.0) * 8.0;
      gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(80000, 48, 24), skyMat);
  scene.add(sky);

  const pm = new THREE.PMREMGenerator(renderer);
  const room = new THREE.Scene();
  room.add(new THREE.Mesh(new THREE.SphereGeometry(80000, 48, 24), skyMat.clone()));
  scene.environment = pm.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.7;
  pm.dispose();

  scene.fog = new THREE.FogExp2('#5b4c55', 0.00016);

  scene.add(new THREE.HemisphereLight('#7f93b8', '#2b2520', 1.1));
  const sun = new THREE.DirectionalLight('#ffa866', 3.0);
  sun.position.copy(sunDir).multiplyScalar(200);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const sc = sun.shadow.camera;
  sc.left = -3400;
  sc.right = 3400;
  sc.top = 3400;
  sc.bottom = -3400;
  sc.near = 100;
  sc.far = 14000;
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 1.2;
  scene.add(sun);
  scene.add(sun.target);
  sun.target.position.set(150, 0, 0);

  const fill = new THREE.DirectionalLight('#8fa6cc', 0.6);
  fill.position.set(800, 400, -600);
  scene.add(fill);

  const std = (c, r = 0.8, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const add = (geo, mat, x = 0, y = 0, z = 0, parent = scene) => {
    const o = new THREE.Mesh(geo, mat);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    parent.add(o);
    return o;
  };

  // Water with a procedural ripple normal map.
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d');
  const img = g.createImageData(512, 512);
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const a =
        Math.sin(x * 0.11 + Math.sin(y * 0.05) * 2) +
        Math.sin(y * 0.23 + x * 0.03) * 0.7 +
        Math.sin((x + y) * 0.37) * 0.35;
      const b = Math.cos(y * 0.09 + Math.sin(x * 0.07) * 2) + Math.cos(x * 0.29 - y * 0.05) * 0.6;
      const i = (y * 512 + x) * 4;
      img.data[i] = 128 + a * 30;
      img.data[i + 1] = 128 + b * 30;
      img.data[i + 2] = 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const nt = new THREE.CanvasTexture(cv);
  nt.wrapS = nt.wrapT = THREE.RepeatWrapping;
  nt.repeat.set(2700, 2700);
  const waterMat = new THREE.MeshStandardMaterial({
    color: '#2a5566',
    roughness: 0.14,
    metalness: 0.4,
    normalMap: nt,
    normalScale: new THREE.Vector2(0.35, 0.35),
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.receiveShadow = true;
  scene.add(water);

  return { renderer, scene, camera, sun, sunDir, waterMat, std, add };
}

export function setCameraView(env, view) {
  const preset = VIEW_PRESETS[view] || VIEW_PRESETS.harbor;
  env.camera.position.set(...preset.pos);
  env.camera.lookAt(...preset.lookAt);
  env.camera.updateMatrixWorld();

  env.sun.target.position.set(...preset.sunTarget);
  env.sun.position.copy(env.sun.target.position).addScaledVector(env.sunDir, 6000);
  Object.assign(env.sun.shadow.camera, preset.shadowBounds);
  env.sun.shadow.camera.updateProjectionMatrix();
}

export function addLampGlows(scene, lamps, lampM, camera) {
  const gc = document.createElement('canvas');
  gc.width = gc.height = 128;
  const gg = gc.getContext('2d');
  const grd = gg.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,220,160,1)');
  grd.addColorStop(0.25, 'rgba(255,190,120,0.45)');
  grd.addColorStop(1, 'rgba(255,170,90,0)');
  gg.fillStyle = grd;
  gg.fillRect(0, 0, 128, 128);
  const glowMat = new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(gc),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
    fog: false,
  });
  const blueGlow = glowMat.clone();
  blueGlow.color.set('#6fb8ff');
  const cp = camera.position;
  lamps.forEach((l) => {
    const sp = new THREE.Sprite(l.material === lampM ? glowMat : blueGlow);
    sp.position.copy(l.position);
    const s = l.material === lampM ? 60 : 14;
    sp.scale.set(s, s, 1);
    scene.add(sp);
  });
  lamps
    .filter((l) => l.material === lampM)
    .sort((a, b) => a.position.distanceTo(cp) - b.position.distanceTo(cp))
    .slice(0, 14)
    .forEach((l) => {
      const pl = new THREE.PointLight('#ffc98a', 60000, 260, 2);
      pl.position.copy(l.position);
      pl.position.y -= 4;
      scene.add(pl);
    });
}

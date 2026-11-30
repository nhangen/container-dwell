import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
s = open('scene-head.html').read()
head = s[:s.index('const BOX =')]
head = head.replace('<script src="./three.js"></script>', '<script src="./three.js"></script><script src="./models2.js"></script><script src="./glb2.js"></script><script src="./glbscene.js"></script>'
  '<script>window.onerror=(m,s,l)=>{document.getElementById("out").textContent+="ERR "+m+" @"+l};window.onunhandledrejection=e=>{document.getElementById("out").textContent+="REJ "+(e.reason&&e.reason.stack||e.reason)}</script>')
for a, b in [("0.5, 2000)", "1, 90000)"),
             ("new THREE.Vector3(0.82, 0.045, -0.57)", "new THREE.Vector3(-0.9, 0.045, 0.42)"),
             ("SphereGeometry(900, 48, 24), skyMat)", "SphereGeometry(80000, 48, 24), skyMat)"),
             ("SphereGeometry(900, 48, 24), skyMat.clone()", "SphereGeometry(80000, 48, 24), skyMat.clone()"),
             ("FogExp2('#4a4652', 0.0030)", "FogExp2('#5b4c55', 0.00016)"),
             ("sc.left = -220; sc.right = 220; sc.top = 160; sc.bottom = -160; sc.near = 10; sc.far = 500; sun.shadow.bias = -0.0004;",
              "sc.left = -3400; sc.right = 3400; sc.top = 3400; sc.bottom = -3400; sc.near = 100; sc.far = 14000; sun.shadow.bias = -0.0002; sun.shadow.normalBias = 1.2;"),
             ("sun.shadow.mapSize.set(4096, 4096)", "sun.shadow.mapSize.set(8192, 8192)"),
             ("fill.position.set(-80, 40, 60)", "fill.position.set(800, 400, -600)"),
             ("PlaneGeometry(2000, 2000)", "PlaneGeometry(90000, 90000)"),
             ("nt.repeat.set(60, 60)", "nt.repeat.set(2700, 2700)")]:
    assert a in head, a
    head = head.replace(a, b)
k = head.index('<script>\nconst W'); head = head[:k] + '<script>\n(async () => {' + head[k + 9:]
tail = r'''
const gc = document.createElement('canvas'); gc.width = gc.height = 128; const gg = gc.getContext('2d');
const grd = gg.createRadialGradient(64, 64, 0, 64, 64, 64); grd.addColorStop(0, 'rgba(255,220,160,1)'); grd.addColorStop(0.25, 'rgba(255,190,120,0.45)'); grd.addColorStop(1, 'rgba(255,170,90,0)');
gg.fillStyle = grd; gg.fillRect(0, 0, 128, 128);
const glowMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
const blueGlow = glowMat.clone(); blueGlow.color.set('#6fb8ff');
const cp = camera.position;
lamps.forEach(l => { const sp = new THREE.Sprite(l.material === lampM ? glowMat : blueGlow); sp.position.copy(l.position); const s = l.material === lampM ? 60 : 14; sp.scale.set(s, s, 1); scene.add(sp); });
lamps.filter(l => l.material === lampM).sort((a, b) => a.position.distanceTo(cp) - b.position.distanceTo(cp)).slice(0, 14)
  .forEach(l => { const pl = new THREE.PointLight('#ffc98a', 60000, 260, 2); pl.position.copy(l.position); pl.position.y -= 4; scene.add(pl); });
renderer.render(scene, camera);
const proj = v => { const p = v.clone().project(camera); return [Math.round((p.x + 1) / 2 * W), Math.round((1 - p.y) / 2 * H), p.z < 1 ? 1 : 0]; };
document.getElementById('out').textContent = 'BERTHS=' + JSON.stringify(berthPts.map(proj)) + ' TERMS=' + JSON.stringify(termPts.map(t => [t.id, ...proj(t.p)])) + ' N=' + window.__boxes + ' NEAR=' + window.__near;
})();
</script></body></html>'''
open('scene6.html', 'w').write(head + open('body6.js').read() + open('anim6.js').read() + tail)

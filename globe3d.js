"use strict";
/* 3D-Ansicht: Erde, Sonne, Mond und Bahnen (Three.js r147, klassischer Build).
   Bezugssystem: äquatorial-inertial (x = Frühlingspunkt, y = Himmelsnordpol). Die Erde dreht sich darin,
   Sonne und Mond stehen bei ihrer Rektaszension/Deklination. Alles nicht maßstäblich. */
(function () {
  if (typeof THREE === "undefined") return;
  const V3 = THREE.Vector3;
  const EPS = 23.439 * RAD;
  const eq = (ra, dec) => new V3(Math.cos(dec * RAD) * Math.cos(ra * RAD), Math.sin(dec * RAD), -Math.cos(dec * RAD) * Math.sin(ra * RAD));

  let renderer, scene, camera, controls, world, earthGroup, earthMesh, earthMat, atmoMat;
  let moonMesh, moonMat, sunMesh, sunSprite, eclRing, moonRing, visRing, mkSun, mkMoon, lineSun, lineMoon, grid;
  let lblEarth, lblSun, lblMoon;
  let inited = false, viewKind = "earth", prevSun = null, sizeW = 800, sizeH = 500;
  const NR = 128;

  /* ---------- Shader ---------- */
  const EARTH_VS = `varying vec2 vUv; varying vec3 vN;
    void main(){ vUv = uv; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const EARTH_FS = `uniform sampler2D map; uniform vec3 sunDir; uniform vec3 moonDir; uniform float showVis;
    varying vec2 vUv; varying vec3 vN;
    float shade(float h){            // Sonnenhöhe in Grad -> Deckkraft (wie in der 2D-Karte)
      if (h >= 0.0) return 0.0;
      if (h > -6.0)  return mix(0.0, 0.28, -h / 6.0);
      if (h > -12.0) return mix(0.28, 0.46, (-h - 6.0) / 6.0);
      if (h > -18.0) return mix(0.46, 0.60, (-h - 12.0) / 6.0);
      return mix(0.60, 0.68, clamp((-h - 18.0) / 72.0, 0.0, 1.0));
    }
    void main(){
      vec3 n = normalize(vN);
      vec3 c = texture2D(map, vUv).rgb;
      float hs = degrees(asin(clamp(dot(n, sunDir), -1.0, 1.0)));
      c = mix(c, vec3(3.0, 6.0, 28.0) / 255.0, shade(hs));
      float hm = degrees(asin(clamp(dot(n, moonDir), -1.0, 1.0)));
      float t = clamp(hm + 0.5, 0.0, 1.0); t = t * t * (3.0 - 2.0 * t);
      c = mix(c, vec3(90.0, 170.0, 255.0) / 255.0, 0.26 * t * showVis);
      gl_FragColor = vec4(c, 1.0);
    }`;
  const ATMO_VS = `varying vec3 vNv; varying vec3 vNw;
    void main(){ vNv = normalize(normalMatrix * normal); vNw = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
  const ATMO_FS = `uniform vec3 sunDir; varying vec3 vNv; varying vec3 vNw;
    void main(){
      float i = pow(max(0.62 - dot(normalize(vNv), vec3(0.0, 0.0, 1.0)), 0.0), 3.0);
      float l = smoothstep(-0.35, 0.35, dot(normalize(vNw), sunDir));
      gl_FragColor = vec4(vec3(0.3, 0.6, 1.0) * i * l * 1.6, 1.0);
    }`;
  const MOON_FS = `uniform sampler2D map; uniform vec3 sunDir; varying vec2 vUv; varying vec3 vN;
    void main(){
      float l = clamp(dot(normalize(vN), sunDir), 0.0, 1.0);
      vec3 c = texture2D(map, vUv).rgb;
      gl_FragColor = vec4(c * (0.03 + 0.97 * pow(l, 0.75)), 1.0);
    }`;

  /* ---------- Hilfsfunktionen ---------- */
  function moonTexture() {   // einfache prozedurale Mondoberfläche (Maria + Krater)
    const c = document.createElement("canvas"); c.width = 512; c.height = 256;
    const g = c.getContext("2d");
    g.fillStyle = "#b4b1a8"; g.fillRect(0, 0, 512, 256);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(70,72,80,${0.18 + rnd() * 0.25})`;
      g.beginPath(); g.ellipse(120 + rnd() * 280, 40 + rnd() * 170, 14 + rnd() * 46, 10 + rnd() * 30, rnd() * 3, 0, 7); g.fill();
    }
    for (let i = 0; i < 260; i++) {
      const x = rnd() * 512, y = rnd() * 256, r = 1 + rnd() * 5;
      g.strokeStyle = `rgba(235,235,225,${0.15 + rnd() * 0.3})`; g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.stroke();
    }
    return new THREE.CanvasTexture(c);
  }
  function glowTexture() {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(255,248,200,1)"); gr.addColorStop(0.18, "rgba(255,220,110,.7)"); gr.addColorStop(1, "rgba(255,190,60,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  }
  const lineObj = (n, color, opacity) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    return new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
  };
  const makeLabel = text => {
    const d = document.createElement("div"); d.className = "lbl"; d.textContent = text;
    document.getElementById("labels").appendChild(d); return d;
  };
  function placeLabel(el, posLocal, dy) {
    const p = posLocal.clone().applyMatrix4(world.matrixWorld).project(camera);
    el.style.display = p.z < 1 ? "block" : "none";
    el.style.left = (p.x * 0.5 + 0.5) * sizeW + "px";
    el.style.top = (-p.y * 0.5 + 0.5) * sizeH + (dy || 0) + "px";
  }

  /* ---------- Aufbau ---------- */
  function init() {
    const cv3 = document.getElementById("cv3");
    renderer = new THREE.WebGLRenderer({ canvas: cv3, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(sizeW, sizeH, true);
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x03050a);
    camera = new THREE.PerspectiveCamera(40, sizeW / sizeH, 0.05, 4000);
    controls = new THREE.OrbitControls(camera, cv3);
    controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false;

    // Sterne
    const sp = new Float32Array(2400 * 3);
    for (let i = 0; i < 2400; i++) {
      const v = new V3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize().multiplyScalar(2500);
      sp.set([v.x, v.y, v.z], i * 3);
    }
    const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xa8b4cc, size: 1.6, sizeAttenuation: false })));

    world = new THREE.Group(); scene.add(world);
    earthGroup = new THREE.Group(); world.add(earthGroup);

    const tex = new THREE.TextureLoader().load("map.jpg");
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    earthMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, sunDir: { value: new V3(1, 0, 0) }, moonDir: { value: new V3(0, 0, 1) }, showVis: { value: 1 } },
      vertexShader: EARTH_VS, fragmentShader: EARTH_FS
    });
    earthMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 64), earthMat);
    earthGroup.add(earthMesh);

    atmoMat = new THREE.ShaderMaterial({
      uniforms: { sunDir: { value: new V3(1, 0, 0) } }, vertexShader: ATMO_VS, fragmentShader: ATMO_FS,
      side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
    });
    earthGroup.add(new THREE.Mesh(new THREE.SphereGeometry(1.06, 64, 32), atmoMat));

    // Gitter (dreht mit der Erde)
    const gp = [];
    const pt = (lon, lat) => { const a = lon * RAD, b = lat * RAD, r = 1.002; return [r * Math.cos(a) * Math.cos(b), r * Math.sin(b), -r * Math.sin(a) * Math.cos(b)]; };
    for (let lat = -60; lat <= 60; lat += 30) for (let lon = 0; lon < 360; lon += 4) gp.push(...pt(lon, lat), ...pt(lon + 4, lat));
    for (let lon = 0; lon < 360; lon += 30) for (let lat = -90; lat < 90; lat += 4) gp.push(...pt(lon, lat), ...pt(lon, lat + 4));
    const gg = new THREE.BufferGeometry(); gg.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3));
    grid = new THREE.LineSegments(gg, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2 }));
    earthMesh.add(grid);

    // Markierungen auf der Erdoberfläche
    mkSun = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffe066 }));
    mkMoon = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 8), new THREE.MeshBasicMaterial({ color: 0x9ad0ff }));
    earthGroup.add(mkSun, mkMoon);
    visRing = lineObj(97, 0x96cdff, 0.95); earthGroup.add(visRing);

    // Sonne
    sunMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: 0xfff1b0 }));
    sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    world.add(sunMesh, sunSprite);

    // Mond
    moonMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: moonTexture() }, sunDir: { value: new V3(1, 0, 0) } },
      vertexShader: EARTH_VS, fragmentShader: MOON_FS
    });
    moonMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), moonMat);
    world.add(moonMesh);

    // Bahnen: Ekliptik (scheinbare Sonnenbahn / Erdbahn) und Mondbahn
    eclRing = lineObj(NR + 1, 0xffc844, 0.65);
    const ep = eclRing.geometry.attributes.position, u = new V3(1, 0, 0), v = new V3(0, Math.sin(EPS), -Math.cos(EPS));
    for (let i = 0; i <= NR; i++) {
      const a = i / NR * Math.PI * 2, q = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      ep.setXYZ(i, q.x, q.y, q.z);
    }
    world.add(eclRing);
    moonRing = lineObj(NR + 1, 0x8cc8ff, 0.8); world.add(moonRing);
    lineSun = lineObj(2, 0xffd966, 0.35); lineMoon = lineObj(2, 0x8cc8ff, 0.35);
    world.add(lineSun, lineMoon);
    for (const o of [eclRing, moonRing, lineSun, lineMoon, visRing]) o.frustumCulled = false;

    lblEarth = makeLabel("Erde"); lblSun = makeLabel("Sonne"); lblMoon = makeLabel("Mond");
    inited = true;
    resetCamera();
  }

  function resetCamera() {
    if (!inited) return;
    const s = state(), sV = eq(s.sun.ra, s.sun.dec);
    controls.target.set(0, 0, 0);
    if (viewKind === "earth") {
      camera.position.copy(sV).multiplyScalar(14).add(new V3(0, 4.5, 0));
      controls.minDistance = 1.4; controls.maxDistance = 90;
    } else {
      camera.position.set(0, 40, 105);
      controls.minDistance = 14; controls.maxDistance = 700;
    }
    prevSun = null; controls.update();
  }

  window.resize3d = function (w, h) {
    sizeW = w; sizeH = h;
    if (!inited) return;
    renderer.setSize(w, h, true); camera.aspect = w / h; camera.updateProjectionMatrix();
  };

  /* ---------- pro Frame ---------- */
  window.render3d = function () {
    if (!inited) init();
    const s = state();
    const sys = viewKind === "system";
    const showMoon = document.getElementById("optMoon").checked;
    const sV = eq(s.sun.ra, s.sun.dec), mV = eq(s.mn.ra, s.mn.dec);

    world.rotation.x = sys ? -EPS : 0;           // Systemansicht: Ekliptik waagerecht, Erdachse geneigt
    world.updateMatrixWorld(true);
    const earthScale = sys ? 4 : 1, D = sys ? 70 : 30, Dm = sys ? 10 : 8, moonR = sys ? 1 : 0.34;
    const earthPos = sys ? sV.clone().multiplyScalar(-D) : new V3();
    earthGroup.position.copy(earthPos); earthGroup.scale.setScalar(earthScale);
    earthMesh.rotation.y = (s.sun.ra - s.sunLon) * RAD;   // Greenwich-Winkel: Subsolarpunkt wie in 2D

    const sW = sV.clone().applyQuaternion(world.quaternion), mW = mV.clone().applyQuaternion(world.quaternion);
    earthMat.uniforms.sunDir.value.copy(sW); earthMat.uniforms.moonDir.value.copy(mW);
    earthMat.uniforms.showVis.value = showMoon && document.getElementById("optMoonVis").checked ? 1 : 0;
    atmoMat.uniforms.sunDir.value.copy(sW); moonMat.uniforms.sunDir.value.copy(sW);
    grid.visible = document.getElementById("optGrid").checked;

    // Sonne
    const sunPos = sys ? new V3() : sV.clone().multiplyScalar(D);
    sunMesh.position.copy(sunPos); sunMesh.scale.setScalar(sys ? 7 : 1.2);
    sunSprite.position.copy(sunPos); sunSprite.scale.setScalar(sys ? 48 : 11);
    eclRing.scale.setScalar(D);

    // Mond
    const moonPos = earthPos.clone().addScaledVector(mV, Dm);
    moonMesh.visible = showMoon; moonMesh.position.copy(moonPos); moonMesh.scale.setScalar(moonR);
    moonMesh.lookAt(earthPos.clone().applyMatrix4(world.matrixWorld)); moonMesh.rotateY(-Math.PI / 2);   // gebundene Rotation
    const showOrbit = showMoon && document.getElementById("optTrack").checked;
    moonRing.visible = showOrbit; moonRing.position.copy(earthPos);
    if (showOrbit) {
      const pa = moonRing.geometry.attributes.position;
      for (let i = 0; i <= NR; i++) {
        const mm = moonAt(s.eff + i / NR * 27.321662 * DAY), q = eq(mm.ra, mm.dec).multiplyScalar(Dm);
        pa.setXYZ(i, q.x, q.y, q.z);
      }
      pa.needsUpdate = true;
    }

    // Verbindungslinien Erde-Sonne / Erde-Mond
    let pa = lineSun.geometry.attributes.position; pa.setXYZ(0, earthPos.x, earthPos.y, earthPos.z); pa.setXYZ(1, sunPos.x, sunPos.y, sunPos.z); pa.needsUpdate = true;
    pa = lineMoon.geometry.attributes.position; pa.setXYZ(0, earthPos.x, earthPos.y, earthPos.z); pa.setXYZ(1, moonPos.x, moonPos.y, moonPos.z); pa.needsUpdate = true;
    lineMoon.visible = showMoon;

    // Subpunkte und Mond-Sichtbarkeitsgrenze (Großkreis 90° um den Mond-Subpunkt)
    mkSun.position.copy(sV).multiplyScalar(1.012);
    mkMoon.visible = showMoon; mkMoon.position.copy(mV).multiplyScalar(1.012);
    const showVis = showMoon && document.getElementById("optMoonVis").checked;
    visRing.visible = showVis;
    if (showVis) {
      const a = new V3().crossVectors(mV, new V3(0, 1, 0)).normalize(), b = new V3().crossVectors(mV, a);
      const pr = visRing.geometry.attributes.position;
      for (let i = 0; i <= 96; i++) {
        const t = i / 96 * Math.PI * 2, q = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t)).multiplyScalar(1.004);
        pr.setXYZ(i, q.x, q.y, q.z);
      }
      pr.needsUpdate = true;
    }

    // Kamera: Sonnenrichtung mitführen (nur Erde-Ansicht)
    if (!sys && document.getElementById("opt3follow").checked && prevSun) {
      const qq = new THREE.Quaternion().setFromUnitVectors(prevSun, sW);
      camera.position.sub(controls.target).applyQuaternion(qq).add(controls.target);
    }
    prevSun = sW.clone();

    controls.update();
    renderer.render(scene, camera);

    placeLabel(lblEarth, earthPos, sys ? 30 : 0); placeLabel(lblSun, sunPos, sys ? 0 : -14); placeLabel(lblMoon, moonPos, -14);
    lblMoon.style.display = showMoon && lblMoon.style.display !== "none" ? "block" : "none";
    return s;
  };

  /* ---------- Bedienung ---------- */
  const $id = id => document.getElementById(id);
  function setMode(is3) {
    try {
      if (is3 && !inited) init();
    } catch (err) {
      alert("3D-Ansicht nicht verfügbar (WebGL): " + err.message);
      return;
    }
    mode3d = is3;
    document.querySelectorAll("#dimSeg button").forEach(b => b.classList.toggle("on", (b.dataset.d === "3") === is3));
    $id("cv").hidden = is3; $id("wrap3d").hidden = !is3;
    $id("grp3d").hidden = !is3; $id("grp2d").hidden = is3;
    resize();
    if (is3) resetCamera(); else dirty = true;
  }
  $id("dimSeg").addEventListener("click", e => { const b = e.target.closest("button"); if (b) setMode(b.dataset.d === "3"); });
  $id("v3Seg").addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    viewKind = b.dataset.v3;
    document.querySelectorAll("#v3Seg button").forEach(x => x.classList.toggle("on", x === b));
    $id("quick3d").hidden = viewKind === "system";
    $id("opt3follow").parentElement.hidden = viewKind === "system";
    resetCamera();
  });
  function aim(dirW) {
    const d = camera.position.distanceTo(controls.target);
    camera.position.copy(controls.target).addScaledVector(dirW.normalize(), d); controls.update();
  }
  $id("qSun").addEventListener("click", () => { const s = state(); aim(eq(s.sun.ra, s.sun.dec)); });
  $id("qNorth").addEventListener("click", () => aim(new V3(0, 1, 0.12)));
})();

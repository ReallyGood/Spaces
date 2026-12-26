/* 3D view over the same data as the plan. Plan cm (x east, y south) → three.js meters (x east, z south, y up). */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const M = v => v / 100;
const inPolyCm = ([x, y], poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++){ const [xi, yi] = poly[i], [xj, yj] = poly[j]; if (((yi > y) !== (yj > y)) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c } return c };
const EYE = 1.5, WALL_H = 2.7, CUT_H = 1.1, SILL = 0.9, HEAD = 2.1;
const CUT_PLANE = new THREE.Plane(new THREE.Vector3(0, -1, 0), CUT_H + 0.001);

function cssVar(name, fallback){ try { return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback } catch { return fallback } }

/* ---------- procedural textures (no image hosting needed) ---------- */
function canvasTex(draw, size = 256){
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); draw(g, size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const TEX = {
  wood: () => canvasTex((g, s) => { // planks 1m × 20cm, one texture = 1m
    const rows = 5, h = s / rows; for (let r = 0; r < rows; r++){ const off = (r % 2) * s * 0.45;
      for (let k = -1; k < 2; k++){ const l = 168 + ((r * 37 + k * 53) % 22); g.fillStyle = `rgb(${l},${l * 0.78 | 0},${l * 0.56 | 0})`; g.fillRect(off + k * s, r * h, s, h) }
      g.fillStyle = 'rgba(70,45,25,.35)'; g.fillRect(0, r * h, s, 1.5); g.fillRect(off % s, r * h, 1.5, h) }
    for (let i = 0; i < 260; i++){ g.fillStyle = `rgba(90,60,30,${Math.random() * 0.07})`; g.fillRect(Math.random() * s, Math.random() * s, 30 + Math.random() * 60, 1) } }),
  tile: (base = '#d9dcd8', line = 'rgba(0,0,0,.12)', n = 3) => canvasTex((g, s) => { g.fillStyle = base; g.fillRect(0, 0, s, s);
    g.strokeStyle = line; g.lineWidth = 2; for (let i = 0; i <= n; i++){ const p = i * s / n; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(s, p); g.stroke() } }),
};

function create(container, hooks){
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
  // the sun and the furniture stand still, so the shadow map is redrawn only when something it depends on changes (st.shadowDirty)
  renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.localClippingEnabled = true;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none';
  renderer.domElement.tabIndex = 0;

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8d8475, 1.1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff4e2, 1.9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; scene.add(sun); scene.add(sun.target);
  // image-based lighting: a neutral studio room as the environment, so lacquer, metal and glass reflect something.
  // three r160 has no scene.environmentIntensity, so the strength is set per material (envI) and refreshed on day/night.
  try { const pmrem = new THREE.PMREMGenerator(renderer); scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose() } catch (err){ console.warn('environment map unavailable', err) }
  const ENV_I = { day: 0.55, night: 0.14 };
  const envI = () => ENV_I[st?.sky] ?? ENV_I.day;
  const tuneEnv = root => root.traverse(o => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m && 'envMapIntensity' in m) m.envMapIntensity = envI() }) });

  const camO = new THREE.PerspectiveCamera(40, 1, 0.05, 500);
  const camW = new THREE.PerspectiveCamera(62, 1, 0.05, 500);
  const orbit = new OrbitControls(camO, renderer.domElement);
  orbit.enableDamping = true; orbit.dampingFactor = 0.09; orbit.maxPolarAngle = Math.PI * 0.47; orbit.minDistance = 2; orbit.maxDistance = 45;
  orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.PAN };

  const gStruct = new THREE.Group(), gCeil = new THREE.Group(), gItems = new THREE.Group(), gSel = new THREE.Group(), gMark = new THREE.Group();
  scene.add(gStruct, gCeil, gItems, gSel, gMark);

  const st = { view: 'overview', cut: true, active: false, structure: null, structKey: '', itemsKey: '', center: new THREE.Vector3(),
    span: 10, colliders: [], rooms: [], yaw: 0, pitch: 0, keys: new Set(), drag: null, anim: null, groups: new Map(), lastCam: '', sky: 'day', doors: true };

  /* ---------- sky: day (sun + clouds) / night (stars + moon), centered on the active camera ---------- */
  const SKY_R = 220, gSky = new THREE.Group(), gDay = new THREE.Group(), gNight = new THREE.Group(), gClouds = new THREE.Group();
  gSky.add(gDay, gNight); gDay.add(gClouds); scene.add(gSky);
  const skyU = { top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() } };
  const skyMat = new THREE.ShaderMaterial({ uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 mid; uniform vec3 bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.55, h)) : mix(mid, bot, smoothstep(0.0, 0.08, -h)); gl_FragColor = vec4(c, 1.0); }' });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 32, 20), skyMat); skyDome.renderOrder = -10; gSky.add(skyDome);
  const dirOf = (azDeg, elDeg) => { const a = azDeg * Math.PI / 180, e = elDeg * Math.PI / 180; // azimuth: 0 = north (−z), 90 = east (+x)
    return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)) };
  const glowTex = (inner, outer) => canvasTex((g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, inner); r.addColorStop(0.18, inner); r.addColorStop(0.35, outer); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, s, s) }, 128);
  const sprite = (tex, scale, pos, opacity = 1) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity })); m.scale.set(scale, scale, 1); m.position.copy(pos); m.renderOrder = -9; return m };
  // the sun sits low in the west-south-west, so it is visible from the western windows; the light comes from the same direction
  const CFG = window.SPACES_CONFIG || {};   // per-home settings from index.html; defaults keep the original look
  const SUN_DIR = dirOf(CFG.sunAz ?? 245, CFG.sunAlt ?? 32), MOON_DIR = dirOf(CFG.moonAz ?? 330, CFG.moonAlt ?? 28);
  const sunSprite = sprite(glowTex('rgba(255,253,240,1)', 'rgba(255,226,160,.35)'), 60, SUN_DIR.clone().multiplyScalar(SKY_R * 0.9)); gDay.add(sunSprite);
  const cloudTex = canvasTex((g, s) => { g.clearRect(0, 0, s, s); for (let i = 0; i < 9; i++){ const x = s * (0.2 + Math.random() * 0.6), y = s * (0.45 + Math.random() * 0.15), r = s * (0.12 + Math.random() * 0.14);
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.6, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, s, s) } }, 256);
  for (let i = 0; i < 18; i++){ const d = dirOf(i * 20 + Math.random() * 12, 9 + Math.random() * 22), m = sprite(cloudTex, 1, d.multiplyScalar(SKY_R * 0.8), 0.92); m.scale.set(46 + Math.random() * 40, 20 + Math.random() * 12, 1); gClouds.add(m) }
  { const n = 1600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++){ const d = dirOf(Math.random() * 360, Math.asin(Math.random()) * 180 / Math.PI * 0.98 + 1).multiplyScalar(SKY_R * 0.95); pos.set([d.x, d.y, d.z], i * 3); const b = 0.55 + Math.random() * 0.45; col.set([b, b, b * (0.92 + Math.random() * 0.1)], i * 3) }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    gNight.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 1.8, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false }))) }
  const moonParts = [];
  { const mp = MOON_DIR.clone().multiplyScalar(SKY_R * 0.85), glow = sprite(glowTex('rgba(235,240,255,.55)', 'rgba(150,170,220,.12)'), 46, mp); gNight.add(glow);
    const moon = new THREE.Mesh(new THREE.SphereGeometry(3.4, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf1efe6, fog: false })); moon.position.copy(mp); gNight.add(moon); moonParts.push(glow, moon) }
  /* structure.sky = {sunAz, sunAlt, moonAz, moonAlt} (degrees; azimuth 0 = plan north, 90 = east): where the sun and moon stand for this space */
  let skyKey = '';
  const setSkyDirs = sky => { const k = JSON.stringify(sky || null); if (k === skyKey) return; skyKey = k; const a = sky || {};
    SUN_DIR.copy(dirOf(a.sunAz ?? CFG.sunAz ?? 245, a.sunAlt ?? CFG.sunAlt ?? 32)); MOON_DIR.copy(dirOf(a.moonAz ?? CFG.moonAz ?? 330, a.moonAlt ?? CFG.moonAlt ?? 28));
    sunSprite.position.copy(SUN_DIR).multiplyScalar(SKY_R * 0.9); moonParts.forEach(m => m.position.copy(MOON_DIR).multiplyScalar(SKY_R * 0.85)) };
  const roomLights = new THREE.Group(); scene.add(roomLights);
  const SKY = {
    day: { top: 0x3f7fcf, mid: 0xa8cdee, bot: 0xdfe6e4, fog: 0xc9d9e3, hemi: [0xffffff, 0x8d8475, 0.75], light: [0xfff4e2, 1.9], dir: SUN_DIR, ground: 0xcfd3cc, ceil: 0.55, exposure: 1.05 },
    night: { top: 0x02040b, mid: 0x0d1a33, bot: 0x0b0f17, fog: 0x0b111c, hemi: [0x8197c8, 0x1a1d25, 0.34], light: [0xb7c6ee, 0.45], dir: MOON_DIR, ground: 0x2a2f33, ceil: 0.18, exposure: 1.0 },
  };
  scene.fog = new THREE.Fog(0xc9d9e3, 70, SKY_R * 0.95);
  /* ---------- materials ---------- */
  const mat = {
    wall: new THREE.MeshStandardMaterial({ color: 0xf0ece1, roughness: 0.92 }), // Tambour OW221P Hush White, the house default
    wallCap: new THREE.MeshStandardMaterial({ color: 0x2c3331, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }), // pushed back in depth: where a cap edge meets a wall face, the face wins (no dark hairline at CUT_H)
    glass: new THREE.MeshStandardMaterial({ color: 0xbcd6e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }),
    frame: new THREE.MeshStandardMaterial({ color: 0x3b4240, roughness: 0.6 }),
    door: new THREE.MeshStandardMaterial({ color: 0xf6f4ef, roughness: 0.7 }),
    doorClosed: new THREE.MeshStandardMaterial({ color: 0x6b5a48, roughness: 0.55 }),
    parapet: new THREE.MeshStandardMaterial({ color: 0xdcd9d2, roughness: 0.95 }),
    coping: new THREE.MeshStandardMaterial({ color: 0xe9dfca, roughness: 0.6 }),   // Jerusalem stone cap on the balcony curb
    railGlass: new THREE.MeshStandardMaterial({ color: 0x9fb2b2, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    railMetal: new THREE.MeshStandardMaterial({ color: 0x7c8286, roughness: 0.45, metalness: 0.35 }),
    ceiling: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.55 }),
    ground: new THREE.MeshStandardMaterial({ color: 0xcfd3cc, roughness: 1 }),
  };
  // finishes come from the shared library (window.SpacesFinish); textures repeat in world meters
  const FIN = window.SpacesFinish;
  const DEFAULT_FLOOR = { bathroom: 'porcelain-60-light', utility: 'porcelain-60-light', balcony: 'deck', storage: 'porcelain-60-light' };
  const finishCache = {};
  function finishMat(f){ f = FIN.normFinish(f); const k = JSON.stringify(f); if (finishCache[k]) return finishCache[k];
    const d = FIN.texDef(f.tex) || FIN.texDef('paint');
    if (d.kind === 'paint') return finishCache[k] = new THREE.MeshStandardMaterial({ color: new THREE.Color(f.color || d.base), roughness: 0.9 });
    const { canvas, span, spanV, rough, bump } = FIN.drawFinish(f, bump0(f) ? 256 : 1024);
    const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.repeat.set(100 / span, 100 / (spanV || span));
    if (f.rot){ t.center.set(0.5, 0.5); t.rotation = -f.rot * Math.PI / 180 }
    const mat = new THREE.MeshStandardMaterial({ map: t, roughness: f.roughness ?? rough });
    if (bump){ mat.bumpMap = t; mat.bumpScale = bump } // corduroy: light rakes across the ribs
    return finishCache[k] = mat }
  const bump0 = f => ['cord', 'weave', 'stucco'].includes((FIN.texDef(f.tex) || {}).kind);
  const floorFor = type => finishMat({ tex: DEFAULT_FLOOR[type] || 'oak-natural' });
  // planar UVs in world meters, so a tile or marble texture keeps its real size on every wall face
  function worldUV(mesh){ const geo = mesh.geometry, pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv, o = mesh.position;
    for (let i = 0; i < pos.count; i++){ const x = pos.getX(i) + o.x, y = pos.getY(i) + o.y, z = pos.getZ(i) + o.z, nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
      if (ny > 0.5) uv.setXY(i, x, -z); else if (nx > 0.5) uv.setXY(i, z, y); else uv.setXY(i, x, y) }
    uv.needsUpdate = true }
  /* ---------- helpers ---------- */
  const yawFor = (dx, dz) => Math.atan2(-dz, dx);
  function box(parent, w, h, d, x, y, z, material, opts = {}){
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y + h / 2, z); m.castShadow = opts.cast !== false; m.receiveShadow = true; parent.add(m); return m;
  }
  function cyl(parent, rx, rz, h, x, y, z, material, seg = 28){
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, h, seg), material);
    m.scale.set(rx * 2, 1, rz * 2); m.position.set(x, y + h / 2, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  }
  function disposeGroup(g){ g.traverse(o => { if (o.userData.shared) return; // meshes cloned from a cached GLB share its geometry and materials
    o.geometry?.dispose?.(); if (o.material && o.userData.ownMat) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()) }); g.clear() }

  /* ---------- structure ---------- */
  function buildStructure(structure){ st.dirty = st.shadowDirty = true;
    disposeGroup(gStruct); disposeGroup(gCeil); st.colliders = []; st.rooms = [];
    const g = structure.geometry, b = structure.bounds;
    st.center.set(M(b.x + b.w / 2), 0, M(b.y + b.h / 2)); st.span = Math.max(M(b.w), M(b.h));

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(SKY_R * 2.2, SKY_R * 2.2), mat.ground);
    ground.rotation.x = -Math.PI / 2; ground.position.set(st.center.x, -0.02, st.center.z); ground.receiveShadow = true; gStruct.add(ground);

    const finOf = r => { const o = st.finishes?.[r.id]; return { floor: o?.floor ?? r.finish?.floor ?? null, wall: o?.wall ?? r.finish?.wall ?? null } };
    const floor = (poly, type, ceilingH, finish) => {
      const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(M(x), -M(y))));
      const geo = new THREE.ShapeGeometry(shape); const f = new THREE.Mesh(geo, finish?.floor ? finishMat(finish.floor) : floorFor(type));
      f.rotation.x = -Math.PI / 2; f.position.y = 0.001; f.receiveShadow = true; gStruct.add(f);
      if (ceilingH){ const c = new THREE.Mesh(geo, mat.ceiling); c.rotation.x = -Math.PI / 2; c.position.y = ceilingH; gCeil.add(c) }
    };
    g.rooms.forEach(r => { floor(r.polygon, r.type, M(r.ceilingHeight || 260), finOf(r));
      const cx = r.polygon.reduce((s, p) => s + p[0], 0) / r.polygon.length, cy = r.polygon.reduce((s, p) => s + p[1], 0) / r.polygon.length;
      st.rooms.push({ id: r.id, name: r.name, poly: r.polygon, cx: r.labelAt?.[0] ?? cx, cy: r.labelAt?.[1] ?? cy }) });
    g.outdoor.forEach(o => { floor(o.polygon, 'balcony', 0, finOf(o)); st.rooms.push({ id: o.id, name: o.name, poly: o.polygon, cx: o.labelAt[0], cy: o.labelAt[1], outdoor: true }) });

    const H = WALL_H; st.upperMeshes = []; st.leafMeshes = []; // walls are always built full height; the cutaway hides their upper parts per view
    const wallMats = [mat.wall, mat.wall, mat.wallCap, mat.wall, mat.wall, mat.wall]; // +y face = section cap
    // wall faces take the finish of the room they face (room.finish.wall), so a dark bathroom doesn't paint the corridor
    const finishRooms = [...g.rooms, ...g.outdoor].filter(r => finOf(r).wall), WF = st.wallFinishes || {};
    const faceFin = (px, pz) => { const r = finishRooms.find(r => inPolyCm([px * 100, pz * 100], r.polygon)); return r ? finOf(r).wall : null };
    const faceMat = (px, pz) => { const f = faceFin(px, pz); return f ? finishMat(f) : mat.wall };
    st.wallMeshes = [];
    const allSpaces = [...g.rooms, ...g.outdoor];
    const roomAt = (px, pz) => allSpaces.find(r => inPolyCm([px * 100, pz * 100], r.polygon));
    const cutsOf = (wall, horiz) => { const [x, y, w, h] = wall.rect, out = new Set(wall.splits || []);
      for (const r of allSpaces) for (const [vx, vy] of r.polygon){ if (horiz ? (vy >= y - 1.5 && vy <= y + h + 1.5) : (vx >= x - 1.5 && vx <= x + w + 1.5)) out.add(horiz ? vx : vy) }
      return [...out].sort((a, b) => a - b) };
    /* Walls are built from separate boxes (cut at room corners and at CUT_H for the cutaway). Where two boxes only touch, the end face of one
       (its own finish, or the darker cap) flickers through the joint as a hairline. Neighbouring boxes therefore overlap by 1 cm, so those
       end faces sit inside the other box; the overlapping front faces have the same finish. The upper part reaches 1 cm below CUT_H. */
    const seg = (x0, z0, x1, z1, y0, y1, material, wref) => {
      if (y0 < CUT_H - 0.011 && y1 > CUT_H + 0.001){ seg(x0, z0, x1, z1, y0, CUT_H, material, wref); seg(x0, z0, x1, z1, CUT_H - 0.01, y1, material, wref); return }
      const w = Math.max(0.001, x1 - x0), d = Math.max(0.001, z1 - z0), h = y1 - y0; if (h <= 0) return;
      if (!material){ const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, e = 0.03;
        // keys, most specific first: wall:side:room:zone (zone = part between wall.splits), wall:side:room
        const sideF = (s, px, pz) => { const r = wref && roomAt(px, pz); if (!r) return faceFin(px, pz);
          return WF[`${wref.id}:${s}:${r.id}:${wref.zone}`] || WF[`${wref.id}:${s}:${r.id}`] || faceFin(px, pz) };
        // face order: +x, −x, +y (section cap), −y, +z, −z. Sides across the thickness: 'n' (−) / 'p' (+); the two ends along the wall: 'a' (start) / 'b' (end)
        const F = (finishRooms.length || wref) ? (wref ? (wref.horiz
            ? [sideF('b', x1 + e, cz), sideF('a', x0 - e, cz), null, null, sideF('p', cx, z1 + e), sideF('n', cx, z0 - e)]
            : [sideF('p', x1 + e, cz), sideF('n', x0 - e, cz), null, null, sideF('b', cx, z1 + e), sideF('a', cx, z0 - e)])
          : [faceFin(x1 + e, cz), faceFin(x0 - e, cz), null, null, faceFin(cx, z1 + e), faceFin(cx, z0 - e)]) : null;
        if (F){ material = F.map((f, i) => i === 2 ? mat.wallCap : f ? finishMat(f) : mat.wall);
          // height bands: a face finish may carry bands:[{to:cm, tex, color?, rot?}, …] from the floor up (tiles to 145 with a decor band, a dado);
          // the face's own finish shows above the last band. Each band is a thin skin 2 mm in front of the face.
          F.forEach((f, i) => { if (!f?.bands?.length || i === 2 || i === 3) return; let lo = 0;
            for (const b of f.bands){ const hi = M(b.to), a = Math.max(lo, y0), c = Math.min(hi, y1); lo = hi; if (c - a < 0.002) continue;
              const ex = 0.002, [bx0, bx1, bz0, bz1] = i === 0 ? [x1, x1 + ex, z0, z1] : i === 1 ? [x0 - ex, x0, z0, z1] : i === 4 ? [x0, x1, z1, z1 + ex] : [x0, x1, z0 - ex, z0];
              const sk = new THREE.Mesh(new THREE.BoxGeometry(bx1 - bx0, c - a, bz1 - bz0), finishMat(b)); sk.position.set((bx0 + bx1) / 2, (a + c) / 2, (bz0 + bz1) / 2);
              worldUV(sk); sk.receiveShadow = true; if (a >= CUT_H - 0.001){ sk.userData.upper = true; st.upperMeshes.push(sk) } gStruct.add(sk) } }) }
        else material = wallMats }
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set((x0 + x1) / 2, y0 + h / 2, (z0 + z1) / 2);
      if (wref){ m.userData.wall = wref; st.wallMeshes.push(m) }
      if (y0 >= CUT_H - 0.011){ m.userData.upper = true; st.upperMeshes.push(m) }
      if (Array.isArray(material)) worldUV(m);
      m.castShadow = true; m.receiveShadow = true; gStruct.add(m);
    };
    /* aluminium window / slider profiles: outer frame, sliding sashes on alternating tracks, optional transom bar and shutter box.
       opening fields: panels, transom (cm from floor), frame (color), shutterBox {h, d, side:'+'|'-'}; color default geometry.frameColor */
    const frameMats = {}, frameMat = c => frameMats[c] ||= new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.45, metalness: 0.3 });
    function openingFrame(o, horiz, wx, wy, ww, wh, sl, top, isSlider){
      const fm = frameMat(o.frame || g.frameColor || '#3b434b'), c = horiz ? wy + wh / 2 : wx + ww / 2;
      const box = (a0, a1, d0, d1, y0, y1) => { if (a1 - a0 <= 0 || y1 - y0 <= 0) return; horiz ? seg(M(a0), M(c + d0), M(a1), M(c + d1), y0, y1, fm) : seg(M(c + d0), M(a0), M(c + d1), M(a1), y0, y1, fm) };
      const A0 = o.from, A1 = o.to, F = 5, T = 3.5, bot = sl + M(isSlider ? 2 : F);
      box(A0, A0 + F, -T, T, sl, top); box(A1 - F, A1, -T, T, sl, top); box(A0, A1, -T, T, top - M(F), top); box(A0, A1, -T, T, sl, bot);
      const N = o.panels || (isSlider ? (A1 - A0 > 240 ? 3 : 2) : 2), pw = (A1 - A0 - 2 * F) / N, S = 4.5, R = M(5.5), y1 = top - M(F);
      for (let k = 0; k < N; k++){ const p0 = A0 + F + k * pw - (k > 0 ? 2.5 : 0), p1 = A0 + F + (k + 1) * pw + (k < N - 1 ? 2.5 : 0), d = (k % 2 ? 1 : -1) * 1.3, D0 = d - 1.1, D1 = d + 1.1;
        box(p0, p0 + S, D0, D1, bot, y1); box(p1 - S, p1, D0, D1, bot, y1); box(p0, p1, D0, D1, bot, bot + R); box(p0, p1, D0, D1, y1 - R, y1);
        if (o.transom){ const ty = M(o.transom); box(p0, p1, D0, D1, ty, ty + M(3.5)) } }
      if (o.shutterBox){ const B = o.shutterBox, bh = M(B.h || 28), bd = B.d || 16, half = (horiz ? wh : ww) / 2;
        if (B.side === '-') box(A0 - 2, A1 + 2, -half - bd, -half, top, top + bh); else box(A0 - 2, A1 + 2, half, half + bd, top, top + bh) } }
    g.walls.forEach(wall => {
      const [x, y, w, h] = wall.rect, horiz = w >= h, a0 = horiz ? x : y, a1 = horiz ? x + w : y + h;
      // walk collisions follow the solid wall pieces that reach the floor, so doors, passages and sliders stay walkable
      const span = (s, e, y0, y1, m) => { if (e - s <= 0) return;
        if (y0 === 0) st.colliders.push(horiz ? { x0: M(s), x1: M(e), z0: M(y), z1: M(y + h) } : { x0: M(x), x1: M(x + w), z0: M(s), z1: M(e) });
        const wref = m ? null : { id: wall.id, horiz };
        // split the piece where room corners meet the wall (and at wall.splits), so each room — or each part — can have its own finish
        const cuts = m ? [] : cutsOf(wall, horiz).filter(c => c > s + 0.5 && c < e - 0.5);
        const pts = [s, ...cuts, e];
        const splits = [a0, ...(wall.splits || [])].sort((p, q) => p - q);
        for (let i = 0; i < pts.length - 1; i++){ const a = pts[i], b = pts[i + 1], r = wref && { ...wref, zone: splits.filter(c => c <= a + 0.5).pop(), from: a, to: b };
          const A = i > 0 ? a - 0.5 : a, B = i < pts.length - 2 ? b + 0.5 : b; // 1 cm overlap at internal cuts only (not at real ends or openings)
          horiz ? seg(M(A), M(y), M(B), M(y + h), y0, Math.min(y1, H), m, r) : seg(M(x), M(A), M(x + w), M(B), y0, Math.min(y1, H), m, r) } };
      const ops = g.openings.filter(o => o.wallId === wall.id).sort((p, q) => p.from - q.from);
      let cur = a0;
      ops.forEach(o => {
        span(cur, o.from, 0, WALL_H); cur = o.to;
        if (o.kind === 'window'){ const sl = o.sill != null ? M(o.sill) : SILL, hd = o.head != null ? M(o.head) : HEAD; span(o.from, o.to, 0, sl); span(o.from, o.to, hd, WALL_H);
          const top = Math.min(hd, H); if (top > sl){ horiz ? seg(M(o.from), M(y + h / 2) - 0.01, M(o.to), M(y + h / 2) + 0.01, sl, top, mat.glass) : seg(M(x + w / 2) - 0.01, M(o.from), M(x + w / 2) + 0.01, M(o.to), sl, top, mat.glass);
            openingFrame(o, horiz, x, y, w, h, sl, top, false) } }
        else if (o.kind === 'slider'){ const hd = o.head != null ? M(o.head) : 2.2; span(o.from, o.to, hd, WALL_H); const top = Math.min(hd, H);
          horiz ? seg(M(o.from), M(y + h / 2) - 0.01, M(o.to), M(y + h / 2) + 0.01, 0.02, top, mat.glass) : seg(M(x + w / 2) - 0.01, M(o.from), M(x + w / 2) + 0.01, M(o.to), 0.02, top, mat.glass);
          openingFrame(o, horiz, x, y, w, h, 0, top, true) }
        else span(o.from, o.to, HEAD, WALL_H);
        if (o.closed){ // a door that stays shut (front door): leaf in the wall plane, not walkable
          const dh = Math.min(HEAD, H), t = 0.05;
          horiz ? seg(M(o.from), M(y + h / 2) - t / 2, M(o.to), M(y + h / 2) + t / 2, 0, dh, mat.doorClosed) : seg(M(x + w / 2) - t / 2, M(o.from), M(x + w / 2) + t / 2, M(o.to), 0, dh, mat.doorClosed);
          st.colliders.push(horiz ? { x0: M(o.from), x1: M(o.to), z0: M(y), z1: M(y + h) } : { x0: M(x), x1: M(x + w), z0: M(o.from), z1: M(o.to) });
          return }
        if (!st.doors || st.doorProd?.has(o.id)) return; // a door product (product.doorOf) replaces the generated leaves
        (o.leaves || []).forEach(({ hinge, swing, length }) => {
          const L = M(length), hx = M(hinge[0]), hz = M(hinge[1]);
          const lg = new THREE.BoxGeometry(L, 2.05, 0.04); lg.translate(0, 1.025, 0); const leaf = new THREE.Mesh(lg, mat.door); // base at the floor, so the cutaway can scale it
          leaf.rotation.y = yawFor(swing[0], swing[1]); leaf.position.set(hx + swing[0] * L / 2, 0, hz + swing[1] * L / 2); st.leafMeshes.push(leaf);
          leaf.castShadow = true; gStruct.add(leaf);
        });
      });
      span(cur, a1, 0, WALL_H);
    });
    // balcony parapets on outdoor edges that are not building walls
    g.outdoor.forEach(o => { const p = o.polygon;
      for (let i = 0; i < p.length; i++){ const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length], mx = (ax + bx) / 2, my = (ay + by) / 2;
        const onWall = g.walls.some(wl => { const [x, y, w, h] = wl.rect; return mx >= x - 3 && mx <= x + w + 3 && my >= y - 3 && my <= y + h + 3 });
        if (onWall) continue;
        // per-edge kind (structure.geometry.outdoor[].edges[i]): {kind:'wall', h} = solid rendered wall with a stone coping; 'none' = open;
        // default glass balustrade. wallStart / wallEnd (cm) turn the first / last stretch of a glass edge into a short wall (a pier)
        const ek = o.edges?.[i] || {}, pf = finOf(o).wall;
        if (ek.kind === 'none') continue;
        const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len, at = d => [ax + ux * d, ay + uy * d];
        const grp = (p0, p1) => { const g2 = new THREE.Group(); g2.rotation.y = yawFor(p1[0] - p0[0], p1[1] - p0[1]); g2.position.set(M((p0[0] + p1[0]) / 2), 0, M((p0[1] + p1[1]) / 2)); gStruct.add(g2); return g2 };
        const rendered = m => { if (!pf) return; const uv = m.geometry.attributes.uv, P = m.geometry.attributes.position; for (let k = 0; k < P.count; k++) uv.setXY(k, P.getX(k) + P.getZ(k), P.getY(k)); uv.needsUpdate = true };
        const collide = (p0, p1, pad) => st.colliders.push({ x0: M(Math.min(p0[0], p1[0])) - pad, x1: M(Math.max(p0[0], p1[0])) + pad, z0: M(Math.min(p0[1], p1[1])) - pad, z1: M(Math.max(p0[1], p1[1])) + pad });
        // j0 / j1: this end joins another wall edge (an L corner): the body grows by half the wall thickness and the coping by half its depth,
        // so the two walls meet as one solid corner under one continuous coping. Local +x of the group points from p0 to p1.
        const wallPiece = (p0, p1, hcm, j0 = false, j1 = false) => { const L = M(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])), hh = M(hcm), wg = grp(p0, p1);
          const e0 = j0 ? 0.1 : 0, e1 = j1 ? 0.1 : 0, c0 = j0 ? 0.135 : 0.02, c1 = j1 ? 0.135 : 0.02; // free ends keep the 2 cm coping overhang
          const w = new THREE.Mesh(new THREE.BoxGeometry(L + e0 + e1, hh - 0.03, 0.2), pf ? finishMat(pf) : mat.parapet); w.position.set((e1 - e0) / 2, (hh - 0.03) / 2, 0); w.castShadow = w.receiveShadow = true; rendered(w); wg.add(w);
          const cp = new THREE.Mesh(new THREE.BoxGeometry(L + c0 + c1, 0.03, 0.27), mat.coping); cp.position.set((c1 - c0) / 2, hh - 0.015, 0); cp.castShadow = cp.receiveShadow = true; wg.add(cp); collide(p0, p1, 0.1) };
        const kindAt = j => o.edges?.[(j + p.length) % p.length] || {};
        const joinStart = kindAt(i - 1).kind === 'wall' || kindAt(i - 1).wallEnd > 0, joinEnd = kindAt(i + 1).kind === 'wall' || kindAt(i + 1).wallStart > 0;
        const glassPiece = (p0, p1) => { const l = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), L = M(l), rail = grp(p0, p1);
          const part = (w, h, d, x, y, material, opts = {}) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); m.position.set(x, y + h / 2, 0); m.castShadow = opts.cast !== false; m.receiveShadow = true; rail.add(m); return m };
          rendered(part(L, 0.2, 0.22, 0, 0, pf ? finishMat(pf) : mat.parapet));
          part(L + 0.02, 0.035, 0.27, 0, 0.2, mat.coping);
          part(L, 0.8, 0.012, 0, 0.235, mat.railGlass, { cast: false });
          const hr = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, L, 14), mat.railMetal); hr.scale.set(1, 1, 0.75); hr.rotation.z = Math.PI / 2; hr.position.set(0, 1.065, 0); hr.castShadow = true; rail.add(hr);
          const nPost = Math.max(1, Math.round(l / 160)); for (let k = 0; k <= nPost; k++){ const px = -L / 2 + 0.03 + (L - 0.06) * k / nPost; part(0.05, 0.83, 0.065, px, 0.235, mat.railMetal) }
          collide(p0, p1, 0.05) };
        if (ek.kind === 'wall'){ wallPiece([ax, ay], [bx, by], ek.h ?? 110, joinStart, joinEnd); continue }
        const s = Math.min(ek.wallStart || 0, len), e = Math.min(ek.wallEnd || 0, len - s), wh = ek.wallH ?? 110;
        if (s > 0) wallPiece(at(0), at(s), wh, kindAt(i - 1).kind === 'wall');
        if (len - s - e > 1) glassPiece(at(s), at(len - e));
        if (e > 0) wallPiece(at(len - e), at(len), wh, false, kindAt(i + 1).kind === 'wall') } });

    const s = st.span; placeLight();
    buildRoomLights(g);
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 0.5, far: s * 4 }); sun.shadow.camera.updateProjectionMatrix();
    gCeil.visible = st.view === 'walk';
  }

  function placeLight(){ const s = st.span, d = SKY[st.sky].dir; sun.position.copy(st.center).addScaledVector(d, s * 1.6); sun.target.position.copy(st.center) }
  function buildRoomLights(g){ roomLights.clear(); // warm ceiling lights per room, on at night
    g.rooms.forEach(r => { const xs = r.polygon.map(p => p[0]), ys = r.polygon.map(p => p[1]), area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)) / 1e4;
      const [cx, cy] = r.labelAt || [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
      const L = new THREE.PointLight(0xffd6a0, Math.min(14, 4 + area * 0.35), 9, 1.6); L.position.set(M(cx), M(r.ceilingHeight || 260) - 0.25, M(cy)); L.userData.room = r; roomLights.add(L) });
    g.outdoor.forEach(o => { const [cx, cy] = o.labelAt; const L = new THREE.PointLight(0xffe2b8, 3, 7, 1.6); L.position.set(M(cx), 2.4, M(cy)); L.userData.room = o; roomLights.add(L) });
    updateLights() }
  /* Light sources at night: real fixtures (products with `light`) light their room; a room with no fixture falls back to a soft
     generic ceiling light so it is not black. By day fixtures are off and the sun/sky through the openings does the work. */
  function updateLights(){ const night = st.sky === 'night', lit = st.fixtureRooms || new Set();
    roomLights.visible = false; // no fallback room light (2026-10-11): night = moonlight ambient everywhere; fixtures add light only while on
    // a switch (setLights) can turn a fixture on or off regardless of the sky; without one: on at night, off by day
    const ov = st.lightOv || new Map(), isOn = (pid, dflt) => ov.has(pid) ? ov.get(pid) : dflt;
    (st.fixtureLights || []).forEach(L => { L.visible = isOn(L.userData.pid, night || L.userData.always) }); // always-on fixtures (the store's ceiling lights) light by day too
    (st.glowMats || []).forEach(m => { m.emissive.set(m.userData.glow); m.emissiveIntensity = isOn(m.userData.pid, night || m.userData.always) ? (m.userData.glowI ?? 1.2) : 0 });
    (st.liftMats || []).forEach(m => { m.emissiveIntensity = night ? m.userData.lift * 0.15 : m.userData.lift }) }
  function applySky(){ st.dirty = st.shadowDirty = true; const k = SKY[st.sky];
    skyU.top.value.set(k.top); skyU.mid.value.set(k.mid); skyU.bot.value.set(k.bot); scene.fog.color.set(k.fog); scene.background = new THREE.Color(k.fog);
    gDay.visible = st.sky === 'day'; gNight.visible = st.sky === 'night';
    hemi.color.set(k.hemi[0]); hemi.groundColor.set(k.hemi[1]); hemi.intensity = k.hemi[2]; sun.color.set(k.light[0]); sun.intensity = k.light[1];
    mat.ground.color.set(k.ground); mat.ceiling.emissiveIntensity = k.ceil; renderer.toneMappingExposure = k.exposure;
    if (st.structure) placeLight(); updateLights(); tuneEnv(scene) }

  /* ---------- furniture ---------- */
  // Fallback heights (m) when a product has no explicit height. Realistic, slightly conservative values.
  const DEF_H = { storage: 0.8, table: 0.75, seating: 0.4, chair: 0.85, sofa: 0.8, bed: 0.9, electronics: 0.45, toy: 0.6, outdoor: 0.8, kitchen: 0.9, plant: 0.5, lighting: 0.4, sanitary: 0.85, appliance: 0.85, other: 0.45 };
  // Small things that sit ON other furniture when their center lies inside it (lamp on nightstand, TV on console, basin on vanity)
  const STACKS = it => { const p = it.product, s = p.symbol; return s === 'vessel' || s === 'tv' || s === 'cooktop' || p.category === 'lighting' || (p.category === 'plant' && (p.height || 50) <= 60) || p.stack === true };
  /* ---------- custom models: product.model = { v:1, size:[w,d,h] cm, materials:{name:{color|tex,roughness?,metalness?,opacity?}}, parts:[...] } ----------
     Model axes (cm): x across the width (0 = center), y front(+)/back(−), z up from the floor. The whole model is scaled to the
     product's footprint and height, so resizing a product keeps its look. Every part takes m (material), rot [rx,ry,rz] deg,
     sym (mirror copy at −x) and rep [n,dx,dy,dz] (n copies stepped by dx,dy,dz).
       box     [cx,cy,z0,w,d,h]  + r (corner radius), taper [sx,sy] (top size as a fraction of the bottom)
       cyl     [cx,cy,z0,rx,ry,h] + rt (top radius as a fraction of the bottom → cones, frustums)
       sphere  [cx,cy,z0,rx,ry,rz] (ellipsoid resting on z0)
       lathe   {at:[cx,cy,z0], profile:[[r,z],…]} revolved around the vertical axis (vases, lamps, bowls, basins)
       extrude {at:[cx,cy,z0], plane:'xz'|'yz'|'xy', pts:[[u,v],…], depth, smooth?, bevel?} outline extruded across the third axis (side frames,
               L-shapes, worktops); smooth:true = closed spline through pts (guitar bodies, organic outlines), bevel = rounded edge radius (cm)
       tube    {pts:[[x,y,z],…], r} round bar along a path (rails, chair tubes, pipes, handles)
       pillow  [cx,cy,z0,w,d,h] soft cushion that puffs along its thinnest dimension: puff (edge thickness fraction, 0.3),
               tufts [[a,b],…] buttons in dimples (a,b in −1..1 across the two other axes, in x,y,z order), seams (creases through
               the tufts), bm (button material), tuftR (dimple radius cm), dimple / crease (depth as a fraction of the half thickness), buttonR */
  function buildModel(grp, p, W, D, Hh){ const md = p.model, [sw, sd, sh] = md.size;
    const inner = new THREE.Group(); inner.scale.set(W / M(sw), Hh / M(sh), D / M(sd)); grp.add(inner);
    const mats = {}; const matOf = name => { if (mats[name]) return mats[name]; const m = md.materials?.[name] || { color: '#cccccc' };
      if (m.tex){ let tm = finishMat({ tex: m.tex, color: m.color, rot: m.rot, roughness: m.roughness });
        if (m.opacity < 1 || m.twoSided){ tm = tm.clone(); tm.side = THREE.DoubleSide; if (m.opacity < 1){ tm.transparent = true; tm.opacity = m.opacity; tm.depthWrite = false } grp.userData.ownMats = true } // sheer fabric: roller blinds
        return mats[name] = tm }
      const mm = new THREE.MeshStandardMaterial({ color: new THREE.Color(m.color || '#cccccc'), roughness: m.roughness ?? 0.7, metalness: m.metalness ?? 0,
        transparent: m.opacity != null && m.opacity < 1, opacity: m.opacity ?? 1, depthWrite: !(m.opacity < 1), side: m.opacity < 1 || m.twoSided ? THREE.DoubleSide : THREE.FrontSide });
      if (m.lift){ mm.emissive = new THREE.Color(m.color || '#cccccc'); mm.userData.lift = m.lift; mm.emissiveIntensity = st.sky === 'night' ? m.lift * 0.15 : m.lift; (st.liftMats ||= []).push(mm) } // bounce light on surfaces seen from below (pergola louvers)
      if (m.glow && p.light?.on !== false){ mm.userData.glow = m.glow; mm.userData.glowI = m.glowI ?? 1.2; mm.userData.pid = st.buildPid; (st.glowMats ||= []).push(mm) } // lit glass / bulbs glow at night
      // an opaque glowing part (a bulb inside a glass shade) is drawn after the glass, so the shade never dims it
      if (m.glow && p.light?.on !== false && !(m.opacity < 1)){ mm.transparent = true; mm.userData.front = true }
      return mats[name] = mm };
    const C = M; // cm → m inside the unscaled model
    const geomOf = part => { // returns { geo, pos:[x,y(up),z] } in model meters; pos is where the geometry's origin goes
      if (part.box){ const [x, y, z, w, d, h] = part.box, W2 = C(w), D2 = C(d), H2 = C(h), r = part.r ? Math.min(C(part.r), W2 / 2, D2 / 2, H2 / 2) * 0.999 : 0;
        const geo = r > 0.002 ? new RoundedBoxGeometry(W2, H2, D2, 3, r) : new THREE.BoxGeometry(W2, H2, D2);
        if (part.taper){ const [tx, ty] = part.taper, pos = geo.attributes.position; for (let i = 0; i < pos.count; i++){ const t = (pos.getY(i) + H2 / 2) / H2; pos.setX(i, pos.getX(i) * (1 + (tx - 1) * t)); pos.setZ(i, pos.getZ(i) * (1 + ((ty ?? tx) - 1) * t)) } geo.computeVertexNormals() }
        return { geo, pos: [C(x), C(z) + H2 / 2, C(y)] } }
      if (part.pillow){ const [x, y, z, w, d, h] = part.pillow, S3 = [C(w), C(h), C(d)]; // three axes: x, up, depth
        const thin = S3.indexOf(Math.min(...S3)), [A, B] = [0, 2, 1].filter(k => k !== thin).slice(0, 2).sort((a, b) => [0, 2, 1].indexOf(a) - [0, 2, 1].indexOf(b));
        const seg = [0, 1, 2].map(k => k === thin ? 2 : Math.max(8, Math.min(64, Math.round(S3[k] / 0.016))));
        const geo = new THREE.BoxGeometry(S3[0], S3[1], S3[2], seg[0], seg[1], seg[2]), pos = geo.attributes.position;
        const hA = S3[A] / 2, hB = S3[B] / 2, hT = S3[thin] / 2, puff = part.puff ?? 0.3, tufts = part.tufts || [], tr = C(part.tuftR ?? 6), dim = part.dimple ?? 0.35, cr = part.crease ?? 0.1;
        const depthAt = (pa, pb) => { let dz = 0; // dimples at the buttons + creases along the seams through them
          for (const [ta, tb] of tufts){ const da = pa - ta * hA, db = pb - tb * hB;
            dz += dim * Math.exp(-(da * da + db * db) / (tr * tr));
            if (part.seams){ dz += cr * Math.exp(-(da * da) / 0.00008) + cr * Math.exp(-(db * db) / 0.00008) } }
          return Math.min(0.7, dz) };
        const fAt = (pa, pb) => { const ua = Math.min(1, Math.abs(pa) / hA), ub = Math.min(1, Math.abs(pb) / hB);
          return puff + (1 - puff) * Math.pow(Math.sqrt(Math.max(0, 1 - ua * ua)) * Math.sqrt(Math.max(0, 1 - ub * ub)), 0.55) };
        for (let i = 0; i < pos.count; i++){ const v = [pos.getX(i), pos.getY(i), pos.getZ(i)], pa = v[A], pb = v[B];
          let t = v[thin] * fAt(pa, pb); if (v[thin] > 0) t -= hT * fAt(pa, pb) * depthAt(pa, pb);
          v[thin] = t; v[A] = pa * (1 - 0.05 * (pb / hB) ** 2); v[B] = pb * (1 - 0.05 * (pa / hA) ** 2); pos.setXYZ(i, v[0], v[1], v[2]) }
        geo.computeVertexNormals();
        // buttons sit in the dimples, as children so they follow the part's rotation
        const extra = tufts.map(([ta, tb]) => { const b = new THREE.SphereGeometry(1, 16, 10), p = [0, 0, 0], r = C(part.buttonR ?? 1.3);
          p[A] = ta * hA * (1 - 0.05 * tb * tb); p[B] = tb * hB * (1 - 0.05 * ta * ta); p[thin] = hT * fAt(p[A], p[B]) * (1 - depthAt(p[A], p[B])) + r * 0.25;
          const sc = [r, r, r]; sc[thin] = r * 0.55; b.scale(...sc); return { geo: b, at: p, m: part.bm || 'button' } });
        return { geo, pos: [C(x), C(z) + S3[1] / 2, C(y)], extra } }
      if (part.cyl){ const [x, y, z, rx, ry, h] = part.cyl, geo = new THREE.CylinderGeometry(0.5 * (part.rt ?? 1), 0.5, C(h), 28); geo.scale(C(rx) * 2, 1, C(ry) * 2); return { geo, pos: [C(x), C(z) + C(h) / 2, C(y)] } }
      if (part.sphere){ const [x, y, z, rx, ry, rz] = part.sphere, geo = new THREE.SphereGeometry(1, 24, 16); geo.scale(C(rx), C(rz), C(ry)); return { geo, pos: [C(x), C(z) + C(rz), C(y)] } }
      if (part.lathe){ const L = part.lathe, [x, y, z] = L.at || [0, 0, 0], ribs = L.ribs | 0;
        const geo = new THREE.LatheGeometry(L.profile.map(([r, h]) => new THREE.Vector2(Math.max(0, C(r)), C(h))), Math.max(32, ribs * 6));
        if (ribs > 0){ // fluted / ribbed surface (holophane glass, fluted vases): radius bumps ribDepth cm, ribs times around
          const pos = geo.attributes.position, d = C(L.ribDepth ?? 0.4);
          for (let i = 0; i < pos.count; i++){ const px = pos.getX(i), pz = pos.getZ(i), r = Math.hypot(px, pz); if (r < 1e-4) continue;
            const a = Math.atan2(pz, px), k = (r + d * (0.5 + 0.5 * Math.cos(ribs * a))) / r; pos.setX(i, px * k); pos.setZ(i, pz * k) }
          geo.computeVertexNormals() }
        return { geo, pos: [C(x), C(z), C(y)] } }
      if (part.ring){ const [x, y, z, a, b, t] = part.ring, pts = []; // a link / ring standing upright in the x–z plane: half-height a, half-width b, wire radius t
        for (let i = 0; i < 24; i++){ const th = i / 24 * Math.PI * 2; pts.push(new THREE.Vector3(C(b) * Math.cos(th), C(a) * Math.sin(th), 0)) }
        const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 32, C(t), 6, true); return { geo, pos: [C(x), C(z) + C(a), C(y)] } }
      if (part.extrude){ const E = part.extrude, [x, y, z] = E.at || [0, 0, 0];
        // smooth:true runs a closed Catmull-Rom spline through the points (curved bodies from a few control points);
        // bevel:<cm> rounds the edges while keeping the outline and the total depth unchanged
        let outline = E.pts.map(([u, v]) => new THREE.Vector2(C(u), C(v)));
        if (E.smooth && outline.length > 2){ const curve = new THREE.CatmullRomCurve3(outline.map(p => new THREE.Vector3(p.x, p.y, 0)), true, 'centripetal');
          outline = curve.getPoints(Math.min(400, outline.length * 10)).slice(0, -1).map(p => new THREE.Vector2(p.x, p.y)) }
        const shape = new THREE.Shape(outline), dep = C(E.depth), bv = E.bevel ? Math.min(C(E.bevel), dep * 0.45) : 0;
        const geo = new THREE.ExtrudeGeometry(shape, bv > 0 ? { depth: dep - bv * 2, bevelEnabled: true, bevelThickness: bv, bevelSize: bv, bevelOffset: -bv, bevelSegments: 3, curveSegments: 12 } : { depth: dep, bevelEnabled: false, curveSegments: 12 });
        geo.translate(0, 0, -(bv > 0 ? dep - bv * 2 : dep) / 2);
        // shape lives in (u,v); map it to model axes: xz = side profile (u→x, v→up) extruded along y; yz = (u→y, v→up) along x; xy = top outline (u→x, v→y) extruded up
        if (E.plane === 'yz') geo.rotateY(-Math.PI / 2); else if (E.plane === 'xy'){ geo.rotateX(Math.PI / 2); geo.translate(0, C(E.depth) / 2, 0) }
        return { geo, pos: [C(x), C(z), C(y)] } }
      if (part.tube){ const T = part.tube, pts = T.pts.map(([x, y, z]) => new THREE.Vector3(C(x), C(z), C(y)));
        const path = new THREE.CurvePath(); for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
        // tessellation follows the bar's size: a 3 mm bamboo stick does not need the 12 × 6-per-point mesh of a 2 cm chair tube
        const rc = T.r || 1, len = path.getLength() * 100, radial = rc < 0.6 ? 5 : rc < 1.5 ? 8 : 12, tub = Math.max(4, Math.min(pts.length * 6, Math.round(len / Math.max(1.2, rc * 1.5))));
        const geo = new THREE.TubeGeometry(path, tub, C(rc), radial, false); return { geo, pos: [0, 0, 0] } }
      return null };
    // textured parts: planar UVs in model meters, u along the part's longest extent on each face (grain follows legs/rails/tops)
    const grainUV = geo => { const uv = geo.attributes.uv, nor = geo.attributes.normal, pos = geo.attributes.position; if (!uv || !nor) return;
      geo.computeBoundingBox(); const b = geo.boundingBox, ext = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
      for (let i = 0; i < pos.count; i++){ const p = [pos.getX(i), pos.getY(i), pos.getZ(i)], n = [Math.abs(nor.getX(i)), Math.abs(nor.getY(i)), Math.abs(nor.getZ(i))];
        const ax = n[0] >= n[1] && n[0] >= n[2] ? 0 : n[1] >= n[2] ? 1 : 2, [a, c] = [0, 1, 2].filter(k => k !== ax), [u, v] = ext[a] >= ext[c] ? [a, c] : [c, a];
        uv.setXY(i, p[u], p[v]) } uv.needsUpdate = true };
    const add = (part, mirror, off) => { const g = geomOf(part); if (!g) return; const sx = mirror ? -1 : 1;
      const mesh = new THREE.Mesh(g.geo, matOf(part.m));
      if (mesh.material.map) grainUV(g.geo);
      if (mesh.material.userData.front) mesh.renderOrder = 3;
      (g.extra || []).forEach(e => { const k = new THREE.Mesh(e.geo, matOf(e.m)); k.position.set(...e.at); k.castShadow = true; mesh.add(k) });
      if (mirror && part.pillow) mesh.scale.x = -1;
      // tubes/extrusions/lathes carry their own coordinates; mirroring flips them through scale
      mesh.position.set(sx * (g.pos[0] + C(off[0])), g.pos[1] + C(off[2]), g.pos[2] + C(off[1]));
      if (mirror && (part.tube || part.extrude || part.lathe)){ mesh.scale.x = -1; mesh.position.x = -(g.pos[0] + C(off[0])) }
      if (mirror && part.tube) mesh.position.x = -C(off[0]);
      if (part.rot){ const [rx, ry, rz] = part.rot.map(a => a * Math.PI / 180); mesh.rotation.set(rx, sx * -ry, sx * rz) }
      mesh.castShadow = true; mesh.receiveShadow = true;
      // radial:n copies the part n times around the model's vertical axis (slots, spokes, legs of a round table)
      // live clock hands: drawn pointing at 12, turned around the model's y axis through `pivot` [x, z] to the viewer's local time
      if (part.clock){ const [px, pz] = part.pivot || [0, 0], h = new THREE.Group(); h.position.set(sx * C(px), C(pz), 0); mesh.position.x -= sx * C(px); mesh.position.y -= C(pz);
        h.add(mesh); h.userData.clock = part.clock; h.userData.sx = sx; (st.clockHands ||= []).push(h); inner.add(h); tickClocks(true); return }
      if (radialK){ const piv = new THREE.Group(); piv.rotation.y = -radialK * Math.PI * 2 / part.radial; piv.add(mesh); inner.add(piv) } else inner.add(mesh) };
    let radialK = 0;
    (md.parts || []).forEach(part => { const [n, dx = 0, dy = 0, dz = 0] = part.rep || [1], nr = Math.max(1, part.radial | 0);
      for (let k = 0; k < nr; k++){ radialK = k;
        for (let i = 0; i < n; i++){ const off = [dx * i, dy * i, dz * i]; add(part, false, off); if (part.sym) add(part, true, off) } }
      radialK = 0 }) }
  /* ---------- real meshes: product.mesh = { asset:"<asset id>" | url:"…", fit:"contain"|"stretch", rot:[rx,ry,rz] deg, source?, license? } ----------
     A glTF (.glb, or .gltf JSON with embedded buffers) is loaded once per source and cloned per item. Convention after `rot`:
     +y up, front toward +z (glTF's default), back toward −z — the same as product.model. "contain" (default) scales uniformly to
     fit inside the footprint × height; "stretch" fills it exactly. Until the file arrives the item shows its model/symbol. */
  const MESH = new Map(); const gltf = new GLTFLoader(); try { gltf.setMeshoptDecoder(MeshoptDecoder) } catch {}
  const meshSrc = m => m?.url || (m?.asset ? '/_blob/' + m.asset : null);
  /* A .gltf whose buffers and images are data: URIs is turned into a .glb in memory before parsing: GLTFLoader would fetch each
     data: URI, and the artifact frame's security policy blocks that (patch 2026-12-25). External (non-data) URIs are left alone. */
  function gltfToGlb(buf){
    const u8 = new Uint8Array(buf); if (u8[0] === 0x67 && u8[1] === 0x6c && u8[2] === 0x54 && u8[3] === 0x46) return buf; // already "glTF" binary
    let j; try { j = JSON.parse(new TextDecoder().decode(u8)) } catch { return buf }
    const isData = uri => typeof uri === 'string' && uri.startsWith('data:');
    if (!(j.buffers || []).some(b => isData(b.uri)) && !(j.images || []).some(i => isData(i.uri))) return buf;
    if ((j.buffers || []).some(b => b.uri && !isData(b.uri))) return buf;
    const dec = uri => { const comma = uri.indexOf(','), meta = uri.slice(5, comma), body = uri.slice(comma + 1);
      if (/;base64/.test(meta)){ const bin = atob(body), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return { bytes: out, mime: meta.split(';')[0] } }
      return { bytes: new TextEncoder().encode(decodeURIComponent(body)), mime: meta.split(';')[0] } };
    const chunks = []; let len = 0; const add = bytes => { const at = len; chunks.push(bytes); len += bytes.length; const pad = (4 - len % 4) % 4; if (pad){ chunks.push(new Uint8Array(pad)); len += pad } return at };
    const offs = (j.buffers || []).map(b => b.uri ? add(dec(b.uri).bytes) : 0);
    for (const v of j.bufferViews || []){ v.byteOffset = (v.byteOffset || 0) + (offs[v.buffer] || 0); v.buffer = 0 }
    for (const im of j.images || []) if (isData(im.uri)){ const d = dec(im.uri), at = add(d.bytes); (j.bufferViews ||= []).push({ buffer: 0, byteOffset: at, byteLength: d.bytes.length }); im.bufferView = j.bufferViews.length - 1; im.mimeType = im.mimeType || d.mime; delete im.uri }
    j.buffers = [{ byteLength: len }];
    let js = new TextEncoder().encode(JSON.stringify(j)); const jp = (4 - js.length % 4) % 4; if (jp){ const t = new Uint8Array(js.length + jp).fill(0x20); t.set(js); js = t }
    const out = new Uint8Array(12 + 8 + js.length + 8 + len), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
    dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20);
    let o = 20 + js.length; dv.setUint32(o, len, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8; for (const c of chunks){ out.set(c, o); o += c.length }
    return out.buffer }
  function meshFor(m, name){ const src = meshSrc(m); if (!src) return null; let e = MESH.get(src);
    if (!e){ e = { status: 'loading', scene: null }; MESH.set(src, e);
      fetch(src).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer() })
        .then(buf => new Promise((ok, bad) => gltf.parse(gltfToGlb(buf), '', ok, bad)))
        .then(res => { e.scene = res.scene; e.status = 'ready'; res.scene.traverse(o => { if (o.isMesh){ o.castShadow = true; o.receiveShadow = true } });
          st.itemsKey = ''; if (st.lastItems) setItems(st.lastItems, st.lastSel) })
        .catch(err => { e.status = 'error'; console.warn('mesh failed', src, err); hooks.onError?.(new Error(`קובץ התלת־ממד${name ? ` של "${name}"` : ''} לא נטען, מוצג המודל הפשוט במקומו (${err?.message || err})`)) }) }
    return e.status === 'ready' ? e.scene : null }
  function fitMesh(grp, p, src, W, D, Hh){
    const holder = new THREE.Group(), obj = src.clone(true); holder.add(obj);
    if (Array.isArray(p.mesh.rot)){ const [rx, ry, rz] = p.mesh.rot.map(a => a * Math.PI / 180); obj.rotation.set(rx, ry, rz) }
    holder.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(obj), sz = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    const sx = W / Math.max(1e-4, sz.x), sy = Hh / Math.max(1e-4, sz.y), sz2 = D / Math.max(1e-4, sz.z);
    const s = p.mesh.fit === 'stretch' ? [sx, sy, sz2] : (k => [k, k, k])(Math.min(sx, sy, sz2));
    obj.position.set(-c.x, -bb.min.y, -c.z); holder.scale.set(...s);
    obj.traverse(o => { if (o.isMesh) o.userData.shared = true });
    grp.add(holder) }
  /* ---------- wall decals: product.decal = { asset | url, w, h (cm), opacity?, mirror? } (patch 2026-10-14) ----------
     A raster image (PNG with alpha) on a plane at the footprint's back line (the wall face), w × h, bottom at the placement's elev.
     Lit like paint. The texture loads once per source; until it arrives the item shows its model/symbol. */
  const DECAL = new Map(), texLoader = new THREE.TextureLoader();
  const decalSrc = d => d?.url || (d?.asset ? '/_blob/' + d.asset : null);
  function decalTex(d){ const src = decalSrc(d); if (!src) return null; let e = DECAL.get(src);
    if (!e){ e = { status: 'loading', tex: null }; DECAL.set(src, e);
      texLoader.load(src, t => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy(); t.premultiplyAlpha = false; t.needsUpdate = true;
        e.tex = t; e.status = 'ready'; st.itemsKey = ''; if (st.lastItems) setItems(st.lastItems, st.lastSel) },
        undefined, err => { e.status = 'error'; console.warn('decal failed', src, err) }) }
    return e.status === 'ready' ? e.tex : null }
  function buildDecal(grp, p, tex, D){ const d = p.decal, w = M(d.w || p.footprint?.w || 50), h = M(d.h || p.height || 50);
    const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.02, roughness: 0.95, metalness: 0, opacity: d.opacity ?? 1, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(0, h / 2, -D / 2 + 0.0015); if (d.mirror) q.scale.x = -1;
    q.renderOrder = 2; q.receiveShadow = true; q.userData.ownMat = true; grp.add(q) }
  function buildItem(it){ st.buildPid = it.id;
    const grp = new THREE.Group(); grp.userData.pid = it.id; if (it.product.overhead) grp.userData.overhead = true; if (it.product.noPick) grp.userData.noPick = true;
    const p = it.product, fp = it.footprint, W = M(fp.w), D = M(fp.d), shape = fp.shape || 'rect';
    let sym = p.symbol || 'rect';
    if (sym === 'rect' && shape === 'rect'){ // infer a 3D form from the category when the 2D symbol is a plain box
      if (p.category === 'chair') sym = 'chair';
      else if (p.category === 'table' && (p.height ? M(p.height) : 0.75) >= 0.6) sym = 'table' }
    const color = new THREE.Color(p.color || '#d9d4cc');
    const mk = (c = color, rough = 0.85) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: rough }); return m };
    const main = mk(), soft = mk(color.clone().lerp(new THREE.Color(0xffffff), 0.25)), dark = mk(color.clone().multiplyScalar(0.55));
    const white = mk(new THREE.Color(0xf4f5f3), 0.35), black = mk(new THREE.Color(0x1d2022), 0.5), steel = mk(new THREE.Color(0xa9aeb2), 0.25);
    let Hh = p.height ? M(p.height) : (DEF_H[p.category] ?? 0.45);
    const z0 = -D / 2;
    const meshObj = p.mesh ? meshFor(p.mesh, p.name) : null, decalT = p.decal ? decalTex(p.decal) : null;
    if (decalT) buildDecal(grp, p, decalT, D);
    else if (meshObj) fitMesh(grp, p, meshObj, W, D, Hh);
    else if (p.model?.parts?.length && p.model.size){ if (!p.height) Hh = M(p.model.size[2]); buildModel(grp, p, W, D, Hh) }
    else if (sym === 'vessel'){ const bh = p.height ? M(p.height) : 0.14; // height = bowl height; it sits on whatever is under it
      cyl(grp, W / 2, D / 2, bh, 0, 0, 0, white); cyl(grp, W / 2 - 0.02, D / 2 - 0.02, 0.005, 0, bh - 0.004, 0, mk(new THREE.Color(0xd5dde0), 0.15));
      box(grp, 0.03, 0.28, 0.03, 0, 0, z0 - 0.02, black) }
    else if (shape === 'ellipse' || shape === 'pebble'){
      if (sym === 'plant'){ const ph = Hh * 0.45; cyl(grp, W * 0.32, D * 0.32, ph, 0, 0, 0, mk(new THREE.Color(0xb8a48a)));
        const f = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 14), mk(new THREE.Color(p.color || '#2f7d4a'))); f.scale.set(W, Hh - ph, D); f.position.y = ph + (Hh - ph) * 0.5; f.castShadow = true; grp.add(f) }
      else { if (p.category === 'table' && !p.height) Hh = 0.4; cyl(grp, W / 2, D / 2, Hh, 0, 0, 0, main) }
    } else switch (sym){
      case 'closet': Hh = p.height ? Hh : 2.2; box(grp, W, Hh, D, 0, 0, 0, main);
        for (let i = 1; i < Math.round(W / 0.5); i++) box(grp, 0.006, Hh * 0.96, 0.006, -W / 2 + i * W / Math.round(W / 0.5), Hh * 0.02, D / 2, dark, { cast: false });
        if (D > 0.9) for (let i = 1; i < Math.round(D / 0.5); i++) box(grp, 0.006, Hh * 0.96, 0.006, W / 2, Hh * 0.02, -D / 2 + i * D / Math.round(D / 0.5), dark, { cast: false });
        break;
      case 'counter': { const ch = p.height ? M(p.height) : 0.9; box(grp, W, ch - 0.04, D, 0, 0, 0, mk(new THREE.Color(0xe9e6df), 0.6)); box(grp, W + 0.01, 0.04, D + 0.01, 0, ch - 0.04, 0, mk(color, 0.35)); break }
      case 'table': { Hh = p.height ? Hh : 0.75; const t = 0.04, l = 0.05;
        box(grp, W, t, D, 0, Hh - t, 0, main); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(grp, l, Hh - t, l, a * (W / 2 - l), 0, b * (D / 2 - l), dark)); break }
      case 'chair': { Hh = p.height ? Hh : 0.85; const sh = p.seatHeight ? M(p.seatHeight) : Math.min(0.46, Hh * 0.53);
        box(grp, W, 0.05, D, 0, sh - 0.05, 0, main);
        if (Hh - sh > 0.08) box(grp, W, Hh - sh, 0.05, 0, sh, z0 + 0.025, main);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => box(grp, 0.035, sh - 0.05, 0.035, a * (W / 2 - 0.03), 0, b * (D / 2 - 0.03), dark)); break }
      case 'sofa': { const seatH = p.seatHeight ? M(p.seatHeight) : Math.min(0.42, Hh * 0.53), backD = Math.min(0.22, D * 0.28), armH = Math.min(Hh - 0.05, seatH + 0.2);
        box(grp, W, seatH, D, 0, 0, 0, main);
        box(grp, W, Math.max(0.12, Hh - seatH), backD, 0, seatH, z0 + backD / 2, soft);
        if (W > 1.2 && D > 0.6){ const aw = 0.14; box(grp, aw, armH - seatH, D - backD, -W / 2 + aw / 2, seatH, backD / 2, soft); box(grp, aw, armH - seatH, D - backD, W / 2 - aw / 2, seatH, backD / 2, soft) } break }
      case 'bed': { const top = W >= 1.4 ? 0.5 : 0.45, head = p.height ? Hh : (W >= 1.4 ? 0.95 : 0.7);
        box(grp, W, top - 0.2, D, 0, 0, 0, main); box(grp, W - 0.04, 0.2, D - 0.06, 0, top - 0.2, 0.02, white);
        if (head > top + 0.05) box(grp, W, head, 0.07, 0, 0, z0 + 0.035, dark);
        const pw = W >= 1.2 ? (W - 0.2) / 2 : W - 0.14; (W >= 1.2 ? [-1, 1] : [0]).forEach(s => box(grp, pw, 0.1, 0.34, s * (pw / 2 + 0.03), top, z0 + 0.27, white));
        box(grp, W - 0.03, 0.04, D * 0.62, 0, top, D / 2 - D * 0.31, soft); break }
      case 'toilet': { const tank = p.height ? Hh : 0.78; box(grp, W * 0.92, tank, 0.17, 0, 0, z0 + 0.09, white); cyl(grp, W * 0.42, (D - 0.17) * 0.5, 0.4, 0, 0, z0 + 0.17 + (D - 0.17) * 0.5, white); break }
      case 'sink': { const h = p.height ? Hh : (/מטבח/.test(p.name) ? 0.9 : 0.85);
        if (W < 0.45 && D < 0.35){ // small wall-hung hand basin, no cabinet
          box(grp, W, 0.15, D, 0, h - 0.15, 0, white); box(grp, 0.06, h - 0.15 - 0.45, 0.06, 0, 0.45, z0 + 0.06, white, { cast: false }) }
        else { box(grp, W, h - 0.04, D, 0, 0, 0, mk(new THREE.Color(0xe7e2d8), 0.6)); box(grp, W, 0.04, D, 0, h - 0.04, 0, white) }
        box(grp, W * 0.7, 0.005, D * 0.6, 0, h, 0.02, mk(new THREE.Color(0xb9c2c6), 0.2), { cast: false });
        box(grp, 0.03, 0.2, 0.03, 0, h, z0 + 0.05, steel); break }
      case 'bathtub': { const h = p.height ? Hh : 0.55; box(grp, W, h, D, 0, 0, 0, white); box(grp, W - 0.12, 0.005, D - 0.12, 0, h, 0, mk(new THREE.Color(0xc8d6dc), 0.15), { cast: false }); break }
      case 'shower': { const gh = p.height ? Hh : 1.95; box(grp, W, 0.03, D, 0, 0, 0, main, { cast: false }); // tray; glass on the front (+x) and side (+z)
        box(grp, 0.012, gh, D, W / 2 - 0.006, 0.03, 0, mat.glass, { cast: false }); box(grp, W, gh, 0.012, 0, 0.03, D / 2 - 0.006, mat.glass, { cast: false });
        box(grp, 0.02, gh, 0.02, W / 2, 0.03, D / 2, mk(new THREE.Color(0x9aa0a4), 0.3)); break }
      case 'bench': { const t = 0.07, bh = p.height ? M(p.height) : 0.46; box(grp, W, t, D, 0, bh - t, 0, main); break }
      case 'wallToilet': { const sh = p.height ? Hh : 0.4; cyl(grp, W / 2, D / 2, 0.22, 0, 0, 0, white); grp.userData.floorElev = Math.max(0, sh - 0.22); break }
      case 'washer': { Hh = p.height ? Hh : 0.85; box(grp, W, Hh, D, 0, 0, 0, white); const door = new THREE.Mesh(new THREE.CylinderGeometry(W * 0.3, W * 0.3, 0.02, 24), mk(new THREE.Color(0x9aa8ae), 0.2));
        door.rotation.x = Math.PI / 2; door.position.set(0, Hh * 0.45, D / 2 + 0.01); grp.add(door); break }
      case 'fridge': Hh = p.height ? Hh : 1.8; box(grp, W, Hh, D, 0, 0, 0, mk(color, 0.3)); box(grp, 0.02, Hh * 0.5, 0.03, W * 0.35, Hh * 0.35, D / 2 + 0.015, dark); break;
      case 'cooktop': box(grp, W, 0.02, D, 0, 0, 0, black, { cast: false }); break; // sits on the counter
      case 'tv': { const th = p.height ? Hh : 0.72; box(grp, W, th, D, 0, 0, 0, black); grp.userData.floorElev = 0.55; break }
      case 'light': { const r = Math.min(W, D) / 2, gl = mk(new THREE.Color(0xf3efe2), 0.3); gl.userData.glow = '#ffe2b0'; gl.userData.pid = st.buildPid; (st.glowMats ||= []).push(gl);
        cyl(grp, r, r, 0.14, 0, 0, 0, gl); cyl(grp, 0.006, 0.006, Math.max(0.05, Hh - 0.14), 0, 0.14, 0, black); break }
      case 'grill': { Hh = p.height ? Hh : 1.05; const wk = 0.85, bw = Math.min(W * 0.6, 0.65); // cart grill: cabinet, side shelves, hood
        box(grp, bw, wk - 0.04, D * 0.9, 0, 0, 0, dark); box(grp, W, 0.03, D, 0, wk - 0.03, 0, steel);
        box(grp, bw, Math.max(0.05, Hh - wk), D * 0.85, 0, wk, -0.01, main); break }
      default: box(grp, W, Hh, D, 0, 0, 0, main);
    }
    grp.traverse(o => { if (o.isMesh){ o.userData.ownMat = true; o.userData.pid = it.id } });
    grp.position.set(M(it.x), 0, M(it.y)); grp.rotation.y = -(it.rotation || 0) * Math.PI / 180;
    return grp;
  }
  // plan-space containment of a point inside an item's rotated footprint (cm)
  function contains(it, x, y){ const a = (it.rotation || 0) * Math.PI / 180, dx = x - it.x, dy = y - it.y;
    const lx = dx * Math.cos(a) + dy * Math.sin(a), ly = -dx * Math.sin(a) + dy * Math.cos(a);
    return Math.abs(lx) <= it.footprint.w / 2 + 1 && Math.abs(ly) <= it.footprint.d / 2 + 1 }
  /* ---------- draw-call diet ----------
     A detailed model is dozens of small meshes (books, handles, slats); each is one draw call, twice with shadows.
     mergeItem bakes an item's static meshes into one mesh per material (same look, same picking: the merged mesh keeps the
     item's pid). Left alone: clock hands (they turn), glTF meshes (shared with a cache), multi-material meshes and lights. */
  function mergeItem(g, skip = null){ g.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), buckets = new Map(), take = [];
    g.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || o.userData.shared || !o.visible || skip?.(o)) return;
      for (let a = o.parent; a && a !== g; a = a.parent) if (a.userData.clock || !a.visible) return;
      const gm = o.geometry; if (!gm?.attributes?.position || gm.morphAttributes?.position) return;
      if (new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld).determinant() < 0) return; // mirrored parts stay separate (baking would turn them inside out)
      // plain opaque colours (books, handles, toys…) share one vertex-coloured material per finish (roughness / metalness / side)
      const mt = o.material, plain = mt.isMeshStandardMaterial && !mt.map && !mt.transparent && !mt.vertexColors && !mt.userData.glow && !mt.userData.lift && !mt.userData.front && !(mt.emissive && mt.emissive.getHex()) && !mt.clippingPlanes?.length && !gm.attributes.color;
      const mk = plain ? ['vc', mt.roughness.toFixed(2), mt.metalness.toFixed(2), mt.side, mt.polygonOffset ? mt.polygonOffsetFactor + '/' + mt.polygonOffsetUnits : '', mt.flatShading ? 1 : 0].join(':') : mt.uuid;
      const key = [mk, Object.keys(gm.attributes).sort().join(','), gm.index ? 1 : 0, o.castShadow ? 1 : 0, o.receiveShadow ? 1 : 0, o.renderOrder, o.userData.noPick ? 1 : 0].join('|');
      (buckets.get(key) || buckets.set(key, []).get(key)).push(o) });
    for (const [key, list] of buckets){ if (list.length < 2) continue; const vc = key.startsWith('vc:');
      const geos = list.map(o => { const c = o.geometry.clone(); c.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); c.clearGroups?.();
        if (vc){ const n = c.attributes.position.count, a = new Float32Array(n * 3), col = o.material.color; for (let i = 0; i < n; i++){ a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b } c.setAttribute('color', new THREE.BufferAttribute(a, 3)) }
        return c });
      const merged = mergeGeometries(geos, false); geos.forEach(c => c.dispose()); if (!merged) continue;
      const o0 = list[0]; let mat = o0.material;
      if (vc){ mat = o0.material.clone(); mat.vertexColors = true; mat.color.set(0xffffff); mat.userData = { ...o0.material.userData } }
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = o0.castShadow; m.receiveShadow = o0.receiveShadow; m.renderOrder = o0.renderOrder; m.userData = { ...o0.userData, merged: true };
      g.add(m); for (const o of list){ o.parent.remove(o); if (!o.userData.shared) o.geometry.dispose() } take.push(m) }
    return take.length }
  /* walk mode: skip items that no straight line of sight can reach. In plan (cm), from the eye to 9 points of the item's footprint
     (corners, edge midpoints, center, pulled 3 cm inward): an item is drawn when any line misses every solid wall piece. Openings of any kind
     (doors, passages, windows) count as see-through, furniture never blocks, so it errs on the side of drawing. Recomputed when the eye moves
     ~20 cm, never on turning (the frustum already handles direction). The shadow map keeps hidden items, so their shadows stay. */
  function losRects(){ if (st.los?.key === st.structKey) return st.los.r; const g = st.structure?.geometry, out = []; if (!g){ return [] }
    for (const w of g.walls || []){ const [x, y, ww, hh] = w.rect, horiz = ww >= hh, a0 = horiz ? x : y, a1 = a0 + (horiz ? ww : hh);
      const ops = (g.openings || []).filter(o => o.wallId === w.id).map(o => [Math.max(a0, Math.min(o.from, o.to)), Math.min(a1, Math.max(o.from, o.to))]).sort((p, q) => p[0] - q[0]);
      let cur = a0; const push = (s0, s1) => { if (s1 - s0 < 1) return; const r = horiz ? [s0, y, s1, y + hh] : [x, s0, x + ww, s1];
        out.push([r[0] + 2, r[1] + 2, r[2] - 2, r[3] - 2]) }; // shrunk 2 cm: items standing against a wall stay visible from their own side
      for (const [o0, o1] of ops){ push(cur, o0); cur = Math.max(cur, o1) } push(cur, a1) }
    st.los = { key: st.structKey, r: out.filter(r => r[2] > r[0] && r[3] > r[1]) }; return st.los.r }
  const segHitsRect = (x0, y0, x1, y1, r) => { let t0 = 0, t1 = 1; const dx = x1 - x0, dy = y1 - y0;
    for (const [p, q] of [[-dx, x0 - r[0]], [dx, r[2] - x0], [-dy, y0 - r[1]], [dy, r[3] - y0]]){
      if (p === 0){ if (q < 0) return false } else { const t = q / p; if (p < 0){ if (t > t1) return false; if (t > t0) t0 = t } else { if (t < t0) return false; if (t < t1) t1 = t } } }
    return t0 < t1 };
  function itemPts(it){ const w = (it.footprint?.w || 40) / 2 - 3, d = (it.footprint?.d || 40) / 2 - 3, a = (it.rotation || 0) * Math.PI / 180, c = Math.cos(a), s2 = Math.sin(a), out = [];
    for (const [u, v] of [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]]){ const lx = u * Math.max(0, w), ly = v * Math.max(0, d); out.push([it.x + lx * c - ly * s2, it.y + lx * s2 + ly * c]) }
    return out }
  function cullTick(){ if (st.view !== 'walk') return; const cx = camW.position.x * 100, cz = camW.position.z * 100;
    const sig = Math.round(cx / 20) + ':' + Math.round(cz / 20) + ':' + st.structKey; if (sig === st.cullRoom) return; st.cullRoom = sig; st.dirty = true;
    const R = losRects(), near = R.filter(r => true);
    st.groups.forEach(g => { const pts = g.userData.vpts; if (!pts){ g.visible = true; return }
      g.visible = pts.some(([px, py]) => !near.some(r => segHitsRect(cx, cz, px, py, r))) }) }
  function setItems(items, sel){ st.lastItems = items; st.lastSel = sel; st.dirty = st.shadowDirty = true;
    const key = JSON.stringify(items.map(i => [i.id, i.x, i.y, i.rotation, i.layer, i.product.updatedAt, i.product.color, i.product.footprint, i.product.symbol, i.product.height, i.product.elev, i.elev, i.footprint, i.product.model, i.product.mesh]));
    if (key !== st.itemsKey){ disposeGroup(gItems); st.groups.clear(); st.glowMats = []; st.liftMats = []; st.clockHands = []; st.fixtureLights = []; st.fixtureRooms = new Set();
      // one broken product must not take the whole 3D view down: it is skipped (and reported once in the console)
      items = items.filter(it => { try { const g = buildItem(it); gItems.add(g); st.groups.set(it.id, g); return true } catch (err){ console.warn('3D: skipped item', it.id, err); return false } });
      // stacking: small items rest on the tallest host under their center; explicit product.elev (cm) wins
      const tops = new Map(items.map(it => [it.id, new THREE.Box3().setFromObject(st.groups.get(it.id)).max.y]));
      // elevation: placement.elev (cm) → product.elev → stacked on host → symbol's natural mounting height → floor
      const elevOf = it => it.elev != null ? M(it.elev) : it.product.elev != null ? M(it.product.elev) : null;
      items.forEach(it => { const g = st.groups.get(it.id); let e = elevOf(it);
        if (e == null && STACKS(it)){ let best = null;
          items.forEach(h => { if (h === it || STACKS(h) || !contains(h, it.x, it.y)) return; const t = tops.get(h.id) + (elevOf(h) || 0); if (t < 1.6 && (best == null || t > best)) best = t });
          e = best }
        g.position.y = e ?? g.userData.floorElev ?? 0 });
      // coplanar faces (a sink set into a counter, a bench on a tray) z-fight while the camera moves: smaller items win depth ties
      const shared = new Set(Object.values(finishCache));
      // sheer blinds and curtains hang in front of windows, behind lamps and furniture: no depth offset for them (a slope-scaled offset
      // pulled them in front of lamps seen at a grazing angle), and they draw first among the see-through things
      const sheer = it => it.product.roller || it.product.curtain;
      items.forEach(it => { if (!sheer(it)) return; st.groups.get(it.id)?.traverse(o => { if (o.isMesh && [].concat(o.material).some(m => m?.transparent)) o.renderOrder = -1 }) });
      items.forEach(it => { if (sheer(it)) return; const a = (it.footprint.w || 0) * (it.footprint.d || 0) / 1e4, k = a < 0.3 ? 3 : a < 1.2 ? 2 : a < 2.5 ? 1 : 0; if (!k) return;
        const cl = new Map(); // one clone per shared material per item, so the item's parts can still be merged
        st.groups.get(it.id)?.traverse(o => { if (!o.isMesh) return;
          const fix = m => { if (!m) return m; if (shared.has(m)) m = cl.get(m) || cl.set(m, m.clone()).get(m); m.polygonOffset = true; m.polygonOffsetFactor = -k; m.polygonOffsetUnits = -2 * k; return m };
          o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material) }) });
      st.groups.forEach(g => { try { mergeItem(g) } catch (err){ console.warn('3D: merge skipped', g.userData.pid, err) } });
      items.forEach(it => { const g = st.groups.get(it.id); if (g) g.userData.vpts = it.light?.always || it.product?.overhead ? null : itemPts(it) }); st.cullRoom = undefined;
      items.forEach(it => { const g = st.groups.get(it.id); if (!g) return; g.userData.base = g.position.y; g.userData.hung = (elevOf(it) ?? 0) > 0;
        g.userData.top = new THREE.Box3().setFromObject(g).max.y; g.userData.clip = null });
      // fixtures: product.light = {at:[x,y,z] cm in the model (z up from the item's base), color, intensity (cd), distance (m)}
      const spaces = st.structure ? [...st.structure.geometry.rooms, ...st.structure.geometry.outdoor] : [];
      items.forEach(it => { try { const lt = it.product.light; if (!lt || lt.on === false) return; const g = st.groups.get(it.id); if (!g) return;
        // at: one point [x,y,z] or several [[x,y,z],…] (a rail of lamps); intensity is shared between them.
        // spot: cone angle in degrees → the light falls downward (shaded lamps) instead of in every direction
        const pts = (Array.isArray(lt.at?.[0]) ? lt.at : [lt.at || [0, 0, 10]]).filter(q => Array.isArray(q) && q.length >= 3), col = new THREE.Color(lt.color || '#ffd9a8'), I = (lt.intensity ?? 25) / pts.length;
        pts.forEach(([lx, ly, lz]) => { let L;
          if (lt.spot){ L = new THREE.SpotLight(col, I, lt.distance ?? 9, Math.min(Math.PI / 2 - 0.01, lt.spot * Math.PI / 360), lt.penumbra ?? 0.75, 2);
            const tg = new THREE.Object3D(); tg.position.set(M(lx), M(lz) - 1, M(ly)); g.add(tg); L.target = tg }
          else L = new THREE.PointLight(col, I, lt.distance ?? 9, 2);
          L.position.set(M(lx), M(lz), M(ly)); L.userData.always = !!lt.always; L.userData.pid = it.id; g.add(L); st.fixtureLights.push(L) });
        if (lt.always) g.traverse(o => { if (o.isMesh) [].concat(o.material).forEach(m => { if (m?.userData?.glow) m.userData.always = true }) });
        const r = spaces.find(r => inPolyCm([it.x, it.y], r.polygon)); if (r) st.fixtureRooms.add(r.id) } catch (err){ console.warn('3D: light skipped', it.id, err) } });
      updateLights();
      tuneEnv(gItems);
      st.itemsKey = key; st.cutSig = '' }
    st.locked = new Map(items.map(i => [i.id, i.locked]));
    gSel.clear(); for (const id of sel){ const g = st.groups.get(id); if (!g) continue; const h = new THREE.BoxHelper(g, new THREE.Color(cssVar('--accent', '#1f4d45'))); h.material.depthTest = false; h.renderOrder = 10; gSel.add(h) }
  }

  /* ---------- dollhouse cutaway ----------
     Only what stands between the camera and the point it looks at is cut to 110 cm: walls and door leaves on the camera's side
     lose their upper part, tall pieces there are squeezed, hung pieces there are clipped (or hidden when entirely above the cut).
     Walls and objects on the far side keep their full height, so wall-hung things (guitars, TV, mirror) show whole and in place. */
  function applyCut(){ st.dirty = st.shadowDirty = true; const on = st.cut && st.view === 'overview';
    const dx = camO.position.x - orbit.target.x, dz = camO.position.z - orbit.target.z, n = Math.hypot(dx, dz) || 1, ux = dx / n, uz = dz / n;
    const front = (x, z) => on && ((x - orbit.target.x) * ux + (z - orbit.target.z) * uz) > -0.4;
    (st.upperMeshes || []).forEach(m => { m.visible = !front(m.position.x, m.position.z) });
    (st.leafMeshes || []).forEach(m => { m.scale.y = front(m.position.x, m.position.z) ? CUT_H / 2.05 : 1 });
    const setClip = (g, clip) => { if (g.userData.clip === clip) return; g.userData.clip = clip;
      g.traverse(o => { if (!o.isMesh) return; (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m){ m.clippingPlanes = clip; m.needsUpdate = true } }) }) };
    st.groups.forEach(g => { const u = g.userData; if (u.overhead){ g.visible = st.view === 'walk'; return } if (u.base == null) return;
      if (!front(g.position.x, g.position.z)){ g.visible = true; g.scale.y = 1; setClip(g, null); return }
      if (!u.hung){ g.visible = true; setClip(g, null); g.scale.y = u.top > CUT_H + 0.05 ? Math.max(0.05, (CUT_H - u.base) / (u.top - u.base)) : 1; return }
      g.scale.y = 1; if (u.base >= CUT_H - 0.02){ g.visible = false; return } g.visible = true; setClip(g, [CUT_PLANE]) });
    gSel.children.forEach(h => h.update?.()) }
  function cutTick(){ const sig = st.cut && st.view === 'overview' ? [Math.round(Math.atan2(camO.position.z - orbit.target.z, camO.position.x - orbit.target.x) * 12), Math.round(orbit.target.x * 3), Math.round(orbit.target.z * 3)].join() : 'off';
    if (sig !== st.cutSig){ st.cutSig = sig; applyCut() } }
  /* ---------- cameras ---------- */
  function size(){ st.dirty = true; const r = container.getBoundingClientRect(); const w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false); camO.aspect = camW.aspect = w / h; camO.updateProjectionMatrix(); camW.updateProjectionMatrix() }
  new ResizeObserver(size).observe(container);
  function homeOverview(animate = true){ const s = st.span, c = st.center;
    const to = { target: c.clone(), pos: new THREE.Vector3(c.x + s * 0.55, s * 1.05, c.z + s * 0.95) }; flyO(to, animate) }
  function flyO(to, animate){ if (!animate){ orbit.target.copy(to.target); camO.position.copy(to.pos); orbit.update(); return }
    st.anim = { t: 0, from: { target: orbit.target.clone(), pos: camO.position.clone() }, to } }
  function setWalk(x, z, yaw){ camW.position.set(x, EYE, z); st.yaw = yaw; st.pitch = -0.08; applyLook() }
  function applyLook(){ const dir = new THREE.Vector3(Math.cos(st.pitch) * Math.cos(st.yaw), Math.sin(st.pitch), Math.cos(st.pitch) * Math.sin(st.yaw)); camW.lookAt(camW.position.clone().add(dir)) }
  const inPoly = ([x, y], poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++){ const [xi, yi] = poly[i], [xj, yj] = poly[j]; if (((yi > y) !== (yj > y)) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c } return c };
  function roomView(r){ // stand near the room corner farthest from its label point, look across the room
    let best = null; for (const v of r.poly){ const d = Math.hypot(v[0] - r.cx, v[1] - r.cy); if (!best || d > best.d) best = { v, d } }
    let px = best.v[0] + (r.cx - best.v[0]) * 0.18, py = best.v[1] + (r.cy - best.v[1]) * 0.18;
    if (!inPoly([px, py], r.poly)){ px = r.cx; py = r.cy }
    return { x: M(px), z: M(py), yaw: Math.atan2(r.cy - py, r.cx - px) } }
  function collide(x, z){ const R = 0.18; return st.colliders.some(c => x > c.x0 - R && x < c.x1 + R && z > c.z0 - R && z < c.z1 + R) }
  function freeNear(x, z){ if (!collide(x, z)) return [x, z]; // nearest walkable point, searching outward in rings
    for (let r = 0.05; r < 0.8; r += 0.05) for (let a = 0; a < 16; a++){ const nx = x + Math.cos(a * Math.PI / 8) * r, nz = z + Math.sin(a * Math.PI / 8) * r; if (!collide(nx, nz)) return [nx, nz] }
    return null }
  function glideTo(x, z){ const f = freeNear(x, z); if (!f) return; st.glide = { t: 0, from: camW.position.clone(), to: new THREE.Vector3(f[0], EYE, f[1]) } }
  /* ---------- focus: put the camera on an item or a room ---------- */
  const roomAtCm = (x, y) => st.rooms.find(r => inPoly([x, y], r.poly)) || null;
  const nearestRoom = (x, y) => st.rooms.reduce((b, r) => { const d = Math.hypot(r.cx - x, r.cy - y); return !b || d < b.d ? { r, d } : b }, null)?.r || null;
  function itemBox(pid){ const g = st.groups.get(pid); if (!g) return null; g.updateMatrixWorld(true); const b = new THREE.Box3();
    g.traverse(o => { if (o.isMesh && !o.userData.noPick) b.expandByObject(o) }); if (b.isEmpty()) b.setFromObject(g); if (b.isEmpty()) return null;
    return { g, c: b.getCenter(new THREE.Vector3()), s: b.getSize(new THREE.Vector3()), front: [Math.sin(g.rotation.y), Math.cos(g.rotation.y)] } }
  // a wall (or any structure) between two points at eye level / item height?
  // also other items in the way (an armchair in front of a door), but not the target item itself
  function blocked(from, to, pid, structOnly = false){ const d = to.clone().sub(from), L = d.length(); if (L < 0.05) return false; ray.set(from, d.normalize()); ray.far = L - 0.12;
    const solid = h => h.object.isMesh && h.object.visible && !(Array.isArray(h.object.material) ? false : h.object.material?.transparent);
    const hit = ray.intersectObjects(gStruct.children, true).find(solid) || !structOnly && ray.intersectObjects(gItems.children, true).find(h => solid(h) && shownHit(h) && h.object.userData.pid !== pid);
    ray.far = Infinity; return !!hit }
  // walk-mode spot in front of an item: front, then the sides, then the back (or the side nearest `prefer` first); inside its room, free, with a clear view
  function walkSpotFor(pid, prefer){ scene.updateMatrixWorld(true); const ib = itemBox(pid); if (!ib) return null; const { c, s, front } = ib;
    const room = roomAtCm(c.x * 100, c.z * 100) || nearestRoom(c.x * 100, c.z * 100);
    const rot = ([x, z], a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];
    let dirs = [front, rot(front, Math.PI / 2), rot(front, -Math.PI / 2), rot(front, Math.PI)];
    if (prefer) dirs = dirs.map((d, i) => ({ d, k: d[0] * prefer[0] + d[1] * prefer[1] - i * 0.01 })).sort((a, b) => b.k - a.k).map(o => o.d);
    const big = Math.max(s.x, s.z, s.y), d0 = Math.min(3.2, Math.max(1.5, big * 1.8)), look = new THREE.Vector3(c.x, Math.max(0.15, c.y), c.z);
    for (const k of [1, 0.75, 0.5]) for (const [dx, dz] of dirs){ const half = Math.abs(dx) * s.x / 2 + Math.abs(dz) * s.z / 2, dist = Math.max(d0 * k, half + 0.6);
      const x = c.x + dx * dist, z = c.z + dz * dist;
      if (room && !inPoly([x * 100, z * 100], room.poly)) continue; if (collide(x, z)) continue;
      if (blocked(new THREE.Vector3(x, EYE, z), look, pid)) continue;
      return { x, z, look } }
    const f = freeNear(c.x + front[0] * d0, c.z + front[1] * d0); if (f) return { x: f[0], z: f[1], look };
    if (room){ const v = roomView(room); return { x: v.x, z: v.z, look } } return null }
  // frame a group of points (cm; [x, y, top]) in one room: compare mode's default view of where a branch changed things.
  // Walk: the free spot in the room that sees every point within ~85% of the horizontal field of view, from as far back as fits,
  // with a clear line to the group's center; overview: orbit on the centroid, distance fitted to the group's extent.
  function frameSpot({ pts, room: roomId, animate = false }){ if (!pts?.length) return false;
    const P = pts.map(([x, y, h]) => [M(x), M(y), M(h ?? 80)]), cx = P.reduce((a, p) => a + p[0], 0) / P.length, cz = P.reduce((a, p) => a + p[1], 0) / P.length;
    const ext = Math.max(...P.map(p => Math.hypot(p[0] - cx, p[1] - cz))), cy = Math.max(0.3, P.reduce((a, p) => a + p[2] / 2, 0) / P.length);
    const room = st.rooms.find(r => r.id === roomId) || roomAtCm(cx * 100, cz * 100) || nearestRoom(cx * 100, cz * 100);
    if (st.view !== 'walk'){ orbitTo(cx, cz, ext * 2.4 + 2.2, null, animate); return true }
    scene.updateMatrixWorld(true);
    const hfov = 2 * Math.atan(Math.tan(camW.fov * Math.PI / 360) * (camW.aspect || 1.5)), look = new THREE.Vector3(cx, cy, cz);
    const xs = room ? room.poly.map(p => M(p[0])) : [cx - 3, cx + 3], zs = room ? room.poly.map(p => M(p[1])) : [cz - 3, cz + 3];
    let best = null;
    for (let x = Math.min(...xs) + 0.25; x <= Math.max(...xs) - 0.25; x += 0.2) for (let z = Math.min(...zs) + 0.25; z <= Math.max(...zs) - 0.25; z += 0.2){
      if (room && !inPoly([x * 100, z * 100], room.poly)) continue; if (collide(x, z)) continue;
      const d = Math.hypot(cx - x, cz - z); if (d < Math.max(1.3, ext + 0.6)) continue;
      const yaw = Math.atan2(cz - z, cx - x); let spread = 0;
      for (const p of P){ let a = Math.atan2(p[1] - z, p[0] - x) - yaw; a = Math.atan2(Math.sin(a), Math.cos(a)); spread = Math.max(spread, Math.abs(a) * 2) }
      const fits = spread <= hfov * 0.85, score = (fits ? 10 : 0) - Math.abs(d - Math.max(2.4, ext * 2.2)) - (fits ? 0 : spread);
      if (best && score <= best.score) continue;
      if (blocked(new THREE.Vector3(x, EYE, z), look, null, true)) continue;
      best = { x, z, score } }
    if (!best){ if (room){ const v = roomView(room); best = { x: v.x, z: v.z } } else return false }
    st.glide = null; camW.position.set(best.x, EYE, best.z); lookAt(look); return true }
  // compare mode: changed items get a coloured outline (hidden behind walls, unlike the selection's) and a tinted floor patch,
  // so they read as "changed here", not as selected. kind: add (green), remove (red), move / change (amber)
  const MARK_C = { add: '#2e9a4f', remove: '#c0492f', move: '#d18a1a', change: '#d18a1a' };
  function drawMarks(marks){ gMark.traverse(o => { if (o.isMesh || o.isLineSegments){ o.geometry?.dispose(); o.material?.dispose() } }); gMark.clear();
    for (const { id, kind } of marks || []){ const g = st.groups.get(id); if (!g) continue; g.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(g); if (b.isEmpty()) continue; const col = new THREE.Color(MARK_C[kind] || MARK_C.change);
      const h = new THREE.Box3Helper(b, col); h.material.transparent = true; h.material.opacity = 0.9; gMark.add(h);
      const sz = b.getSize(new THREE.Vector3()), pad = 0.06;
      const f = new THREE.Mesh(new THREE.PlaneGeometry(sz.x + pad * 2, sz.z + pad * 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false }));
      f.rotation.x = -Math.PI / 2; f.position.set((b.min.x + b.max.x) / 2, 0.006, (b.min.z + b.max.z) / 2); f.renderOrder = 2; gMark.add(f) } }
  function lookAt(p){ const dx = p.x - camW.position.x, dz = p.z - camW.position.z; st.yaw = Math.atan2(dz, dx); st.pitch = Math.max(-1.1, Math.min(1.1, Math.atan2(p.y - EYE, Math.hypot(dx, dz)))); applyLook() }
  function orbitTo(x, z, span, dir, animate){ // dir: unit [x,z] the camera looks along (null keeps the current azimuth)
    const s = Math.max(2.2, Math.min(9, span)); let ux, uz;
    if (dir){ ux = -dir[0]; uz = -dir[1] } else { const o = camO.position.clone().sub(orbit.target); const n = Math.hypot(o.x, o.z) || 1; ux = o.x / n; uz = o.z / n }
    flyO({ target: new THREE.Vector3(x, 0, z), pos: new THREE.Vector3(x + ux * s * 1.0, s * 1.05, z + uz * s * 1.0) }, animate) }
  function focusItem(pid, { prefer = null, animate = true } = {}){ const ib = itemBox(pid); if (!ib) return false;
    if (st.view === 'walk'){ const sp = walkSpotFor(pid, prefer); if (!sp) return false; st.glide = null; camW.position.set(sp.x, EYE, sp.z); lookAt(sp.look) }
    else { const big = Math.max(ib.s.x, ib.s.z, ib.s.y); orbitTo(ib.c.x, ib.c.z, big * 2.6 + 1.6, prefer ? [-prefer[0], -prefer[1]] : null, animate) }
    return true }
  function focusRoom(id, { dir = null, animate = true } = {}){ const r = st.rooms.find(r => r.id === id); if (!r) return false;
    if (st.view === 'walk'){ const v = roomView(r); st.glide = null; setWalk(v.x, v.z, v.yaw) }
    else { const xs = r.poly.map(p => p[0]), ys = r.poly.map(p => p[1]); orbitTo(M(r.cx), M(r.cy), M(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))) * 1.05 + 0.8, dir, animate) }
    return true }
  // heading of the active camera, snapped to the nearest plan axis ([x,z] unit vector)
  function axisHeading(){ let fx, fz; if (st.view === 'walk'){ fx = Math.cos(st.yaw); fz = Math.sin(st.yaw) } else { const d = orbit.target.clone().sub(camO.position); fx = d.x; fz = d.z }
    return Math.abs(fx) >= Math.abs(fz) ? [Math.sign(fx) || 1, 0] : [0, Math.sign(fz) || 1] }

  /* ---------- input ---------- */
  const dom = renderer.domElement, ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  // overhead structures (a pergola, its downlights: product.overhead) show only in walk mode, like ceilings, so the overview sees under them
  function overheadVis(){ st.dirty = st.shadowDirty = true; st.cullRoom = undefined; for (const g of gItems.children) if (g.userData.overhead) g.visible = st.view === 'walk' }
  const shownHit = h => { for (let o = h.object; o; o = o.parent){ if (!o.visible) return false; if (o.userData.noPick) return false } return true };
  const pick = e => { const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, st.view === 'walk' ? camW : camO); const hit = ray.intersectObjects(gItems.children, true).find(shownHit); st.lastPickDist = hit?.distance; return hit ? hit.object.userData.pid : null };
  const floorAt = e => { const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camO); const p = new THREE.Vector3(); return ray.ray.intersectPlane(floorPlane, p) ? p : null };
  /* wall face highlight + picking */
  const gWallHi = new THREE.Group(); scene.add(gWallHi);
  const hiMat = new THREE.MeshBasicMaterial({ color: 0x2f8f7a, transparent: true, opacity: 0.06, depthWrite: false, side: THREE.DoubleSide });
  const hiLine = new THREE.LineBasicMaterial({ color: 0x2f8f7a });
  function markWall(ws){ gWallHi.clear(); if (!ws) return; hiMat.color.set(cssVar('--accent', '#1f4d45')); hiLine.color.set(cssVar('--accent', '#1f4d45'));
    const sp = st.structure ? [...st.structure.geometry.rooms, ...st.structure.geometry.outdoor] : [];
    const target = sp.find(r => inPolyCm([ws.x, ws.y], r.polygon));
    const end = ws.side === 'a' || ws.side === 'b', sgn = ws.side === 'p' || ws.side === 'b' ? 1 : -1;
    for (const m of st.wallMeshes || []){ const r = m.userData.wall; if (r.id !== ws.wallId || !m.visible) continue; if (ws.split && r.zone !== ws.zone) continue; const p = m.geometry.parameters;
      const normX = r.horiz ? end : !end; // face normal along world x?
      const fx = (m.position.x + (normX ? sgn * (p.width / 2 + 0.1) : 0)) * 100, fz = (m.position.z + (normX ? 0 : sgn * (p.depth / 2 + 0.1))) * 100;
      if (target && !inPolyCm([fx, fz], target.polygon)) continue;
      const pg = new THREE.PlaneGeometry(normX ? p.depth : p.width, p.height), pl = new THREE.Mesh(pg, hiMat);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(pg), hiLine); edge.renderOrder = 11; pl.add(edge);
      if (normX){ pl.rotation.y = Math.PI / 2; pl.position.set(m.position.x + sgn * (p.width / 2 + 0.004), m.position.y, m.position.z) }
      else pl.position.set(m.position.x, m.position.y, m.position.z + sgn * (p.depth / 2 + 0.004));
      gWallHi.add(pl) } }
  function pickWall(e){ const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, st.view === 'walk' ? camW : camO); const hit = ray.intersectObjects((st.wallMeshes || []).filter(m => m.visible), false)[0]; st.lastWallDist = hit?.distance; if (!hit) return null;
    const ref = hit.object.userData.wall, n = hit.face.normal, across = ref.horiz ? n.z : n.x, along = ref.horiz ? n.x : n.z;
    let side, ox = 0, oz = 0;
    if (Math.abs(across) > 0.5){ side = across > 0 ? 'p' : 'n'; const o = (across > 0 ? 1 : -1) * 0.1; if (ref.horiz) oz = o; else ox = o }
    else if (Math.abs(along) > 0.5){ side = along > 0 ? 'b' : 'a'; const o = (along > 0 ? 1 : -1) * 0.1; if (ref.horiz) ox = o; else oz = o }
    else return null;
    const wall = st.structure.geometry.walls.find(w => w.id === ref.id);
    return { wallId: ref.id, side, zone: ref.zone, split: !!(wall?.splits?.length), x: Math.round((hit.point.x + ox) * 100), y: Math.round((hit.point.z + oz) * 100) } }
  let down = null;
  // compare mode: the pane the user touches leads, the others follow its camera
  dom.addEventListener('wheel', () => hooks.onInteract?.(), { passive: true });
  dom.addEventListener('pointerdown', e => { hooks.onInteract?.(); dom.focus(); down = { x: e.clientX, y: e.clientY, moved: false, btn: e.button, mod: e.metaKey || e.ctrlKey || e.shiftKey };
    if (st.view === 'overview' && e.button === 0 && !down.mod){ const pid = pick(e);
      if (pid && hooks.isSelected(pid) && !st.locked?.get(pid)){ const f = floorAt(e), g = st.groups.get(pid);
        if (f && g){ const kids = (hooks.familyOf?.(pid) || []).map(id => st.groups.get(id)).filter(Boolean).map(k => ({ k, dx: k.position.x - g.position.x, dz: k.position.z - g.position.z }));
          st.drag = { pid, ox: f.x - g.position.x, oz: f.z - g.position.z, kids }; orbit.enabled = false; dom.setPointerCapture(e.pointerId) } } }
    if (st.view === 'walk'){ dom.setPointerCapture(e.pointerId) } });
  dom.addEventListener('pointermove', e => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; if (Math.hypot(dx, dy) > 4) down.moved = true;
    if (st.drag){ const f = floorAt(e), g = st.groups.get(st.drag.pid); if (f && g){ g.position.x = f.x - st.drag.ox; g.position.z = f.z - st.drag.oz;
        st.drag.kids.forEach(({ k, dx, dz }) => { k.position.x = g.position.x + dx; k.position.z = g.position.z + dz }); gSel.children.forEach(h => h.update?.()); st.dirty = st.shadowDirty = true } return }
    if (st.view === 'walk' && down.moved){ st.yaw += (e.movementX || 0) * 0.0042; st.pitch = Math.max(-1.2, Math.min(1.2, st.pitch - (e.movementY || 0) * 0.0042)); applyLook() } });
  // a double-click widens the selection to the item's whole attached family only when the item was selected before the first click;
  // otherwise walk mode keeps gliding to the floor point
  const quick = e => st.lastUp && performance.now() - st.lastUp.t < 400 && Math.hypot(e.clientX - st.lastUp.x, e.clientY - st.lastUp.y) < 12;
  dom.addEventListener('pointerup', e => { const d = st.drag; st.drag = null; orbit.enabled = st.view === 'overview';
    if (d){ const g = st.groups.get(d.pid);
      if (down?.moved && g) hooks.onMove(d.pid, Math.round(g.position.x * 1000) / 10, Math.round(g.position.z * 1000) / 10, e.altKey);
      else if (!down?.moved){ if (quick(e) && st.lastUp.pid === d.pid && st.lastUp.was){ st.lastUp = null; hooks.onWiden?.(d.pid) }
        else if (quick(e) && st.lastUp.pid === d.pid){ st.lastUp = null; overviewJump(e) } // double-click on an item that wasn't selected: fly there
        else { st.lastUp = { t: performance.now(), x: e.clientX, y: e.clientY, pid: d.pid, was: hooks.isSelected(d.pid) }; hooks.onSelect(d.pid, false) } } }
    else if (down && !down.moved && down.btn === 0 && quick(e)){
      const lu = st.lastUp; st.lastUp = null;
      if (lu.pid && lu.was && pick(e) === lu.pid) hooks.onWiden?.(lu.pid); else if (st.view === 'walk') floorJump(e); else overviewJump(e) }
    else if (down && !down.moved && down.btn === 0){ // nearest of item or wall face wins, so a wall in front of an item takes the click
      st.lastUp = { t: performance.now(), x: e.clientX, y: e.clientY };
      let pid = pick(e), wf = !down.mod ? pickWall(e) : null;
      if (pid && wf){ const di = st.lastPickDist ?? Infinity, dw = st.lastWallDist ?? Infinity; if (dw < di) pid = null; else wf = null }
      if (pid && !wf){ st.lastUp.pid = pid; st.lastUp.was = hooks.isSelected(pid) }
      if (wf && hooks.onWall) hooks.onWall(wf); else hooks.onSelect(pid, down.mod) }
    down = null });
  // walk keys are read at the window level, so they keep working after clicking a panel button (only typing in a field is excluded)
  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight', 'KeyQ', 'KeyE'];
  const typing = e => e.target?.closest?.('input,textarea,select,[contenteditable]');
  // grab mode (G in the app): the movement keys move the selected item instead of the camera, relative to the view heading, snapped to the plan axes
  const GRAB_KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', KeyR: 'u', PageUp: 'u', KeyF: 'd', PageDown: 'd', KeyQ: 'ccw', KeyE: 'cw' };
  function grabKey(e){ const k = GRAB_KEYS[e.code]; if (!k) return false; e.preventDefault(); e.stopPropagation();
    const now = performance.now(); if (!e.repeat || !st.grabHeld) st.grabHeld = now; const accel = e.repeat && now - st.grabHeld > 500 ? 2 : 1;
    const step = (e.shiftKey ? 1 : e.altKey ? 25 : 5) * accel, rstep = e.shiftKey ? 1 : 5;
    const [fx, fz] = axisHeading(), rx = -fz, rz = fx; const mv = { dx: 0, dy: 0, dz: 0, drot: 0 };
    if (k === 'f'){ mv.dx = fx * step; mv.dy = fz * step } else if (k === 'b'){ mv.dx = -fx * step; mv.dy = -fz * step }
    else if (k === 'r'){ mv.dx = rx * step; mv.dy = rz * step } else if (k === 'l'){ mv.dx = -rx * step; mv.dy = -rz * step }
    else if (k === 'u') mv.dz = step; else if (k === 'd') mv.dz = -step; else mv.drot = (k === 'cw' ? 1 : -1) * rstep;
    hooks.onNudge?.(mv); return true }
  window.addEventListener('keydown', e => { if (!st.active || st.follower || typing(e) || e.metaKey || e.ctrlKey) return;
    if (st.grab && grabKey(e)) return;
    if (e.altKey) return;
    if (MOVE_KEYS.includes(e.code)){ st.keys.add(e.code); e.preventDefault(); e.stopPropagation() } }, true);
  window.addEventListener('keyup', e => st.keys.delete(e.code), true);
  window.addEventListener('blur', () => st.keys.clear());
  function floorJump(e){ const r = dom.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camW); const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(floorPlane, p)) return false; // street-view style: double-click the floor to go there
    if (p.distanceTo(camW.position) > 25) return false; glideTo(p.x, p.z); return true }
  // overview: double-click the floor (or an item) to fly the orbit center there, keeping the current angle and distance
  function overviewJump(e){ const p = floorAt(e); if (!p) return false; const off = camO.position.clone().sub(orbit.target);
    flyO({ target: new THREE.Vector3(p.x, 0, p.z), pos: new THREE.Vector3(p.x, 0, p.z).add(off) }, true); return true }

  function tickClocks(force){ const hs = st.clockHands; if (!hs?.length || (!force && document.hidden)) return;
    const d = new Date(), s = d.getSeconds() + d.getMilliseconds() / 1000, m = d.getMinutes() + s / 60, hr = (d.getHours() % 12) + m / 60;
    for (const h of hs){ const deg = h.userData.clock === 'second' ? s * 6 : h.userData.clock === 'minute' ? m * 6 : hr * 30; h.rotation.z = -h.userData.sx * deg * Math.PI / 180 } }
  /* ---------- loop ---------- */
  const clock = new THREE.Clock();
  let fpsN = 0, fpsT = performance.now(); st.fps = 0;
  function tick(){ if (!st.active) return; requestAnimationFrame(tick);
    fpsN++; const now = performance.now(); if (now - fpsT > 1000){ st.fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now; hooks.onFps?.(st.fps) }
    try { frame(Math.min(0.12, clock.getDelta())) } catch (err){ if (!st.errShown){ st.errShown = true; console.error(err); hooks.onError?.(err) } } }
  function frame(dt){
    if (st.anim){ st.anim.t = Math.min(1, st.anim.t + dt / 0.6); const k = 1 - Math.pow(1 - st.anim.t, 3);
      orbit.target.lerpVectors(st.anim.from.target, st.anim.to.target, k); camO.position.lerpVectors(st.anim.from.pos, st.anim.to.pos, k); if (st.anim.t >= 1) st.anim = null }
    if (st.view === 'walk' && st.glide){ st.glide.t = Math.min(1, st.glide.t + dt / 0.35); const k = 1 - Math.pow(1 - st.glide.t, 3); camW.position.lerpVectors(st.glide.from, st.glide.to, k); applyLook(); if (st.glide.t >= 1) st.glide = null }
    if (st.view === 'walk'){ const K = st.keys, fwd = (K.has('KeyW') || K.has('ArrowUp') ? 1 : 0) - (K.has('KeyS') || K.has('ArrowDown') ? 1 : 0),
        side = (K.has('KeyD') ? 1 : 0) - (K.has('KeyA') ? 1 : 0), turn = (K.has('ArrowRight') || K.has('KeyE') ? 1 : 0) - (K.has('ArrowLeft') || K.has('KeyQ') ? 1 : 0);
      if (turn){ st.yaw += turn * dt * 1.6; applyLook() }
      if (fwd || side){ const sp = (K.has('ShiftLeft') || K.has('ShiftRight') ? 3.2 : 1.5) * dt, cx = Math.cos(st.yaw), sz = Math.sin(st.yaw);
        const nx = camW.position.x + (cx * fwd - sz * side) * sp, nz = camW.position.z + (sz * fwd + cx * side) * sp;
        if (!collide(nx, camW.position.z)) camW.position.x = nx; if (!collide(camW.position.x, nz)) camW.position.z = nz; applyLook() } }
    else { const K = st.keys; // overview keys mirror walk mode: W/S/↑/↓ forward-back along the view heading, A/D sideways, ←/→ Q/E orbit around the center
      const fwd = (K.has('KeyW') || K.has('ArrowUp') ? 1 : 0) - (K.has('KeyS') || K.has('ArrowDown') ? 1 : 0), side = (K.has('KeyD') ? 1 : 0) - (K.has('KeyA') ? 1 : 0),
        turn = (K.has('ArrowRight') || K.has('KeyE') ? 1 : 0) - (K.has('ArrowLeft') || K.has('KeyQ') ? 1 : 0);
      if (fwd || side || turn){ st.anim = null; const off = camO.position.clone().sub(orbit.target), dist = off.length();
        if (turn){ const a = -turn * dt * 1.4, c = Math.cos(a), s2 = Math.sin(a); off.set(off.x * c - off.z * s2, off.y, off.x * s2 + off.z * c) }
        if (fwd || side){ const hx = -off.x, hz = -off.z, n = Math.hypot(hx, hz) || 1, fx = hx / n, fz = hz / n;
          const sp = Math.max(1.2, dist * 0.4) * (K.has('ShiftLeft') || K.has('ShiftRight') ? 2.4 : 1) * dt;
          orbit.target.x += (fx * fwd - fz * side) * sp; orbit.target.z += (fz * fwd + fx * side) * sp }
        camO.position.copy(orbit.target).add(off) }
      orbit.update() }
    cutTick(); cullTick(); const sec = Math.floor(Date.now() / 1000); if (st.clockHands?.length && sec !== st.clockSec){ st.clockSec = sec; tickClocks(); st.dirty = true }
    const camA = st.view === 'walk' ? camW : camO; gSky.position.copy(camA.position);
    // render only when something changed: the camera, the scene (st.dirty), an animation, or once a second as a safety net
    const csig = camSig(camState()), now2 = performance.now();
    if (st.dirty || csig !== st.drawnSig || st.anim || st.glide || st.drag || now2 - (st.drawnAt || 0) > 1000){
      gClouds.rotation.y += Math.min(1, (now2 - (st.drawnAt || now2)) / 1000) * 0.004; if (st.shadowDirty){ renderer.shadowMap.needsUpdate = true; st.shadowDirty = false }
      renderer.render(scene, camA); st.dirty = false; st.drawnSig = csig; st.drawnAt = now2; st.draws = (st.draws || 0) + 1 }
    const c = cam(); const sig = `${c.view}${Math.round(c.x)}${Math.round(c.y)}${Math.round(c.yaw * 50)}`; if (sig !== st.lastCam){ st.lastCam = sig; hooks.onCamera?.(c) }
    if (hooks.onCamSync && !st.follower){ const cs = camState(), k = camSig(cs); if (k !== st.syncSig){ st.syncSig = k; hooks.onCamSync(cs) } } }
  // exact camera state, for keeping several views on the same camera (compare mode)
  function camState(){ if (st.view === 'walk') return { view: 'walk', p: camW.position.toArray(), yaw: st.yaw, pitch: st.pitch };
    return { view: 'overview', p: camO.position.toArray(), t: orbit.target.toArray() } }
  const camSig = cs => [cs.view, ...cs.p, ...(cs.t || [cs.yaw, cs.pitch])].map(v => typeof v === 'number' ? v.toFixed(3) : v).join(',');
  function setCamState(cs){ if (!cs || cs.view !== st.view) return false;
    if (cs.view === 'walk'){ st.glide = null; camW.position.fromArray(cs.p); st.yaw = cs.yaw; st.pitch = cs.pitch; applyLook() }
    else { st.anim = null; camO.position.fromArray(cs.p); orbit.target.fromArray(cs.t); orbit.update() }
    st.syncSig = camSig(camState()); return true }
  function cam(){ if (st.view === 'walk') return { view: 'walk', x: camW.position.x * 100, y: camW.position.z * 100, yaw: st.yaw };
    const d = orbit.target.clone().sub(camO.position); return { view: 'overview', x: orbit.target.x * 100, y: orbit.target.z * 100, yaw: Math.atan2(d.z, d.x) } }

  applySky();

  /* ---------- API ---------- */
  return {
    update({ structure, items, selected, cut, doors = true, finishes = null, wallFinishes = null, wallSel = null, doorOpenings = [], marks = [] }){
      st.doorProd = new Set(doorOpenings);
      const sKey = structure.id + ':' + structure.updatedAt + ':' + (doors ? 1 : 0) + ':' + st.view + ':' + [...st.doorProd].sort().join(',') + ':' + JSON.stringify(finishes || {}) + JSON.stringify(wallFinishes || {});
      const first = !st.structure; st.cut = cut; st.doors = doors; st.finishes = finishes; st.wallFinishes = wallFinishes; st.structure = structure; { const sk0 = skyKey; setSkyDirs(structure?.sky); if (sk0 !== skyKey && !first && st.span){ placeLight(); st.dirty = st.shadowDirty = true } }
      if (sKey !== st.structKey){ buildStructure(structure); tuneEnv(gStruct);
        // static structure pieces (floors, frames, sills, curbs…) merge too; walls stay separate (wall picking, per-face finishes, cutaway)
        try { const keep = new Set([...(st.upperMeshes || []), ...(st.leafMeshes || []), ...(st.wallMeshes || [])]);
          mergeItem(gStruct, o => keep.has(o) || Object.keys(o.userData).length > 0 || o.parent !== gStruct && keep.has(o.parent)) } catch (err){ console.warn('3D: structure merge skipped', err) } st.structKey = sKey; if (first){ size(); homeOverview(false); const r = st.rooms.find(r => r.id === 'main') || st.rooms[0]; const v = roomView(r); setWalk(v.x, v.z, v.yaw) } }
      if (st.cutWas !== cut){ st.cutWas = cut; st.cutSig = '' }
      setItems(items, selected); markWall(wallSel); overheadVis(); drawMarks(marks);
    },
    setActive(on){ if (on === st.active) return; st.active = on; if (on){ size(); clock.getDelta(); tick() } },
    // carry: keep looking at the same area when switching walk <-> overview (used when nothing is selected)
    setView(v, { carry = false } = {}){ if (v === st.view) return; const prev = cam();
      st.view = v; orbit.enabled = v === 'overview'; st.structKey = ''; st.keys.clear(); st.groups.forEach(g => { g.visible = true }); st.cutSig = ''; overheadVis(); dom.focus();
      if (!carry || !st.structure) return;
      if (v === 'walk'){ const f = freeNear(M(prev.x), M(prev.y)); if (f) setWalk(f[0], f[1], prev.yaw) }
      else { const fx = Math.cos(prev.yaw), fz = Math.sin(prev.yaw), x = M(prev.x) + fx * 2.5, z = M(prev.y) + fz * 2.5; orbitTo(x, z, 6, [fx, fz], false) } },
    focusItem, focusRoom, frameSpot,
    // an item's footprint center and top in cm (for framing a group of changes)
    itemSpot(pid){ const ib = itemBox(pid); if (!ib) return null; return [ib.c.x * 100, ib.c.z * 100, (ib.c.y + ib.s.y / 2) * 100] },
    baseOf(pid){ const ib = itemBox(pid); if (!ib) return null; return Math.round((ib.c.y - ib.s.y / 2) * 1000) / 10 },
    // the room under the active camera (walker position or orbit target)
    roomHere(){ const c = cam(); return (roomAtCm(c.x, c.y) || null)?.id || null },
    heading(){ const c = cam(); return [Math.cos(c.yaw), Math.sin(c.yaw)] },
    setGrab(on){ st.grab = !!on; st.keys.clear() },
    camState, setCamState,
    setPixelRatio(pr){ renderer.setPixelRatio(pr); size() },
    get draws(){ return st.draws || 0 },
    // dev aid: why an item keeps several meshes after merging
    meshesOf(pid){ const g = st.groups.get(pid); if (!g) return null; const out = []; g.traverse(o => { if (o.isMesh) out.push({ mat: Array.isArray(o.material) ? 'multi' : o.material.uuid.slice(0, 6), name: o.material?.name || '', attrs: Object.keys(o.geometry.attributes).join(','), idx: !!o.geometry.index, merged: !!o.userData.merged, vis: o.visible, det: Math.sign(o.matrixWorld.determinant()), cast: o.castShadow, ro: o.renderOrder, ud: Object.keys(o.userData).join(',') }) }); return out },
    // dev aid: draw calls and triangles per top-level group / item (visible only), heaviest first
    budget(){ const out = []; const walk = (o, vis) => { vis = vis && o.visible; let c = 0, t = 0; if (o.isMesh && vis){ c = 1; const g = o.geometry; t = (g.index ? g.index.count : g.attributes.position.count) / 3 }
        for (const k of o.children){ const r = walk(k, vis); c += r.c; t += r.t } return { c, t } };
      for (const [name, grp] of [['struct', gStruct], ['ceil', gCeil]]){ const r = walk(grp, true); out.push({ id: name, meshes: r.c, tris: Math.round(r.t) }) }
      st.groups.forEach((g, id) => { const r = walk(g, gItems.visible); if (r.c) out.push({ id, meshes: r.c, tris: Math.round(r.t) }) });
      return out.sort((a, b) => b.tris - a.tris) },
    __mark(){ st.dirty = true },
    // a follower renders and can be dragged, but ignores the keyboard and does not report camera changes
    setFollower(on){ st.follower = !!on; if (on) st.keys.clear() },
    get follower(){ return !!st.follower },
    dispose(){ st.active = false; try { renderer.dispose(); renderer.forceContextLoss() } catch {} dom.remove() },
    get grab(){ return !!st.grab },
    // per-fixture on/off by placement id ({pid: true|false}); fixtures not listed follow day / night
    setLights(map){ const sig = JSON.stringify(Object.entries(map || {}).sort()); if (sig === st.lightSig) return; st.lightSig = sig;
      st.lightOv = new Map(Object.entries(map || {}).map(([k, v]) => [k, !!v])); updateLights(); st.dirty = true },
    setSky(mode){ const m = mode === 'night' ? 'night' : 'day'; if (m === st.sky && st.skySet) return; st.sky = m; st.skySet = true; applySky() },
    get view(){ return st.view },
    rooms(){ return st.rooms.map(r => ({ id: r.id, name: r.name, outdoor: !!r.outdoor })) },
    jumpTo(id){ const r = st.rooms.find(r => r.id === id); if (!r) return;
      if (st.view === 'walk'){ const v = roomView(r); setWalk(v.x, v.z, v.yaw) }
      else { const xs = r.poly.map(p => p[0]), ys = r.poly.map(p => p[1]), s = Math.max(2.5, M(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))));
        const t = new THREE.Vector3(M(r.cx), 0, M(r.cy)); flyO({ target: t, pos: new THREE.Vector3(t.x + s * 0.5, s * 1.25, t.z + s * 0.95) }, true) } },
    moveTo(xcm, ycm, opts = {}){ const x = M(xcm), z = M(ycm); if (st.view === 'walk'){ const f = freeNear(x, z); if (f){ st.glide = null; if (opts.glide) glideTo(f[0], f[1]); else setWalk(f[0], f[1], st.yaw) } }
      else { const off = camO.position.clone().sub(orbit.target); flyO({ target: new THREE.Vector3(x, 0, z), pos: new THREE.Vector3(x, 0, z).add(off) }, true) } },
    reset(){ if (st.view === 'walk'){ const r = st.rooms.find(r => r.id === 'main') || st.rooms[0]; const v = roomView(r); setWalk(v.x, v.z, v.yaw) } else homeOverview(true) },
    walkTo(xcm, ycm, yaw, pitch){ setWalk(M(xcm), M(ycm), yaw ?? st.yaw); if (pitch != null){ st.pitch = pitch; applyLook() } },
    get fps(){ return st.fps },
    // dev aid: pairs of meshes from different items (or an item and the floor) with coplanar overlapping faces, which z-fight
    coplanar(eps = 0.0015){ const L = []; gItems.updateMatrixWorld(true);
      gItems.traverse(o => { if (!o.isMesh || !o.visible) return; let g = o; while (g.parent && g.parent !== gItems) g = g.parent; L.push({ b: new THREE.Box3().setFromObject(o), pid: g.userData.pid ?? o.userData.pid }) });
      const ov = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 0.01, out = [];
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++){ const A = L[i], B = L[j]; if (A.pid === B.pid) continue; const a = A.b, b = B.b;
        const tests = [['top', Math.abs(a.max.y - b.max.y) < eps && ov(a.min.x, a.max.x, b.min.x, b.max.x) && ov(a.min.z, a.max.z, b.min.z, b.max.z)],
          ['x', (Math.abs(a.max.x - b.max.x) < eps || Math.abs(a.min.x - b.min.x) < eps) && ov(a.min.y, a.max.y, b.min.y, b.max.y) && ov(a.min.z, a.max.z, b.min.z, b.max.z)],
          ['z', (Math.abs(a.max.z - b.max.z) < eps || Math.abs(a.min.z - b.min.z) < eps) && ov(a.min.y, a.max.y, b.min.y, b.max.y) && ov(a.min.x, a.max.x, b.min.x, b.max.x)]];
        for (const [k, hit] of tests) if (hit) out.push([A.pid, B.pid, k]) }
      return out },
    // dev aid: what is under a screen point (fraction 0..1 of the canvas)
    probe(fx, fy){ ndc.set(fx * 2 - 1, -(fy * 2 - 1)); ray.setFromCamera(ndc, st.view === 'walk' ? camW : camO);
      return ray.intersectObjects(scene.children, true).filter(h => h.object.isMesh && shownHit(h)).slice(0, 4).map(h => ({ d: +h.distance.toFixed(3), p: h.point.toArray().map(v => +(v * 100).toFixed(1)), wall: h.object.userData.wall?.id, from: h.object.userData.wall?.from, to: h.object.userData.wall?.to, pid: h.object.userData.pid, geo: h.object.geometry.type, mat: (Array.isArray(h.object.material) ? 'multi' : h.object.material?.color?.getHexString?.()) })) },
    stats(){ let meshes = 0, tris = 0; scene.traverse(o => { if (o.isMesh && o.visible){ meshes++; const g = o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count) / 3 } }); return { meshes, tris: Math.round(tris), calls: renderer.info.render.calls, lights: roomLights.children.length } },
    camera: cam,
    snapshot(){ return renderer.domElement.toDataURL('image/png') },
  };
}

// every API call may change what is on screen: mark the view dirty so the next frame draws (render-on-demand)
function createTracked(container, hooks){ const api = create(container, hooks);
  for (const k of Object.keys(api)){ const d = Object.getOwnPropertyDescriptor(api, k); if (typeof d.value === 'function' && !['camera', 'camState', 'stats', 'rooms', 'heading', 'roomHere', 'probe', 'coplanar', 'snapshot', 'itemSpot', 'baseOf', '__mark', 'budget', 'meshesOf'].includes(k)){ const f = d.value; api[k] = function(){ const r = f.apply(this, arguments); api.__mark?.(); return r } } }
  return api }
window.Spaces3DFactory = createTracked; window.dispatchEvent(new Event('spaces3d-ready'));

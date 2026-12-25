import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 小型轎車（本地座標：+x 車頭、+y 上、+z 右側；台灣靠右行駛、駕駛座在左 = -z）
// 車身由側面輪廓擠出成一個圓角殼體；車窗依車頂線貼上深色玻璃。
const HW = 0.88;          // 車身半寬（不含圓角）
const WHEEL_R = 0.33;
const WHEELS_X = [-1.4, 1.38];

// 側面輪廓（x 往前、y 往上）
function bodyShape() {
  const s = new THREE.Shape();
  s.moveTo(-2.2, 0.38);
  s.lineTo(-2.27, 0.62);
  s.quadraticCurveTo(-2.3, 0.86, -2.12, 0.93);          // 後保險桿上緣
  s.lineTo(-1.5, 0.98);                                   // 行李廂
  s.quadraticCurveTo(-1.3, 1.0, -1.16, 1.06);
  s.lineTo(-0.82, 1.36);                                  // 後擋風玻璃
  s.quadraticCurveTo(-0.7, 1.45, -0.5, 1.46);
  s.lineTo(0.3, 1.46);                                    // 車頂
  s.quadraticCurveTo(0.5, 1.45, 0.62, 1.38);
  s.lineTo(1.18, 1.03);                                   // 前擋風玻璃
  s.quadraticCurveTo(1.3, 0.97, 1.5, 0.95);
  s.lineTo(2.0, 0.88);                                    // 引擎蓋
  s.quadraticCurveTo(2.27, 0.84, 2.29, 0.66);             // 車鼻
  s.lineTo(2.24, 0.38);
  s.lineTo(-2.2, 0.38);
  return s;
}
// 側窗輪廓（略小於車頂線）
function windowShape(m = 1) { // m = -1：左右鏡像（給左側車窗用）
  const s = new THREE.Shape();
  s.moveTo(-1.1 * m, 1.05);
  s.lineTo(-0.8 * m, 1.32);
  s.quadraticCurveTo(-0.7 * m, 1.4, -0.52 * m, 1.4);
  s.lineTo(0.3 * m, 1.4);
  s.quadraticCurveTo(0.46 * m, 1.39, 0.56 * m, 1.33);
  s.lineTo(1.04 * m, 1.04);
  s.lineTo(-1.1 * m, 1.05);
  return s;
}

const shared = {
  trim: new THREE.MeshLambertMaterial({ color: 0x15171a }),
  tire: new THREE.MeshLambertMaterial({ color: 0x1a1b1d }),
  rim: new THREE.MeshPhongMaterial({ color: 0xc8ccd2, shininess: 80, specular: 0x666666 }),
  glass: new THREE.MeshPhongMaterial({ color: 0x18222d, shininess: 120, specular: 0x8899aa, transparent: true, opacity: 0.88 }),
  head: new THREE.MeshBasicMaterial({ color: 0xfff4da, toneMapped: false }),
  drl: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  tail: new THREE.MeshBasicMaterial({ color: 0xd8200f, toneMapped: false }),
  plate: new THREE.MeshLambertMaterial({ color: 0xeeeeea }),
  chrome: new THREE.MeshPhongMaterial({ color: 0xb0b4ba, shininess: 90 }),
  person: new THREE.MeshBasicMaterial({ color: 0x101116 }),
  inPanel: new THREE.MeshBasicMaterial({ color: 0x3f3b36 }),
  inPillar: new THREE.MeshBasicMaterial({ color: 0x2f2c28 }),
  inLiner: new THREE.MeshBasicMaterial({ color: 0x5c5850 }),
  inSill: new THREE.MeshBasicMaterial({ color: 0x24221f }),
  inSeat: new THREE.MeshBasicMaterial({ color: 0x26272b }),
};
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
function add(L, k, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { if (rx || ry || rz) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz))); geo.translate(x, y, z); (L[k] ||= []).push(geo); }
function beam(L, k, a, b, w, z) { const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy); const g = B(len, w, 0.05); g.rotateZ(Math.atan2(dy, dx)); add(L, k, g, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z); }

let glowTex;
function glow(color, size) {
  if (!glowTex) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c); }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.scale.set(size, size, 1); return s;
}

// Analytic horizon reflection in world space, including the clear coat.
function reflectHorizon(material, strength){
  material.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
      float edge=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
      vec3 env=mix(vec3(.035,.033,.03),vec3(1.,.53,.23),smoothstep(-.08,.035,ray.y));
      env=mix(env,vec3(.18,.31,.43),smoothstep(.04,.63,ray.y));
      outgoingLight+=env*(.18+edge)*${strength.toFixed(2)};
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey=()=>String(strength);
}

export function makeCar({ interior = false, paint = 0x1f7f9c } = {}) {
  const g = new THREE.Group();
  const merge = (geos) => mergeGeometries(geos.map((x) => { const y = x.index ? x.toNonIndexed() : x; for (const k of Object.keys(y.attributes)) if (!['position', 'normal', 'uv'].includes(k)) y.deleteAttribute(k); return y; }));
  const M = { ...shared,
    paint: new THREE.MeshPhongMaterial({ color: paint, shininess: 70, specular: 0x5a5a5a }),
    paintDark: new THREE.MeshPhongMaterial({ color: new THREE.Color(paint).multiplyScalar(0.55), shininess: 30 }) };
  const L = {};
  // 車身殼體（擠出＋圓角）
  const body = new THREE.ExtrudeGeometry(bodyShape(), { depth: HW * 2, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.07, bevelSegments: 4, curveSegments: 10 });
  body.translate(0, 0, -HW);
  reflectHorizon(M.paint,.65); reflectHorizon(M.glass,1.25);
  add(L, 'paint', body);
  // 側窗、B 柱、門縫、門把、輪拱
  for (const sz of [-1, 1]) {
    const zf = sz * (HW + 0.075);
    const wg = new THREE.ShapeGeometry(windowShape(sz < 0 ? -1 : 1), 6); if (sz < 0) wg.rotateY(Math.PI); add(L, 'glass', wg, 0, 0, zf);
    add(L, 'trim', B(0.1, 0.4, 0.012), -0.18, 1.22, zf + sz * 0.002);   // B 柱
    for (const x of [-0.18, 1.02]) add(L, 'paintDark', B(0.012, 0.55, 0.01), x, 0.72, zf);    // 門縫
    add(L, 'paintDark', B(2.3, 0.012, 0.01), -0.1, 0.95, zf);            // 腰線
    for (const x of [-0.55, 0.62]) add(L, 'chrome', B(0.18, 0.035, 0.02), x, 0.88, zf + sz * 0.01); // 門把
    add(L, 'paint', B(0.16, 0.1, 0.12), 1.05, 1.03, zf + sz * 0.06);     // 後照鏡
    add(L, 'trim', B(0.14, 0.08, 0.02), 1.06, 1.03, zf + sz * 0.125);
    for (const x of WHEELS_X) { const arch = new THREE.CircleGeometry(WHEEL_R + 0.08, 20, 0, Math.PI); if (sz < 0) arch.rotateY(Math.PI); add(L, 'trim', arch, x, WHEEL_R + 0.02, zf + sz * 0.003); }
    add(L, 'trim', B(4.3, 0.1, 0.02), 0, 0.42, zf);                       // 側裙
  }
  // 前後擋風玻璃（貼在斜面上）
  const glassOn = (a, b, inset) => { const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy); const p = new THREE.PlaneGeometry(len - 0.08, HW * 2 - 0.12); p.rotateX(-Math.PI / 2); p.rotateZ(Math.atan2(dy, dx)); const nx = -dy / len, ny = dx / len; add(L, 'glass', p, (a[0] + b[0]) / 2 + nx * inset, (a[1] + b[1]) / 2 + ny * inset, 0); };
  glassOn([0.62, 1.38], [1.18, 1.03], 0.075);
  glassOn([-1.16, 1.06], [-0.82, 1.36], 0.075);
  // 燈具、水箱罩、車牌
  for (const z of [-0.6, 0.6]) {
    add(L, 'head', B(0.06, 0.1, 0.36), 2.27, 0.72, z, 0, z > 0 ? -0.25 : 0.25, 0);
    add(L, 'drl', B(0.05, 0.025, 0.36), 2.27, 0.66, z, 0, z > 0 ? -0.25 : 0.25, 0);
    add(L, 'tail', B(0.05, 0.1, 0.42), -2.3, 0.84, z);
  }
  add(L, 'tail', B(0.04, 0.03, 0.9), -2.3, 0.86, 0);
  add(L, 'trim', B(0.05, 0.12, 0.8), 2.3, 0.56, 0);
  add(L, 'plate', B(0.02, 0.12, 0.38), 2.32, 0.5, 0); add(L, 'plate', B(0.02, 0.13, 0.4), -2.31, 0.66, 0);
  add(L, 'trim', B(0.08, 0.14, 1.7), -2.27, 0.45, 0); add(L, 'trim', B(0.08, 0.12, 1.7), 2.26, 0.43, 0);
  // 車內人影（隔著有色玻璃隱約可見）
  for (const z of [-0.38, 0.38]) { add(L, 'person', new THREE.SphereGeometry(0.12, 10, 8), 0.1, 1.2, z); add(L, 'person', B(0.26, 0.36, 0.36), 0.02, 0.92, z); }
  for (const [k, geos] of Object.entries(L)) { const m = new THREE.Mesh(merge(geos), M[k]); m.name = k; m.castShadow = !(M[k] instanceof THREE.MeshBasicMaterial) && k !== 'glass'; m.receiveShadow = k === 'paint'; g.add(m); }

  // 車輪（可轉動）：輪胎、五輻輪圈、輪轂
  const wheels = [];
  for (const x of WHEELS_X) for (const z of [-HW - 0.02, HW + 0.02]) {
    const w = new THREE.Group(); w.position.set(x, WHEEL_R, z);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.22, 24), M.tire); tire.rotation.x = Math.PI / 2; w.add(tire);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.23, 20), M.rim); rim.rotation.x = Math.PI / 2; w.add(rim);
    const s = Math.sign(z);
    for (let k = 0; k < 5; k++) { const sp = new THREE.Mesh(B(0.2, 0.045, 0.02), M.trim); const a = (k / 5) * Math.PI * 2; sp.position.set(Math.cos(a) * 0.1, Math.sin(a) * 0.1, s * 0.12); sp.rotation.z = a; w.add(sp); }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.25, 10), M.chrome); hub.rotation.x = Math.PI / 2; w.add(hub);
    tire.castShadow = true; g.add(w); wheels.push(w);
  }
  // 光暈與方向燈
  const glows = [];
  for (const z of [-0.6, 0.6]) { const s = glow(0xfff0c8, 1.0); s.position.set(2.42, 0.72, z); g.add(s); glows.push(s); const t = glow(0xff3018, 0.55); t.position.set(-2.4, 0.84, z); g.add(t); }
  const blink = [];
  for (const x of [2.3, -2.32]) { const s = glow(0xffa21a, 0.8); s.position.set(x, 0.76, -0.82); s.visible = false; g.add(s); blink.push(s); }

  // 車內（車窗視角）：依新車窗線調整
  const inner = new THREE.Group();
  if (interior) {
    const I = {};
    for (const sz of [-1, 1]) {
      const zi = sz * (HW - 0.04);
      const pg = new THREE.PlaneGeometry(3.6, 0.62); if (sz > 0) pg.rotateY(Math.PI); add(I, 'inPanel', pg, -0.1, 0.72, zi);
      add(I, 'inSill', B(2.3, 0.05, 0.1), -0.05, 1.03, zi - sz * 0.04);
      beam(I, 'inPillar', [1.04, 1.04], [0.56, 1.36], 0.12, zi - sz * 0.02);   // A 柱
      add(I, 'inPillar', B(0.14, 0.38, 0.05), -0.18, 1.22, zi - sz * 0.02);      // B 柱
      beam(I, 'inPillar', [-1.1, 1.05], [-0.8, 1.34], 0.22, zi - sz * 0.02);    // C 柱
    }
    { const lg = new THREE.PlaneGeometry(1.7, 1.8); lg.rotateX(Math.PI / 2); add(I, 'inLiner', lg, -0.15, 1.4, 0); }
    add(I, 'inSeat', B(0.16, 0.6, 0.55), -0.15, 1.0, -0.38); add(I, 'inSeat', B(0.16, 0.6, 0.55), -0.15, 1.0, 0.38);
    add(I, 'inPanel', B(0.45, 0.12, 1.7), 0.98, 0.9, 0);           // 儀表板
    add(I, 'inSill', B(0.16, 0.04, 1.68), 1.16, 0.97, 0);           // 儀表板上緣
    add(I, 'inSill', B(0.1, 0.06, 0.32), 0.8, 0.98, -0.36);         // 儀表罩
    { const wh = new THREE.TorusGeometry(0.15, 0.02, 8, 28); wh.rotateY(Math.PI / 2); wh.rotateZ(0.5); add(I, 'inSill', wh, 0.62, 0.9, -0.36); } // 方向盤
    for (const [k, geos] of Object.entries(I)) inner.add(new THREE.Mesh(merge(geos), M[k]));
  }
  inner.visible = false; g.add(inner);
  g.userData = { glows, blink, inner, wheels };
  return g;
}
export const WHEEL_RADIUS = WHEEL_R;

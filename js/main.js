import * as THREE from 'three';
import { makeSky, makeSea, makeLights, FOG_NEAR, FOG_FAR } from './world.js';
import { Road, makeTerrain, makeRoad, makeBridge, makeWharf, makeMountains, makeTown, makeSigns } from './scene.js';
import { makeCar } from './car.js';
import { G, SUN_DIR, PYLON } from './config.js';
import { clamp, lerp, smoothstep, easeInOut, mulberry32 } from './util.js';

const Q = new URLSearchParams(location.search);
const FIXED_T = Q.has('t') ? parseFloat(Q.get('t')) : null;
let FORCE = Q.get('cam');

// ---------------- 畫布：固定 1080×1920（直式 Reels） ----------------
let capture = FIXED_T !== null || Q.has('record') || (innerWidth===1080 && innerHeight===1920);
let W = capture?1080:innerWidth, H=capture?1920:innerHeight;
document.body.classList.toggle('live',!capture);
const renderer = new THREE.WebGLRenderer({ antialias: capture || devicePixelRatio<=1, preserveDrawingBuffer: capture });
renderer.setPixelRatio(capture?1:Math.min(1.5,devicePixelRatio,Math.sqrt(1800000/(W*H)))); renderer.setSize(W, H, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
document.getElementById('app').appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xe2a385, FOG_NEAR, FOG_FAR);
const camera = new THREE.PerspectiveCamera(60, W / H, 0.3, 9000);

const sky = makeSky(); scene.add(sky);
const sea = makeSea(); scene.add(sea);
scene.add(makeTerrain());
const road = new Road();
const roadG = makeRoad(road); scene.add(roadG);
scene.add(makeBridge());
scene.add(makeWharf());
scene.add(makeMountains());
const town = makeTown(); scene.add(town);
await document.fonts.load('900 80px "Noto Sans TC"'); await document.fonts.load('700 40px "Noto Sans TC"');
scene.add(makeSigns(road));
const { sun } = makeLights(scene);
const car = makeCar({ interior: true }); scene.add(car);
const others = [makeCar({ paint: 0xe9e6df }), makeCar({ paint: 0x9a2a2a })]; others.forEach((c) => scene.add(c));

// ---------------- 行車：速度曲線（彎道前減速）→ 依時間查位置 ----------------
const S0 = road.sAtX(85);
const DT = 1 / 120, sTab = [S0];
const vAt = (t) => 13 - 3.6 * smoothstep(12.8, 14.6, t) * (1 - smoothstep(16.6, 18.6, t)) + 1.2 * smoothstep(19, 22, t);
for (let t = DT; t <= 24.5; t += DT) sTab.push(sTab[sTab.length - 1] + vAt(t) * DT);
const sAt = (t) => { const x = clamp(t, 0, 24.4) / DT, i = Math.floor(x); return sTab[i] + (sTab[i + 1] - sTab[i]) * (x - i); };
const LANE = 1.8;
const _m = new THREE.Matrix4();
function placeCar(c, s, side, back) {
  const dir = back ? -1 : 1;
  const p1 = road.at(s + 1.35 * dir), p0 = road.at(s - 1.35 * dir);
  const d = road.dir(s), r = new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(side);
  p1.add(r); p0.add(r);
  const X = p1.clone().sub(p0).normalize(), Z = new THREE.Vector3().crossVectors(X, new THREE.Vector3(0, 1, 0)).normalize(), Y = new THREE.Vector3().crossVectors(Z, X);
  _m.makeBasis(X, Y, Z).setPosition(p1.add(p0).multiplyScalar(0.5));
  c.matrixAutoUpdate = false; c.matrix.copy(_m); c.matrixWorldNeedsUpdate = true;
  return { pos: new THREE.Vector3().setFromMatrixPosition(_m), fwd: X };
}

// ---------------- 鏡頭腳本（24 秒） ----------------
const SHOTS = [
  { t0: 0, t1: 4, cam: 'drone', k: '淡水一日', h: '開車遊淡水', sub: '開車，一路往淡水河口', stop: 0 },
  { t0: 4, t1: 9, cam: 'pov', k: '①', h: '漁人碼頭', sub: '左手邊就是漁人碼頭', stop: 1 },
  { t0: 9, t1: 15, cam: 'top', k: '②', h: '觀音山河景', sub: '車窗外，淡水河與觀音山', stop: 2 },
  { t0: 15, t1: 20, cam: 'chase', k: '③', h: '淡江大橋', sub: '轉個彎，前方就是淡江大橋', stop: 3 },
  { t0: 20, t1: 24, cam: 'end', k: '', h: '', sub: '一天，剛剛好。', stop: -1 },
];
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
// 依「角度」在兩個目標之間取景：w = 0 對準 a、w = 1 對準 b
const aim = (pos, a, b, w) => pos.clone().add(a.clone().sub(pos).normalize().lerp(b.clone().sub(pos).normalize(), w).normalize().multiplyScalar(50));
function cameraFor(shot, t, cp) {
  const u = clamp((t - shot.t0) / (shot.t1 - shot.t0), 0, 1), e = easeInOut(u);
  const pos0 = cp.pos;
  switch (shot.cam) {
    case 'drone': { // 後上方空拍：道路由下往上延伸
      const side = v3(cp.fwd.z, 0, -cp.fwd.x);
      if(!capture){
        const wide=W>H;
        const pos=pos0.clone().addScaledVector(cp.fwd,-14-7*e)
          .addScaledVector(side,wide?-2.15+1.35*e:-.65).add(v3(0,5.4+5*e,0));
        const look=pos0.clone().addScaledVector(cp.fwd,18).addScaledVector(side,wide?5:1.4);
        return {pos,look,fov:wide?61:57,near:.4};
      }
      const pos = pos0.clone().addScaledVector(cp.fwd, -24 - 4 * e).addScaledVector(side, 1.5).add(v3(0, 11 + 5 * e, 0));
      const look = pos0.clone().addScaledVector(cp.fwd, 26).addScaledVector(side, 2);
      return { pos, look, fov: 62, near: 1 };
    }
    case 'pov': { // 駕駛視角：從擋風玻璃往前看
      const sway = Math.sin(t * 4.1) * 0.003;
      const pos = v3(0.05, 1.3 + sway, -0.36).applyMatrix4(car.matrix);
      const look = v3(6, 1.2 + sway, -0.7).applyMatrix4(car.matrix);
      return { pos, look, fov: 66, near: 0.03 };
    }
    case 'top': { // 正上方俯拍跟車：車往畫面上方開
      const side = v3(cp.fwd.z, 0, -cp.fwd.x);
      const pos = pos0.clone().addScaledVector(cp.fwd, -16).addScaledVector(side, 7).add(v3(0, 52 + 6 * e, 0));
      const look = pos0.clone().addScaledVector(cp.fwd, 16).addScaledVector(side, 7);
      return { pos, look, fov: 56, near: 1 };
    }
    case 'aerial': {
      const pos = pos0.clone().add(v3(80 - 20 * e, 62 + 22 * e, -85 + 10 * e));
      const look = aim(pos, pos0, PYLON.clone().setY(60), 0.35);
      return { pos, look, fov: 58, near: 1 };
    }
    case 'roadside': {
      const pos = v3(-8, G + 1.5, -10.5);
      const look = aim(pos, pos0.clone().setY(G + 1.2), v3(-22, G + 8, 80), 0.15);
      return { pos, look, fov: 62, near: 0.3 };
    }
    case 'window': {
      const sway = Math.sin(t * 5.3) * 0.004;
      const pos = v3(-0.5, 1.15 + sway, -0.28).applyMatrix4(car.matrix);
      const look = v3(-0.46, 1.19 + sway, -1.0).applyMatrix4(car.matrix);
      return { pos, look, fov: 64, near: 0.03 };
    }
    case 'chase': {
      const pos = pos0.clone().addScaledVector(cp.fwd, -15).add(v3(0, 2.2, 0));
      const look = aim(pos, pos0.clone().addScaledVector(cp.fwd, 30).add(v3(0, 1.5, 0)), PYLON.clone().setY(80), 0.12 + 0.06 * e);
      return { pos, look, fov: 60, near: 0.3 };
    }
    case 'car': { // 檢查用：車子近景（斜前方、斜後方）
      const side = v3(cp.fwd.z, 0, -cp.fwd.x); // 行進方向左側
      const k = Q.get('ang') === 'rear' ? -1 : 1;
      const pos = pos0.clone().addScaledVector(cp.fwd, 5.2 * k).addScaledVector(side, 3.6).add(v3(0, 1.3, 0));
      return { pos, look: pos0.clone().add(v3(0, 0.7, 0)), fov: 42, near: 0.1 };
    }
    case 'end': {
      const pos = pos0.clone().add(v3(70 - 15 * e, 26 + 18 * e, -45 - 10 * e));
      const look = aim(pos, pos0, PYLON.clone().setY(100), 0.25);
      return { pos, look, fov: 60, near: 1 };
    }
  }
}

// ---------------- 文字層 ----------------
const $ = (id) => document.getElementById(id);
const STOPS = ['漁人碼頭', '觀音山', '淡江大橋'];
const stopEls = [...document.querySelectorAll('#route .stop')];
const ease3 = (x) => { x = clamp(x, 0, 1); return 1 - Math.pow(1 - x, 3); };

// ---------------- render(t)：畫面只由 t 決定 ----------------
let lastShot = null;
function render(t) {
  t = clamp(t, 0, 23.999);
  const shot = FORCE ? { ...(SHOTS.find((s) => s.cam === FORCE) || { cam: FORCE }), t0: 0, t1: 24 } : SHOTS.find((s) => t >= s.t0 && t < s.t1);
  const sc = SHOTS.find((s) => t >= s.t0 && t < s.t1);
  const cp = placeCar(car, sAt(t), LANE, false);
  placeCar(others[0], S0 + 260 - 14 * t, -LANE, true);
  placeCar(others[1], S0 + 420 - 14 * t, -LANE, true);
  car.userData.wheels.forEach((w) => (w.rotation.z = -sAt(t) / 0.33));
  others.forEach((c) => c.userData.wheels.forEach((w) => (w.rotation.z = -(14 * t) / 0.33)));
  // 左轉方向燈（14–16.6 秒）
  const blinkOn = t > 14 && t < 16.6 && Math.floor((t - 14) / 0.38) % 2 === 0;
  car.userData.blink.forEach((b) => (b.visible = blinkOn));
  car.userData.inner.visible = shot.cam === 'window' || shot.cam === 'pov';
  car.children.forEach((c) => { if (c.name === 'person') c.visible = shot.cam !== 'pov'; });
  car.userData.glows.forEach((gl) => (gl.visible = shot.cam !== 'pov'));
  sea.material.uniforms.uTime.value = t + 30;
  const nightK = smoothstep(17, 22, t);
  renderer.toneMappingExposure = 1 - nightK*.68;
  sun.intensity = 3.4 - nightK*3;
  scene.fog.far = 1750 - nightK*650;
  sky.material.uniforms.dusk.value=nightK;
  roadG.userData.wet.value=nightK;
  roadG.userData.markers.material.color.setRGB(.34+nightK,.31+.47*nightK,.28+.18*nightK);
  sea.material.uniforms.dusk.value=nightK;
  roadG.userData.carS.value=sAt(t);
  roadG.userData.lampHead.material.color.setRGB(.24+nightK*2,.18+nightK,.12+nightK*.45);
  for(const vehicle of [car,...others]){
    for(const halo of vehicle.userData.glows) halo.material.opacity=.18+.82*nightK;
  }
  if(!capture){

    $('time').value=t;
    $('chapter').textContent=sc.stop===0?"河岸出發":sc.h||'淡水河口';
  }
  town.userData.windows.material.opacity = nightK;
  sky.material.uniforms.uTime.value=t;
  const cam = cameraFor(shot, t, cp);
  camera.position.copy(cam.pos); camera.lookAt(cam.look);
  camera.fov = cam.fov * (!capture && W>H && shot.cam!=="pov" ? .78:1); camera.near = cam.near; camera.aspect = W / H;
  if(capture) camera.setViewOffset(1080, 2070, 0, 150, 1080, 1920); // 主體略偏上，避開下方 400 px 介面
  camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  const focus = shot.cam === 'end' || shot.cam === 'aerial' ? cp.pos.clone() : cp.pos;
  sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(SUN_DIR, 400);
  renderer.render(scene, camera);
  // 文字與轉場
  const u = t - sc.t0;
  const fadeIn = sc.t0 > 0 ? clamp(u / 0.4, 0, 1) : 1, fadeOut = sc.t1 < 24 ? clamp((sc.t1 - t) / 0.4, 0, 1) : 1;
  $('fade').style.opacity = FORCE || (!capture && paused) ? 0 : 1 - Math.min(fadeIn, fadeOut);
  $('dim').style.opacity = 0.45 * smoothstep(20.3, 21.5, t);
  const b = sc.cam === 'end' ? ease3((u - 0.6) / 0.6) : 0;
  $('brand').style.opacity = b; $('brand').style.transform = `translateY(${(1 - b) * 30}px)`;
  lastShot = sc;
}

// 物體在畫面上的範圍（自我驗收：檢查安全區）
function carBox() {
  const pts = [];
  for (const x of [-2.25, 2.25]) for (const y of [0, 1.45]) for (const z of [-0.9, 0.9]) pts.push(v3(x, y, z).applyMatrix4(car.matrix));
  let top = 1e9, bot = -1e9, l = 1e9, rr = -1e9, n = 0;
  for (const p of pts) { const q = p.clone().project(camera); if (q.z > 1) continue; n++; const y = (1 - (q.y * 0.5 + 0.5)) * H, x = (q.x * 0.5 + 0.5) * W; top = Math.min(top, y); bot = Math.max(bot, y); l = Math.min(l, x); rr = Math.max(rr, x); }
  const c = new THREE.Vector3().setFromMatrixPosition(car.matrix);
  return n ? { top: Math.round(top), bottom: Math.round(bot), left: Math.round(l), right: Math.round(rr), car: [c.x, c.y, c.z].map((v) => +v.toFixed(1)) } : null;
}
window.seek = (t) => { render(t); return t; };
window.__drive = { render, debug: () => ({ shot: lastShot?.cam, carBox: carBox(), tris: renderer.info.render.triangles, calls: renderer.info.render.calls }) };

// ---------------- 聲音：音樂＋行車音效（離線合成；音樂比音效大聲） ----------------
const mf = (n) => 440 * Math.pow(2, (n - 69) / 12);
const CH = [
  { bass: 41, pad: [53, 57, 60, 64], arp: [65, 67, 69, 72, 74] },
  { bass: 38, pad: [50, 53, 57, 60], arp: [62, 65, 67, 69, 72] },
  { bass: 34, pad: [46, 50, 53, 57], arp: [62, 65, 67, 70, 74] },
  { bass: 36, pad: [48, 53, 55, 57], arp: [60, 62, 65, 67, 69] },
];
const ARP = [0, 2, 1, 3, 2, 4, 3, 1];
window.renderAudio = async (dur = 24, only = '') => {
  const sr = 48000, ctx = new OfflineAudioContext(2, dur * sr, sr);
  const master = ctx.createGain(); master.connect(ctx.destination);
  master.gain.setValueAtTime(0, 0); master.gain.linearRampToValueAtTime(1, 0.6); master.gain.setValueAtTime(1, dur - 1.6); master.gain.linearRampToValueAtTime(0, dur);
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.connect(master);
  const r = mulberry32(5);
  const noise = ctx.createBuffer(1, sr * 2, sr); { const d = noise.getChannelData(0); for (let k = 0; k < d.length; k++) d[k] = r() * 2 - 1; }
  // 音樂
  const mus = ctx.createGain(); mus.gain.value = only === 'sfx' ? 0 : 2.4; mus.connect(comp);
  const rv = ctx.createConvolver(), len = sr * 2.6, ir = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let k = 0; k < len; k++) d[k] = (r() * 2 - 1) * Math.pow(1 - k / len, 3); }
  rv.buffer = ir; const wet = ctx.createGain(); wet.gain.value = 0.4; wet.connect(rv).connect(mus);
  CH.forEach((c, i) => {
    const t0 = i * 6;
    const o = ctx.createOscillator(); o.frequency.value = mf(c.bass) * 2; const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.05, t0 + 0.08); g.gain.exponentialRampToValueAtTime(0.012, t0 + 4.6); g.gain.linearRampToValueAtTime(0, t0 + 5.9);
    o.connect(g).connect(mus); o.start(t0); o.stop(t0 + 6);
    c.pad.forEach((n) => { for (const det of [-6, 6]) { const p = ctx.createOscillator(); p.type = 'triangle'; p.frequency.value = mf(n); p.detune.value = det; const lp = ctx.createBiquadFilter(); lp.frequency.value = 1500; const pg = ctx.createGain();
      pg.gain.setValueAtTime(0, t0); pg.gain.linearRampToValueAtTime(0.016, t0 + 1.6); pg.gain.setValueAtTime(0.016, t0 + 5); pg.gain.linearRampToValueAtTime(0, t0 + 6.6); p.connect(lp).connect(pg); pg.connect(mus); pg.connect(wet); p.start(t0); p.stop(t0 + 6.7); } });
    for (let j = 0; j < 16; j++) { if (j % 4 === 3) continue; const tt = t0 + j * 0.375, n = c.arp[ARP[j % 8]];
      const o1 = ctx.createOscillator(); o1.frequency.value = mf(n); const o2 = ctx.createOscillator(); o2.frequency.value = mf(n) * 2;
      const ng = ctx.createGain(), acc = j % 4 === 0 ? 1 : 0.65; ng.gain.setValueAtTime(0, tt); ng.gain.linearRampToValueAtTime(0.045 * acc, tt + 0.01); ng.gain.exponentialRampToValueAtTime(0.0008, tt + 1.2);
      const g2 = ctx.createGain(); g2.gain.value = 0.25; o1.connect(ng); o2.connect(g2).connect(ng); ng.connect(mus); ng.connect(wet); o1.start(tt); o2.start(tt); o1.stop(tt + 1.3); o2.stop(tt + 1.3); }
  });
  // 行車音效
  const fx = ctx.createGain(); fx.gain.value = only === 'music' ? 0 : 1; fx.connect(comp);
  const eng = ctx.createOscillator(); eng.type = 'sawtooth'; const ebp = ctx.createBiquadFilter(); ebp.type = 'bandpass'; ebp.frequency.value = 420; ebp.Q.value = 0.8;
  const eg = ctx.createGain(); eng.connect(ebp).connect(eg).connect(fx); eng.start(0);
  const tire = ctx.createBufferSource(); tire.buffer = noise; tire.loop = true; const tbp = ctx.createBiquadFilter(); tbp.type = 'bandpass'; tbp.frequency.value = 700; tbp.Q.value = 0.7;
  const tg = ctx.createGain(); tire.connect(tbp).connect(tg).connect(fx); tire.start(0);
  const sea = ctx.createBufferSource(); sea.buffer = noise; sea.loop = true; const slp = ctx.createBiquadFilter(); slp.type = 'lowpass'; slp.frequency.value = 1600; const shp = ctx.createBiquadFilter(); shp.type = 'highpass'; shp.frequency.value = 220;
  const sg = ctx.createGain(); sea.connect(shp).connect(slp).connect(sg).connect(fx); sea.start(0.1);
  for (let t = 0; t < dur; t += 0.05) {
    const v = vAt(t), shot = SHOTS.find((s) => t >= s.t0 && t < s.t1).cam;
    const near = shot === 'pov' ? 1 : shot === 'chase' ? 0.8 : shot === 'top' ? 0.45 : 0.3;
    eng.frequency.setValueAtTime(70 + v * 3.2, t);
    eg.gain.setValueAtTime(0.022 * near, t);
    tg.gain.setValueAtTime(0.03 * near * (v / 13), t);
    const waveEnv = smoothstep(9, 9.8, t) * (1 - smoothstep(14.2, 15, t)); // 海浪只在車窗段
    sg.gain.setValueAtTime(waveEnv * (0.05 + 0.04 * Math.sin(t * 0.9)), t);
  }
  // 方向燈「滴答」
  for (let t = 14; t < 16.6; t += 0.38) { const k = Math.round((t - 14) / 0.38); const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = k % 2 ? 1250 : 1650; const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.02, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0003, t + 0.04); o.connect(g).connect(fx); o.start(t); o.stop(t + 0.05); }
  const buf = await ctx.startRendering();
  const L = buf.getChannelData(0), R = buf.getChannelData(1), n = L.length, ab = new ArrayBuffer(44 + n * 4), dv = new DataView(ab);
  const w = (o, s) => [...s].forEach((ch, k) => dv.setUint8(o + k, ch.charCodeAt(0)));
  w(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); w(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true); dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n * 4, true);
  for (let k = 0; k < n; k++) { dv.setInt16(44 + k * 4, clamp(L[k], -1, 1) * 32767, true); dv.setInt16(46 + k * 4, clamp(R[k], -1, 1) * 32767, true); }
  const bytes = new Uint8Array(ab); let bin = ''; for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(k, k + 0x8000));
  return btoa(bin);
};

const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let paused=reduced.matches || FIXED_T!==null, time=FIXED_T??0, last=null, frame;
function loop(ts){
  if(last!==null) time=(time+(ts-last)/1000)%24;
  last=ts;
  render(time);
  frame=requestAnimationFrame(loop);
}
function sync(){
  cancelAnimationFrame(frame);
  last=null;
  $('pause').textContent=paused?'播放':'暫停';
  if(!paused && !document.hidden) frame=requestAnimationFrame(loop);
}
function resize(){
  if(capture) return;
  W=innerWidth; H=innerHeight;
  renderer.setPixelRatio(Math.min(1.5,devicePixelRatio,Math.sqrt(1800000/(W*H))));
  renderer.setSize(W,H,false);
  render(time);
}
window.seek=t=>{
  paused=true;
  sync();
  time=t;
  render(t);
  return t;
};
$('time').oninput=()=>window.seek(Number($('time').value));
$('pause').onclick=()=>{paused=!paused;sync()};
const shots=['drone','chase','pov','window','top','aerial',null];
$('stage').onclick=$('switch').onclick=()=>{
  if(capture) return;
  FORCE=shots[(shots.indexOf(FORCE||lastShot.cam)+1)%shots.length];
  render(time);
};
reduced.addEventListener('change',()=>{paused=reduced.matches;sync()});
addEventListener('resize',resize);
document.addEventListener('visibilitychange',sync);
render(time);
sync();
document.fonts.ready.then(()=>{window.__ready=true});

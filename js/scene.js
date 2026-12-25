import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { G, DECK, COAST_Z, SOUTH_BANK_Z, ROAD_PTS, BRIDGE_A, BRIDGE_DIR, PYLON, deckY } from './config.js';
import { mulberry32, SEED, fbm, lerp, smoothstep, clamp } from './util.js';

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), PV = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);

// ---------------- 道路曲線（依弧長查表） ----------------
export class Road {
  constructor() {
    this.curve = new THREE.CatmullRomCurve3(ROAD_PTS, false, 'centripetal');
    this.curve.arcLengthDivisions = 4000;
    this.L = this.curve.getLength();
    const N = Math.round(this.L / 0.5); this.N = N; this.ds = this.L / N;
    this.pts = this.curve.getSpacedPoints(N);
  }
  at(s, out = new THREE.Vector3()) { const x = clamp(s, 0, this.L) / this.ds, i = Math.min(Math.floor(x), this.N - 1), f = x - i; return out.copy(this.pts[i]).lerp(this.pts[i + 1], f); }
  dir(s) { return this.at(s + 1).sub(this.at(s - 1)).normalize(); }
  sAtX(x) { let best = 0, bd = 1e9; this.pts.forEach((p, i) => { if (p.z < 40) { const d = Math.abs(p.x - x); if (d < bd) { bd = d; best = i; } } }); return best * this.ds; }
}

// ---------------- 地形 ----------------
// 海岸線：漁人碼頭一帶貼近道路（護欄外就是河），轉彎處退到 45 公尺讓道路接上淡江大橋
const coastZ = (x) => (x > -100 ? 13 : x > -150 ? lerp(13, COAST_Z, (-100 - x) / 50) : x > -230 ? COAST_Z : COAST_Z + (x + 230) * 0.9);
export function heightAt(x, z) {
  const d = coastZ(x) - z; // >0 在北岸陸地
  let y;
  if (d < 0) y = lerp(0.8, -6, clamp(-d / 35, 0, 1));
  else if (d < 7) y = lerp(0.8, G, d / 7);
  else {
    const n = fbm(x / 260 + 3.1, z / 260 + 7.7, 4);
    y = G + smoothstep(40, 170, d) * (4 + 10 * fbm(x / 60, z / 60, 3)) + smoothstep(170, 700, d) * (70 + 190 * n);
  }
  const e = z - SOUTH_BANK_Z; // 南岸（八里）
  if (e > -30) y = Math.max(y, lerp(-6, G, clamp((e + 30) / 40, 0, 1)) + smoothstep(40, 400, e) * 30);
  return y;
}
export function makeTerrain() {
  const xs = [], zs = [];
  for (let x = -2200; x < -560; x += 40) xs.push(x);
  for (let x = -560; x <= 480; x += 8) xs.push(x);
  for (let x = 520; x <= 2200; x += 40) xs.push(x);
  for (let z = 1500; z > 1000; z -= 25) zs.push(z);
  for (let z = 1000; z > 150; z -= 70) zs.push(z);
  for (let z = 150; z > 60; z -= 10) zs.push(z);
  for (let z = 60; z > -4; z -= 2) zs.push(z);
  for (let z = -4; z > -60; z -= 5) zs.push(z);
  for (let z = -60; z > -300; z -= 10) zs.push(z);
  for (let z = -300; z >= -1400; z -= 30) zs.push(z);
  const nx = xs.length, nz = zs.length, pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3);
  const C = { sand: new THREE.Color(0xd1b48a), wall: new THREE.Color(0xa59e94), ground: new THREE.Color(0x8d8576), town: new THREE.Color(0x7d7a68),
    grass: new THREE.Color(0x5d7340), forest: new THREE.Color(0x34492b), under: new THREE.Color(0x5d5f58) };
  const c = new THREE.Color(); let p = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = xs[i], z = zs[j], y = heightAt(x, z), d = coastZ(x) - z, n = fbm(x / 40, z / 40, 3);
    pos[p] = x; pos[p + 1] = y; pos[p + 2] = z;
    if (z > SOUTH_BANK_Z - 20) c.copy(C.grass).lerp(C.forest, smoothstep(0.4, 0.65, n));
    else if (d < 0) c.copy(C.sand).lerp(C.under, smoothstep(-2, -18, d));
    else if (d < 7) c.copy(C.wall);
    else if (d < 60) c.copy(C.ground).multiplyScalar(0.9 + 0.2 * n);
    else c.copy(C.town).lerp(C.grass, smoothstep(G + 6, G + 40, y)).lerp(C.forest, smoothstep(0.45, 0.65, n) * smoothstep(G + 30, G + 90, y));
    col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b; p += 3;
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, cc = a + nx, dd = cc + 1; idx.push(a, b, cc, b, dd, cc); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true })); m.receiveShadow = true;
  return m;
}

// 沿曲線的帶狀網格（路面、標線）
function ribbon(road, s0, s1, off0, off1, dy, step = 1) {
  const pos = [], idx = []; let n = 0;
  for (let s = s0; s <= s1 + 1e-6; s += step) {
    const p = road.at(s), d = road.dir(s), r = new THREE.Vector3(-d.z, 0, d.x); // r = 行進方向右側
    const a = p.clone().addScaledVector(r, off0), b = p.clone().addScaledVector(r, off1);
    pos.push(a.x, a.y + dy, a.z, b.x, b.y + dy, b.z);
    if (n) { const k = (n - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    n++;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  if (g.attributes.normal.getY(0) < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); g.computeVertexNormals(); }
  return g;
}
function inst(geo, mat, list, { cast = false } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((o, i) => { Q.setFromAxisAngle(UP, o.yaw || 0); S.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1); PV.set(o.x, o.y, o.z); M4.compose(PV, Q, S); m.setMatrixAt(i, M4); if (o.color) m.setColorAt(i, o.color); });
  m.castShadow = cast; m.receiveShadow = true; return m;
}

// ---------------- 道路、護欄、路燈 ----------------
export function makeRoad(road) {
  const g = new THREE.Group();
  const sBr = road.sAtX(-171);
  const asphalt = new THREE.Mesh(ribbon(road, 0, road.L, -4.2, 4.2, 0.04), new THREE.MeshPhongMaterial({ color: 0x46454a, specular:0x98847a, shininess:42 })); asphalt.receiveShadow = true; g.add(asphalt);
  // Road coordinates keep lamp pools anchored to the curved road.
  const uv=[];
  for(let i=0;i<asphalt.geometry.attributes.position.count;i++) uv.push(Math.floor(i/2),i%2?4.2:-4.2);
  asphalt.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.userData.wet={value:0};
  g.userData.carS={value:0};
  asphalt.material.onBeforeCompile=shader=>{
    shader.uniforms.night=g.userData.wet;
    shader.uniforms.carS=g.userData.carS;
    shader.uniforms.bridgeStart={value:sBr};
    shader.vertexShader='varying vec2 lane;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      lane=uv;`);
    shader.fragmentShader='varying vec2 lane;uniform float night,carS,bridgeStart;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float fleck=fract(sin(dot(floor(lane*vec2(19.,41.)),vec2(41.3,71.2)))*1753.);
      float rim=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
      float along=mod(lane.x+15.,30.)-15.;
      float lamp=exp(-.026*along*along-.12*pow(abs(lane.y-4.),2.))*step(lane.x,bridgeStart-8.);
      float dx=lane.x-carS;
      float beam=exp(-.035*(dx-7.)*(dx-7.)-.52*pow(abs(lane.y-1.8),2.));
      float tail=exp(-.52*pow(abs(dx+3.),2.)-12.*pow(abs(abs(lane.y-1.8)-.6),2.));
      outgoingLight+=(.62+.38*fleck)*(vec3(.38,.24,.16)*rim+
        night*(lamp*vec3(1.7,.76,.23)+beam*vec3(1.6,1.4,.92)+tail*vec3(2.,.04,.008)));
      float contact=exp(-.54*pow(abs(dx)*.54,4.)-1.1*pow(abs(lane.y-1.8),4.));
      float tread=smoothstep(.21,.6,abs(abs(abs(lane.y)-1.8)-.73));
      outgoingLight*=mix(1.,.14,contact)*mix(.81,1.,tread);
      float wet=sin(lane.x*2.6+sin(lane.y*13.))*.12+.88;
      outgoingLight+=vec3(.64,.27,.09)*wet*rim*exp(-.36*pow(abs(lane.y+2.6),2.))*(1.-night);
      #include <opaque_fragment>`);
  };
  const white = new THREE.MeshLambertMaterial({ color: 0xe6e2d8 }), yellow = new THREE.MeshLambertMaterial({ color: 0xe2b23a });
  for (const o of [-3.9, 3.9]) g.add(new THREE.Mesh(ribbon(road, 0, road.L, o - 0.08, o + 0.08, 0.06), white));
  for (const o of [-0.12, 0.12]) g.add(new THREE.Mesh(ribbon(road, 0, road.L, o - 0.06, o + 0.06, 0.06), yellow)); // 雙黃線
  // 人行道（北側）
  g.add(new THREE.Mesh(ribbon(road, 0, sBr - 5, 4.2, 7.5, 0.18), new THREE.MeshLambertMaterial({ color: 0xb3aea4 })));
  // 河側護欄與北側路燈
  const posts = [], beams = [], lamps = [], heads = [];
  for (let s = 0; s < sBr - 8; s += 3) {
    const p = road.at(s), d = road.dir(s), r = new THREE.Vector3(-d.z, 0, d.x), yaw = Math.atan2(-d.z, d.x);
    const q = p.clone().addScaledVector(r, -5.4); posts.push({ x: q.x, y: q.y + 0.4, z: q.z, yaw });
    beams.push({ x: q.x, y: q.y + 0.82, z: q.z, yaw, sx: 3.05 });
    if (Math.round(s) % 30 === 0) { const l = p.clone().addScaledVector(r, 6.8); lamps.push({ x: l.x, y: l.y + 4, z: l.z, yaw }); const h = p.clone().addScaledVector(r, 5.6); heads.push({ x: h.x, y: h.y + 7.9, z: h.z, yaw }); }
  }
  const grMat = new THREE.MeshLambertMaterial({ color: 0xe6e3da });
  g.add(inst(new THREE.BoxGeometry(0.1, 0.8, 0.1), grMat, posts, { cast: true }));
  g.add(inst(new THREE.BoxGeometry(1, 0.28, 0.05), grMat, beams, { cast: true }));
  g.add(inst(new THREE.CylinderGeometry(0.09, 0.12, 8, 6), new THREE.MeshLambertMaterial({ color: 0x5c5f66 }), lamps, { cast: true }));
  const lampHead = inst(new THREE.BoxGeometry(0.6, 0.18, 2.6), new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }), heads);
  g.add(lampHead); g.userData.lampHead = lampHead;
  // Clustered crowns and low branches share three instanced draw calls.
  const random=mulberry32(SEED+71),trunks=[],leaves=[],branches=[];
  for(let x=-113;x<160;x+=10+random()*5){
    const z=-8.9, height=3.5+random()*1.6;
    trunks.push({x,y:G+height/2,z,sy:height});
    for(let j=0;j<5;j++){
      const angle=j*1.257;
      const cx=x+Math.cos(angle)*1.25,cz=z+Math.sin(angle)*1.25;
      branches.push({x:(x+cx)/2,y:G+height-.4,z:(z+cz)/2,yaw:-angle});
      for(let k=0;k<5;k++){
        const radius=.5+random()*.73;
        leaves.push({x:cx+random()*1.7-.85,y:G+height+random()*1.8,z:cz+random()*1.5-.75,
          sx:radius,sy:radius*.74,sz:radius,yaw:angle+random(),
          color:new THREE.Color().setHSL(.19+random()*.07,.31,.072+random()*.10)});
      }
    }
  }
  g.add(inst(new THREE.CylinderGeometry(.115,.24,1,8),new THREE.MeshLambertMaterial({color:0x604536}),trunks,{cast:true}));
  g.add(inst(new THREE.CylinderGeometry(.06,.12,1.7,6).rotateZ(-.78),new THREE.MeshLambertMaterial({color:0x735546}),branches,{cast:true}));
  const crown=new THREE.IcosahedronGeometry(1,1);
  const points=crown.attributes.position;
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i),z=points.getZ(i);
    const r=1+.19*Math.sin(16*x+9*y+22*z);
    points.setXYZ(i,x*r,y*r,z*r);
  }
  crown.computeVertexNormals();
  g.add(inst(crown,new THREE.MeshLambertMaterial({color:0xffffff}),leaves,{cast:true}));
  const studs=[];
  for(let s=sBr;s<road.L;s+=7){
    const p=road.at(s),d=road.dir(s);
    for(const side of [-1,1]) studs.push({x:p.x-d.z*side*4.1,y:p.y+.1,z:p.z+d.x*side*4.1});
  }
  const markers=inst(new THREE.BoxGeometry(.18,.07,.18),new THREE.MeshBasicMaterial({color:0xffdf9a,toneMapped:false}),studs);
  g.userData.markers=markers;
  g.add(markers);
  return g;
}

// ---------------- 淡江大橋（單塔不對稱斜張橋） ----------------
export function makeBridge() {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xece9e2 }), grey = new THREE.MeshLambertMaterial({ color: 0xbdb8af });
  const yaw = Math.atan2(-BRIDGE_DIR.z, BRIDGE_DIR.x);
  // 橋面結構（橋下箱梁）
  // 連續橋面：上表面＋兩側立面＋底面（沿橋軸掃掠）
  const pos = [], idx = [];
  const prof = [[-13, 0], [13, 0], [13, -2.4], [-13, -2.4]];
  let n = 0;
  for (let u = 30; u <= 1045; u += 5) {
    const p = BRIDGE_A.clone().addScaledVector(BRIDGE_DIR, u), r = new THREE.Vector3(-BRIDGE_DIR.z, 0, BRIDGE_DIR.x), y = deckY(p.z) - 0.02;
    for (const [o, h] of prof) pos.push(p.x + r.x * o, y + h, p.z + r.z * o);
    if (n) for (let k = 0; k < 4; k++) { const a0 = (n - 1) * 4 + k, a1 = (n - 1) * 4 + (k + 1) % 4, b0 = a0 + 4, b1 = a1 + 4; idx.push(a0, b0, a1, a1, b0, b1); }
    n++;
  }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); dg.setIndex(idx); dg.computeVertexNormals();
  const deckMesh = new THREE.Mesh(dg, new THREE.MeshLambertMaterial({ color: 0xbdb8af, side: THREE.DoubleSide })); deckMesh.castShadow = true; deckMesh.receiveShadow = true; g.add(deckMesh);
  // 橋墩（引橋與南端）
  const piers = [];
  for (const u of [60, 100, 140, 900, 950, 1000]) { const p = BRIDGE_A.clone().addScaledVector(BRIDGE_DIR, u); const h = deckY(p.z) + 6; piers.push({ x: p.x, y: deckY(p.z) - 2.3 - h / 2, z: p.z, sy: h }); }
  g.add(inst(new THREE.BoxGeometry(5, 1, 14), grey, piers, { cast: true }));
  // 欄杆
  const rails = [];
  for (let u = 40; u < 1040; u += 6) for (const off of [-12.6, 12.6]) { const p = BRIDGE_A.clone().addScaledVector(BRIDGE_DIR, u).add(new THREE.Vector3(-BRIDGE_DIR.z, 0, BRIDGE_DIR.x).multiplyScalar(off)); rails.push({ x: p.x, y: deckY(p.z) + 0.6, z: p.z, yaw }); }
  g.add(inst(new THREE.BoxGeometry(6.1, 0.12, 0.12), white, rails));
  // 主塔：由下往上漸細、微彎（約 200 公尺）
  const tower = [];
  for (let i = 0; i < 40; i++) {
    const h0 = -6 + i * 5.2, w = lerp(9, 3, i / 39), bend = Math.sin((i / 39) * Math.PI * 0.6) * 6;
    const b = new THREE.BoxGeometry(w, 5.4, w * 1.3); b.translate(PYLON.x - BRIDGE_DIR.x * bend, h0 + 2.6, PYLON.z - BRIDGE_DIR.z * bend); tower.push(b);
  }
  const tw = new THREE.Mesh(mergeGeometries(tower), white); tw.castShadow = true; g.add(tw);
  // 鋼索：主跨較長、後跨較短（不對稱），由塔頂放射
  const v = [];
  const top = (k) => new THREE.Vector3(PYLON.x - BRIDGE_DIR.x * 5, 120 + k * 4.2, PYLON.z - BRIDGE_DIR.z * 5);
  for (let k = 0; k < 16; k++) { const p = PYLON.clone().addScaledVector(BRIDGE_DIR, 30 + k * 25); p.y = deckY(p.z) + 0.5; const t = top(k); v.push(t.x, t.y, t.z, p.x, p.y, p.z); }
  for (let k = 0; k < 9; k++) { const p = PYLON.clone().addScaledVector(BRIDGE_DIR, -22 - k * 15); p.y = deckY(p.z) + 0.5; const t = top(k * 1.6); v.push(t.x, t.y, t.z, p.x, p.y, p.z); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0xf4f1ea })));
  return g;
}

// ---------------- 漁人碼頭與情人橋 ----------------
export function makeWharf() {
  const g = new THREE.Group();
  g.position.z = -31; // 碼頭貼近河岸道路
  const wood = new THREE.MeshLambertMaterial({ color: 0x8a6e52 }), wallM = new THREE.MeshLambertMaterial({ color: 0xe9e4d8 }), roofM = new THREE.MeshLambertMaterial({ color: 0x55606a }), white = new THREE.MeshLambertMaterial({ color: 0xf2efe8 });
  const box = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true; g.add(b); return b; };
  wood.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 board;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      board=position;`);
    shader.fragmentShader='varying vec3 board;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      float stripe=board.x*2.5;
      float edge=smoothstep(0.,.065,fract(stripe));
      float detail=1.-smoothstep(.15,.6,fwidth(stripe));
      float grain=sin(floor(stripe)*71.)*.12+.05*sin(stripe*32.+sin(board.z));
      outgoingLight*=1.+detail*(grain-.4*(1.-edge));
      #include <opaque_fragment>`);
  };
  const bollards=[];
  for(const [start,end] of [[-75,-5],[30,90]]){
    for(let u=start;u<=end;u+=5) bollards.push({x:u,y:2.74,z:46});
    box(end-start,.075,.075,(end+start)/2,3.17,46,white);
    box(end-start,.04,.04,(end+start)/2,2.71,46,white);
  }
  g.add(inst(new THREE.CylinderGeometry(.065,.09,1.08,8),white,bollards,{cast:true}));
  box(70, 2.2, 62, -40, 1.1, 76, wood); box(60, 2.2, 62, 60, 1.1, 76, wood);          // 兩座碼頭平台，中間是港灣
  box(30, 6, 14, -48, 5.2, 90, wallM); box(24, 6, 14, 62, 5.2, 92, wallM);             // 倉庫式建築
  for (const [x, w] of [[-48, 30], [62, 24]]) { const r = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 7.5, w, 3, 1), roofM); r.rotation.z = Math.PI / 2; r.scale.set(1, 1, 1.1); r.position.set(x, 9.3, z0(x)); g.add(r); }
  function z0(x) { return x < 0 ? 90 : 92; }
  // 情人橋：白色單桅斜張人行橋，跨越港灣
  const deck = []; for (let i = 0; i < 12; i++) { const x = -5 + i * 2.6, y = 2.6 + Math.sin((i / 11) * Math.PI) * 2.6; const b = new THREE.BoxGeometry(2.7, 0.35, 4); b.translate(x, y, 82); deck.push(b); }
  const dm = new THREE.Mesh(mergeGeometries(deck), white); dm.castShadow = true; g.add(dm);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 26, 8), white); mast.position.set(4, 14, 82); mast.rotation.z = 0.32; mast.castShadow = true; g.add(mast);
  const v = [], mt = new THREE.Vector3(4 - Math.sin(0.32) * 12, 14 + Math.cos(0.32) * 12, 82);
  for (let i = 0; i < 10; i++) { const x = -3 + i * 3, y = 2.8 + Math.sin(((x + 5) / 28.6) * Math.PI) * 2.6; v.push(mt.x, mt.y, mt.z, x, y, 82); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); g.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0xffffff })));
  // 港內小船
  const hull = new THREE.MeshLambertMaterial({ color: 0xf0ede6 });
  for (const [x, z, r] of [[8, 70, 0.2], [12, 98, -0.4], [22, 64, 0.6]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(7, 1.2, 2.4), hull); b.position.set(x, 0.5, z); b.rotation.y = r; g.add(b); const c = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.2, 1.8), wallM); c.position.set(x, 1.5, z); c.rotation.y = r; g.add(c); }
  return g;
}

// ---------------- 遠山：觀音山（南岸）與大屯山（北方） ----------------
export function makeMountains() {
  const g = new THREE.Group();
  const geo = new THREE.SphereGeometry(1, 64, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  const pa = geo.attributes.position;
  for (let i = 0; i < pa.count; i++) {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i), a = Math.atan2(z, x);
    const ridge = 1 + 0.35 * Math.sin(a * 3 + 0.8) + 0.18 * Math.sin(a * 7 + 2) + 0.1 * fbm(x * 3 + 4, z * 3, 3);
    pa.setXYZ(i, x * 1700, Math.pow(Math.max(y, 0), 1.4) * 470 * ridge, z * 1100);
  }
  geo.computeVertexNormals();
  const gy = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x7d8aa0 }));
  gy.position.set(-120, -20, SOUTH_BANK_Z + 1250); g.add(gy);
  const rnd = mulberry32(SEED + 3);
  for (let i = 0; i < 5; i++) { const h = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5a6a52 })); h.position.set(-1400 + i * 800, 0, -1700 - rnd() * 500); h.scale.set(900 + rnd() * 400, 260 + rnd() * 200, 600); g.add(h); }
  return g;
}

// ---------------- 市區民宅與樹 ----------------
export function makeTown() {
  const g = new THREE.Group(), rnd = mulberry32(SEED);
  const houses = [], roofs = [], trees = [], wins = [], panes = [];
  const walls = [0xe9e2d4, 0xd8cdb8, 0xc9c6bf, 0xb8c2c6, 0xe2d2bb, 0xa9a49a].map((h) => new THREE.Color(h));
  const roofC = [0x4a5560, 0x6b4a3e, 0x3e4a52, 0x7a5a48].map((h) => new THREE.Color(h));
  let guard = 0;
  while (houses.length < 260 && guard++ < 9000) {
    const x = lerp(-560, 480, rnd()), z = -lerp(12, 260, Math.pow(rnd(), 1.2));
    if (z > coastZ(x) - 18 || (x < -100 && z > -30)) continue;
    if (houses.some((o) => Math.abs(o.x - x) < 9 && Math.abs(o.z - z) < 9)) continue;
    const y = heightAt(x, z), floors = 1 + Math.floor(rnd() * 4), w = 7 + rnd() * 5, dep = 7 + rnd() * 4, c = rnd();
    houses.push({ x, y: y - 1 + floors * 1.6, z, sx: w, sy: floors * 3.2 + 2, sz: dep, color: walls[Math.floor(c * walls.length)] });
    roofs.push({ x, y: y - 1 + floors * 3.2 + 2.2, z, sx: w + 0.4, sy: 0.5, sz: dep + 0.4, color: roofC[Math.floor(((c * 7.3) % 1) * roofC.length)] });
    const lit=rnd();
    for(let level=0;level<floors;level++){
      for(let j=-1;j<=1;j++){
        const cy=y+1.9+level*3.2;
        const front={x:x+j*w*.29,y:cy,z:z+dep*.5+.04,sx:w*.17,sy:1.6};
        panes.push(front,{x:x+w*.5+.04,y:cy,z:z+j*dep*.29,sx:dep*.16,sy:1.6,yaw:Math.PI/2});
        if((lit+.37*j+.21*level+1)%1<.43) wins.push({...front,z:front.z+.035});
      }
    }
  }
  for (let i = 0; i < 420; i++) {
    const x = lerp(-900, 900, rnd()), z = -lerp(30, 700, rnd());
    if (z > coastZ(x) - 20) continue;
    const y = heightAt(x, z), h = 6 + rnd() * 8; trees.push({ x, y: y + h * 0.5, z, sx: h * 0.45, sy: h * 0.6, sz: h * 0.45, color: new THREE.Color(rnd() < 0.5 ? 0x3f6a3a : 0x4f7c43) });
  }
  const hm = inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), houses, { cast: true });
  g.add(hm, inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), roofs));
  g.add(inst(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), trees));
  g.add(inst(new THREE.PlaneGeometry(1,1),new THREE.MeshPhongMaterial({color:0x304453,shininess:80}),panes));
  const wm = inst(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xf2b060, toneMapped: false, transparent: true, opacity: 0 }), wins);
  g.add(wm); g.userData.windows = wm;
  return g;
}

// ---------------- 景點指示牌（棕底白字觀光指標、綠色道路指示牌；Canvas 繪製） ----------------
function signTex(lines, bg, w = 1024, h = 360) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.strokeStyle = '#f4f1ea'; x.lineWidth = 14; x.strokeRect(14, 14, w - 28, h - 28);
  x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  for (const [txt, size, weight, y] of lines) {
    let fs = size; x.font = `${weight} ${fs}px "Noto Sans TC"`;
    while (x.measureText(txt).width > w - 90 && fs > 20) { fs -= 4; x.font = `${weight} ${fs}px "Noto Sans TC"`; }
    x.fillText(txt, w / 2, y);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function board(tex, w, h) {
  const g = new THREE.Group();
  const m = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 });
  for (const s of [1, -1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.z = s * 0.03; if (s < 0) p.rotation.y = Math.PI; g.add(p); }
  const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.05), new THREE.MeshLambertMaterial({ color: 0x55575c })); g.add(back);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
const BROWN = '#6e3f22', GREEN = '#0f6b3a';
export function makeSigns(road) {
  const g = new THREE.Group();
  const postM = new THREE.MeshLambertMaterial({ color: 0x8e9196 });
  // 河側棕色觀光指標：面向道路（北），車窗與路邊鏡頭都讀得到
  const brown = [
    { x: 8, y: G, z: 7.4, zh: '漁人碼頭', en: "Fisherman's Wharf" },
    { x: -46, y: G, z: 7.4, zh: '漁人碼頭', en: "Fisherman's Wharf" },
    { x: 2, y: 2.2, z: 70, zh: '情人橋', en: "Lover's Bridge" },
    { x: -93, y: G, z: 7.4, zh: '觀音山', en: 'Guanyin Mountain' },
  ];
  for (const s of brown) {
    const tex = signTex([[s.zh, 150, 900, 140], [s.en, 66, 700, 282]], BROWN);
    const b = board(tex, 3.4, 1.2); b.position.set(s.x, s.y + 2.15, s.z); b.rotation.y = Math.PI * 0.75; g.add(b); // 斜向迎面車流
    for (const dx of [-1.4, 1.4]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 6), postM); p.position.set(s.x + dx, s.y + 1.05, s.z + 0.05); p.castShadow = true; g.add(p); }
  }
  // 綠色門架指示牌：往淡江大橋
  const sG = road.sAtX(-146), p = road.at(sG), d = road.dir(sG), r = new THREE.Vector3(-d.z, 0, d.x);
  const yaw = Math.atan2(-d.z, d.x);
  const tex = signTex([['淡江大橋 ↑', 150, 900, 130], ['Danjiang Bridge ・ 八里 Bali', 62, 700, 280]], GREEN);
  const b = board(tex, 7.4, 2.6);
  b.position.copy(p).addScaledVector(r, 1.6); b.position.y += 7.6; b.rotation.y = yaw + Math.PI / 2; g.add(b);
  for (const o of [-5.8, 5.8]) { const q = p.clone().addScaledVector(r, o); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 8.8, 8), postM); post.position.set(q.x, q.y + 4.4, q.z); post.castShadow = true; g.add(post); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 11.6), postM); beam.position.copy(p); beam.position.y += 8.6; beam.rotation.y = yaw; g.add(beam);
  return g;
}

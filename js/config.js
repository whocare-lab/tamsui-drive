import * as THREE from 'three';

// 座標：+x 東、-x 西（往淡水河口），+z 南（淡水河、八里、觀音山），-z 北（淡水市區、大屯山）
export const G = 2.8;               // 地面／道路高度
export const DECK = 24;             // 淡江大橋橋面高度
export const COAST_Z = 45;          // 北岸（淡水）海岸線
export const SOUTH_BANK_Z = 1060;   // 南岸（八里）

// 太陽：西南西低空，夕陽落在河口外的海上
const AZ = new THREE.Vector3(-0.89, 0, 0.45).normalize();
const EL = THREE.MathUtils.degToRad(7.5);
export const SUN_AZ_DIR = AZ;
export const SUN_DIR = new THREE.Vector3(AZ.x * Math.cos(EL), Math.sin(EL), AZ.z * Math.cos(EL)).normalize();

// 道路中心線（沿北岸往西，轉彎接上淡江大橋）
export const BRIDGE_A = new THREE.Vector3(-171, 0, 40);
export const BRIDGE_DIR = new THREE.Vector3(-0.168, 0, 0.986).normalize();
export const deckY = (z) => {
  if (z <= 40) return G;
  const up = THREE.MathUtils.smoothstep(z, 40, 200), down = THREE.MathUtils.smoothstep(z, 860, 1060);
  return G + (DECK - G) * up * (1 - down);
};
const P = (x, z) => new THREE.Vector3(x, deckY(z), z);
export const ROAD_PTS = [P(460, 0), P(250, 0), P(60, 0), P(-60, 0), P(-110, 1.5), P(-140, 8), P(-160, 22), P(-171, 40),
  P(-177.7, 80), P(-196, 190), P(-219.7, 330), P(-251.6, 520), P(-291, 760), P(-336, 1030), P(-345, 1090)];
export const PYLON = BRIDGE_A.clone().addScaledVector(BRIDGE_DIR, 200); // 主塔（單塔、不對稱）

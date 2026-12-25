import * as THREE from 'three';
import { SUN_DIR, SUN_AZ_DIR } from './config.js';
import { mulberry32, SEED } from './util.js';
const hex = (h) => new THREE.Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);
const v3 = (h) => { const v = hex(h); return `vec3(${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)})`; };
const f = (n) => n.toFixed(5);
export const HAZE_GLSL = `
const vec3 SUN_DIR = vec3(${f(SUN_DIR.x)},${f(SUN_DIR.y)},${f(SUN_DIR.z)});
const vec3 SUN_AZ = vec3(${f(SUN_AZ_DIR.x)},0.0,${f(SUN_AZ_DIR.z)});
vec3 hazeColor(vec3 d){
  vec3 dxz = normalize(vec3(d.x, 0.0, d.z) + vec3(1e-5));
  float s = dot(dxz, SUN_AZ);
  vec3 base = mix(${v3(0xb998b0)}, ${v3(0xeaa98a)}, smoothstep(-1.0, 0.35, s));
  base = mix(base, ${v3(0xffc27c)}, pow(max(s, 0.0), 4.0));
  float up = clamp(d.y * 4.0, 0.0, 1.0);
  return mix(base, base * vec3(0.86, 0.84, 0.95), up);
}`;

// 覆寫 three 的霧 shader chunk：距離指數霧＋依視線方向的地平線色
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG\n varying vec3 vFogDir;\n#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG\n vFogDir = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying vec3 vFogDir; uniform float fogNear; uniform float fogFar;\n ${HAZE_GLSL}\n#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  float fdist = length(vFogDir);
  float fogFactor = 1.0 - exp(-pow(max(fdist - fogNear, 0.0) / fogFar, 1.35));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(vFogDir / max(fdist, 1e-4)), fogFactor);
#endif`;
export const FOG_NEAR = 30, FOG_FAR = 3000;

// ---------------- 天空 ----------------
export function makeSky() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { dusk:{value:0}, uTime: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `uniform float dusk;precision highp float; varying vec3 vDir; uniform float uTime;
      ${HAZE_GLSL}
      float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = hazeColor(d);
        col = mix(col, ${v3(0xe59f95)}, smoothstep(0.02, 0.16, h));
        col = mix(col, ${v3(0x7499ac)}, smoothstep(0.12, 0.42, h));
        col = mix(col, ${v3(0x335470)}, smoothstep(0.40, 1.0, h));
        float cs = dot(d, SUN_DIR);
        vec3 glow = ${v3(0xffc880)};
        col += glow * (pow(max(cs,0.0), 10.0) * 0.30 + pow(max(cs,0.0), 120.0) * 0.45);
        // 低空雲條
        float az = atan(d.x, d.z)+uTime*.002;
        float n = vn(vec2(az * 9.0, h * 70.0)) * 0.6 + vn(vec2(az * 23.0 + 3.0, h * 160.0)) * 0.4;
        float band = smoothstep(0.015, 0.05, h) * (1.0 - smoothstep(0.12, 0.22, h));
        float cl = smoothstep(0.58, 0.82, n) * band;
        vec3 ccol = mix(${v3(0x9a7090)}, ${v3(0xffb27a)}, pow(max(dot(normalize(vec3(d.x,0.0,d.z)), SUN_AZ),0.0), 3.0));
        col = mix(col, ccol, cl * 0.68);
        col*=vec3(.97,.93,.91)-.19*smoothstep(.12,.4,h);
        col+=vec3(.18,.07,.015)*pow(max(cs,0.),30.);
        // 太陽本體
        float disc = smoothstep(0.99962, 0.99975, cs);
        col = mix(min(col,vec3(.99,.79,.54)), ${v3(0xfff1cf)}, disc);
        col = mix(col, hazeColor(d), 1.0 - smoothstep(-0.02, 0.01, h)); // 地平線以下
        gl_FragColor = vec4(mix(min(col,vec3(1.0)),min(col,vec3(1.0))*vec3(.22,.32,.48)+disc*vec3(.45,.22,.03),dusk),1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(8000, 32, 16), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

// ---------------- 海面 shader（波紋＋夕陽金色反光帶，無反射/折射貼圖） ----------------
export function makeSea() {
  const lin = (h) => new THREE.Color(h); // ColorManagement 會轉為線性
  const mat = new THREE.ShaderMaterial({
    fog: false,
    uniforms: { dusk:{value:0},
      uTime: { value: 0 },
      uDeep: { value: lin(0x2b3554) }, uShallow: { value: lin(0x52687e) },
      uSkyLo: { value: lin(0xe9a587) }, uSkyHi: { value: lin(0x8f86c2) },
      uSun: { value: lin(0xffc070) },
    },
    vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `precision highp float;
      varying vec3 vW; uniform float uTime,dusk; uniform vec3 uDeep, uShallow, uSkyLo, uSkyHi, uSun;
      ${HAZE_GLSL}
      vec2 wv(vec2 p, vec2 dir, float k, float a, float w){ float ph = dot(p, dir) * k + uTime * w; return dir * (a * k * cos(ph)); }
      void main(){
        vec3 toCam = cameraPosition - vW; float dist = length(toCam); vec3 V = toCam / dist;
        vec2 p = vW.xz;
        float near = 1.0 / (1.0 + dist * 0.006);
        vec2 g = vec2(0.0);
        g += wv(p, normalize(vec2(-0.30, -1.0)), 0.060, 0.30, 0.9);
        g += wv(p, normalize(vec2(0.45, -1.0)), 0.097, 0.17, 1.2);
        g += wv(p, normalize(vec2(-0.7, -0.8)), 0.151, 0.10, 1.5);
        g += wv(p, normalize(vec2(-0.9, -0.4)), 0.230, 0.07 * (0.5 + 0.5 * near), 1.9);
        g += wv(p, normalize(vec2(0.8, -0.6)), 0.47, 0.055 * (0.3 + 0.7 * near), 2.7);
        g += wv(p, normalize(vec2(-0.2, 1.0)), 0.93, 0.026 * near, 3.9);
        g += wv(p, normalize(vec2(0.95, 0.3)), 1.9, 0.012 * near, 5.3);
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        vec3 R = reflect(-V, N);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        vec3 sky = mix(uSkyLo, uSkyHi, clamp(R.y * 2.2, 0.0, 1.0));
        float rs = max(dot(R, SUN_DIR), 0.0);
        sky += uSun * (pow(rs, 12.0) * 0.9);
        float shore = 0.3;
        vec3 water = mix(uDeep, uShallow, shore * 0.6) * (0.55 + 0.45 * max(N.y, 0.0));
        vec3 col = mix(water, sky, clamp(fres, 0.0, 1.0));
        // 夕陽反光帶：寬帶 + 近處閃爍
        col += uSun * (pow(rs, 44.0) * 1.15 + pow(rs, 190.0) * (1.4 + 0.8*sin(p.y*7.0+uTime)) + pow(rs, 900.0) * 6.0 * near);
        float ripple=sin(p.y*2.+sin(p.x*.61+uTime)+uTime*2.);
        col+=uSun*pow(rs,16.)*smoothstep(.76,1.,ripple)*.64;
        col*=mix(vec3(1.),vec3(.07,.18,.35),dusk);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        float fogF = 1.0 - exp(-pow(max(dist - 30.0, 0.0) / 1750.0, 1.35));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(-V), fogF);
      }`,
  });
  const geo = new THREE.PlaneGeometry(20000, 20000, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = -5;
  return m;
}

export function makeLights(scene) {
  const hemi = new THREE.HemisphereLight(0xa99be0, 0xc48a60, 1.15);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0xffc9a0, 0.3));
  const fill = new THREE.DirectionalLight(0x9a90d0, 0.55); // 天空散射補光（東北方）
  fill.position.set(300, 400, -300); scene.add(fill);
  const sun = new THREE.DirectionalLight(0xffb070, 3.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 900;
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  return { hemi, sun };
}

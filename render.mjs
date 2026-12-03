// node render.mjs check "1.5,6,12,17,22.5"  → 指定時間截圖並拼成 out/overview.jpg（含安全區標示）
// node render.mjs video                     → 720 格＋離線音軌 → out/tamsui-drive-24s.mp4
// 需要：Node 18+、Playwright（npm i -D playwright && npx playwright install chromium）、ffmpeg（含 libx264）
// 連不到 jsDelivr 時，設定 THREE_LOCAL=/path/to/node_modules/three
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(ROOT, 'out');
fs.mkdirSync(OUT, { recursive: true });
const [mode = 'check', times = '1.5,6.5,12,17.5,22.8'] = process.argv.slice(2);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.js': 'text/javascript' };
const srv = http.createServer((q, r) => { const p = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
await new Promise((res) => srv.listen(0, '127.0.0.1', res));
const pw = createRequire(import.meta.url)('playwright');
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
page.on('pageerror', (e) => console.error('pageerror:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
if (process.env.THREE_LOCAL) await page.route(/cdn\.jsdelivr\.net\/npm\/three@0\.160\.0\/(.*)$/, (rt) => { const f = path.join(process.env.THREE_LOCAL, rt.request().url().replace(/^.*three@0\.160\.0\//, '')); rt.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(f) }); });
await page.goto(`http://127.0.0.1:${srv.address().port}/index.html`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 });
const clip = { x: 0, y: 0, width: 1080, height: 1920 };

if (mode === 'check') {
  const files = [];
  for (const t of times.split(',').map(Number)) {
    await page.evaluate((t) => window.seek(t), t);
    const info = await page.evaluate(() => window.__drive.debug());
    console.log('t=' + t, JSON.stringify(info));
    const f = path.join(OUT, `check_${t}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 88, clip }); files.push(f);
  }
  const lab = files.map((_, i) => `[${i}]drawbox=y=0:h=250:w=iw:color=red@0.3:t=fill,drawbox=y=1520:h=400:w=iw:color=red@0.3:t=fill,drawbox=x=940:w=140:h=ih:color=red@0.3:t=fill,scale=-1:960[v${i}]`).join(';');
  spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${lab};${files.map((_, i) => `[v${i}]`).join('')}hstack=${files.length}`, '-q:v', '3', path.join(OUT, 'overview.jpg')], { stdio: 'inherit' });
} else {
  const wav = path.join(OUT, 'audio.wav');
  fs.writeFileSync(wav, Buffer.from(await page.evaluate(() => window.renderAudio(24)), 'base64'));
  const out = path.join(OUT, 'tamsui-drive-24s.mp4');
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-', '-i', wav, '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', '30', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let i = 0; i < 720; i++) {
    await page.evaluate((t) => window.seek(t), i / 30);
    const jpg = await page.screenshot({ type: 'jpeg', quality: 92, clip });
    if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 120 === 0) console.log(`frame ${i}/720`);
  }
  ff.stdin.end(); await new Promise((r) => ff.on('close', r));
  console.log('完成：', out);
}
await browser.close(); srv.close();

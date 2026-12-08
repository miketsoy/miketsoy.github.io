import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUB_SETUP } from './stub.mjs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'file:///C:/Users/miketsoy/Documents/deepseek-harness/default-workspace/co2-k30-serial/index.html';
const OUT = 'C:\\Users\\miketsoy\\Documents\\deepseek-harness\\default-workspace\\co2-k30-serial\\docs';
const PORT = 9337;
const profile = mkdtempSync(join(tmpdir(), 'k30shot-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) { await sleep(150); try { wsUrl = (await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json()).webSocketDebuggerUrl; } catch {} }
if (!wsUrl) { console.log('NO CHROME'); process.exit(1); }
const tgt = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(PAGE), { method: 'PUT' })).json();
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params) => { const mid = ++id; ws.send(JSON.stringify({ id: mid, method, params: params || {} })); return new Promise(r => pending.set(mid, r)); };
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (r.result && r.result.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 300));
  return r.result.result.value;
};

await send('Page.enable');
await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
for (let i = 0; i < 60; i++) {
  const ready = await evalJs("typeof app !== 'undefined' && !!app.chart");
  if (ready) break;
  await sleep(200);
}
await evalJs(STUB_SETUP);
await sleep(300);
console.log('polling: ' + (await evalJs("String(app.running) + ', points=' + app.db.length")));
await sleep(4500);
const shotRes = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'screenshot-mobile.png'), Buffer.from(shotRes.result.data, 'base64'));
console.log('mobile saved');

await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(1500);
const shot2 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
writeFileSync(join(OUT, 'screenshot-desktop.png'), Buffer.from(shot2.result.data, 'base64'));
console.log('desktop saved');
ws.close(); chrome.kill(); process.exit(0);

import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'file:///C:/Users/miketsoy/Documents/deepseek-harness/default-workspace/co2-k30-serial/index.html?autotest=1';
const OUT = 'C:\\Users\\miketsoy\\Documents\\deepseek-harness\\default-workspace\\co2-k30-serial\\docs';
const PORT = 9334;
const profile = mkdtempSync(join(tmpdir(), 'k30shot-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, 'about:blank'
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

let browserWs = null;
for (let i = 0; i < 100 && !browserWs; i++) {
  await sleep(150);
  try { browserWs = (await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json()).webSocketDebuggerUrl; } catch {}
}
if (!browserWs) { console.log('NO CHROME'); process.exit(1); }

const tgt = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(PAGE), { method: 'PUT' })).json();
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map();
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params) => { const mid = ++id; ws.send(JSON.stringify({ id: mid, method, params: params || {} })); return new Promise(r => pending.set(mid, r)); };

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await sleep(6000);
const shotRes = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'screenshot-mobile.png'), Buffer.from(shotRes.result.data, 'base64'));
console.log('saved mobile screenshot');

await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
await sleep(1200);
const shot2 = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
writeFileSync(join(OUT, 'screenshot-desktop.png'), Buffer.from(shot2.result.data, 'base64'));
console.log('saved desktop screenshot');
ws.close(); chrome.kill(); process.exit(0);

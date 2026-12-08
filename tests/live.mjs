import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'https://miketsoy.github.io/k30-f40a0d/?autotest=1';
const PORT = 9335;
const profile = mkdtempSync(join(tmpdir(), 'k30live-'));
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
const send = (m, p) => { const i2 = ++id; ws.send(JSON.stringify({ id: i2, method: m, params: p || {} })); return new Promise(r => pending.set(i2, r)); };
await send('Runtime.enable');
await sleep(7000);
const expr = "JSON.stringify({url:location.href,title:document.title,points:window.app?app.db.length:-1,chart:!!(window.app&&app.chart),cards:document.querySelectorAll('.card').length,secure:window.isSecureContext,serial:('serial' in navigator)})";
const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
console.log(res.result.result.value);
ws.close(); chrome.kill(); process.exit(0);

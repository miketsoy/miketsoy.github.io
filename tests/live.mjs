import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'https://miketsoy.github.io/k30-f40a0d/?selftest=1';
const PORT = 9338;
const profile = mkdtempSync(join(tmpdir(), 'k30live-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 120 && !wsUrl; i++) { await sleep(250); try { wsUrl = (await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json()).webSocketDebuggerUrl; } catch {} }
if (!wsUrl) { console.log('NO CHROME'); process.exit(1); }
const tgt = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(PAGE), { method: 'PUT' })).json();
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const events = [];
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) events.push(m); });
const send = (method, params) => { const mid = ++id; ws.send(JSON.stringify({ id: mid, method, params: params || {} })); return new Promise(r => pending.set(mid, r)); };
const evalJs = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true }); return r.result.result.value; };
await send('Runtime.enable'); await send('Log.enable');
await sleep(3500);
console.log(await evalJs('JSON.stringify({title: document.title, buttons: Array.prototype.map.call(document.querySelectorAll(".controls .btn"), function(b){return b.id}), ftdi: document.getElementById("btnFtdiText").textContent, serialApi: ("serial" in navigator), webusb: !!navigator.usb, secure: window.isSecureContext, keyPreset: (document.getElementById("setKey")||{}).value === "KMZ13YX0DKTO049F", chart: !!window.app && !!app.chart})'));
const errs = events.filter(e => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
console.log('ERRORS: ' + errs.length);
errs.slice(0, 4).forEach(e => console.log(JSON.stringify(e.params).slice(0, 300)));
ws.close(); chrome.kill(); process.exit(0);

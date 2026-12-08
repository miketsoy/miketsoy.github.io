import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL_ = 'file:///C:/Users/miketsoy/Documents/deepseek-harness/default-workspace/co2-k30-serial/index.html?autotest=1';
const PORT = 9333;
const profile = mkdtempSync(join(tmpdir(), 'k30-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, 'about:blank'
], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) {
  await sleep(150);
  try {
    const r = await fetch('http://127.0.0.1:' + PORT + '/json/version');
    const j = await r.json();
    wsUrl = j.webSocketDebuggerUrl;
  } catch { /* not ready */ }
}
if (!wsUrl) { console.log('CHROME NOT STARTED'); chrome.kill(); process.exit(1); }

const tgt = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(URL_), { method: 'PUT' })).json();
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));

let id = 0;
const pending = new Map();
const events = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  else if (msg.method) events.push(msg);
});
function send(method, params) {
  const mid = ++id;
  ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
  return new Promise(r => pending.set(mid, r));
}

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await sleep(7000);

const expr = "JSON.stringify({title:document.title,selftest:(document.getElementById('selftest-out')||{}).textContent||'',points:window.app?app.db.length:-1,values:window.app?Array.from(app.lastValues.entries()).map(function(e){return [e[0],e[1].value]}):[],chart:!!(window.app&&app.chart),chartPts:(window.app&&app.chart&&app.chart.data.datasets[0])?app.chart.data.datasets[0].data.length:-1,logs:document.getElementById('log')?document.getElementById('log').childElementCount:-1,logText:document.getElementById('log')?document.getElementById('log').textContent.slice(0,1200):'',runBtn:document.getElementById('btnRunText')?document.getElementById('btnRunText').textContent:'',usb:document.getElementById('chipSerial').textContent,cards:document.querySelectorAll('.card').length})";
const res = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
console.log('=== EVAL ===');
console.log(res.result && res.result.result ? res.result.result.value : JSON.stringify(res).slice(0, 1500));

const errs = events.filter(e => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
console.log('=== ERRORS (' + errs.length + ') ===');
errs.slice(0, 8).forEach(e => console.log(JSON.stringify(e.params).slice(0, 500)));

const cons = events.filter(e => e.method === 'Runtime.consoleAPICalled');
console.log('=== CONSOLE (' + cons.length + ') ===');
cons.slice(0, 12).forEach(c => console.log((c.params.type || '') + ': ' + (c.params.args || []).map(a => a.value ?? a.description).join(' ').slice(0, 300)));

ws.close();
chrome.kill();
try { rmSync(profile, { recursive: true, force: true }); } catch {}
process.exit(0);
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STUB_SETUP } from './stub.mjs';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PAGE = 'file:///C:/Users/miketsoy/Documents/deepseek-harness/default-workspace/co2-k30-serial/index.html?selftest=1';
const PORT = 9336;
const profile = mkdtempSync(join(tmpdir(), 'k30smoke-'));
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const NL = String.fromCharCode(10);

let wsUrl = null;
for (let i = 0; i < 100 && !wsUrl; i++) { await sleep(150); try { wsUrl = (await (await fetch('http://127.0.0.1:' + PORT + '/json/version')).json()).webSocketDebuggerUrl; } catch {} }
if (!wsUrl) { console.log('NO CHROME'); process.exit(1); }
const tgt = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(PAGE), { method: 'PUT' })).json();
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pending = new Map(); const events = [];
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } else if (m.method) events.push(m); });
const send = (method, params) => { const mid = ++id; ws.send(JSON.stringify({ id: mid, method, params: params || {} })); return new Promise(r => pending.set(mid, r)); };
const evalJs = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: false });
  if (r.result && r.result.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 400));
  return r.result.result.value;
};
await send('Runtime.enable');
await send('Log.enable');
await sleep(1500);

const failCount = await evalJs("(document.getElementById('selftest-out').textContent||'').split(String.fromCharCode(10)).filter(function(l){return l.indexOf('FAIL')===0}).length");
console.log('self-test: title=' + (await evalJs('document.title')) + ', fails=' + failCount);
console.log('buttons: ' + (await evalJs("Array.prototype.map.call(document.querySelectorAll('.controls .btn'), function(b){return b.id}).join(',')")));
console.log('chart at boot: ' + (await evalJs("JSON.stringify({datasets: app.chart.data.datasets.length, legend: app.chart.options.plugins.legend.display, yFixed: app.chart.options.scales.y.suggestedMin !== undefined})")));

console.log('start: ' + (await evalJs(STUB_SETUP)));
await sleep(3200);

const stateExpr = [
  'JSON.stringify({',
  '  points: app.db.length,',
  '  values: Array.from(app.lastValues.entries()).map(function(e){return [e[0], e[1].value]}),',
  '  zeroInDb: app.db.filter(function(p){ return Object.keys(p.values).some(function(k){ return p.values[k] === 0 }); }).length,',
  '  cards: Array.prototype.map.call(document.querySelectorAll(".card"), function(c){return c.getAttribute("data-id")}).join(","),',
  '  chartPts: app.chart.data.datasets.map(function(d){return d.data.length}),',
  '  chips: Array.prototype.map.call(document.querySelectorAll("#idChips .id-chip span"), function(n){return n.textContent}).join(","),',
  '  showLine: app.chart.data.datasets[0] ? app.chart.data.datasets[0].showLine : null,',
  '  pointRadius: app.chart.data.datasets[0] ? app.chart.data.datasets[0].pointRadius : null,',
  '  legend: app.chart.options.plugins.legend.display,',
  '  datasets: app.chart.data.datasets.length,',
  '  yRange: app.chart.scales.y ? Math.round(app.chart.scales.y.min) + ".." + Math.round(app.chart.scales.y.max) : "",',
  '  csvRows: buildCsvText().split(String.fromCharCode(10)).length,',
  '  runBtn: document.getElementById("btnRunText").textContent,',
  '  ftdiBtn: document.getElementById("btnFtdiText").textContent,',
  '  wake: document.getElementById("chipWake").textContent',
  '})'
].join(NL);
console.log('state: ' + (await evalJs(stateExpr)));

await evalJs('app.settings.intervalMs = 180; 1');
const before = await evalJs('app.db.length');
await sleep(1300);
const after = await evalJs('app.db.length');
console.log('hot interval change: points ' + before + ' -> ' + after);

await evalJs('stopPolling(); 1');
await sleep(400);
console.log('after stop: ' + (await evalJs('JSON.stringify({running: app.running, btn: document.getElementById("btnRunText").textContent, chips: Array.prototype.map.call(document.querySelectorAll("#idChips .id-chip span"), function(n){return n.textContent}).join(","), cards: Array.prototype.map.call(document.querySelectorAll(".card"), function(c){return c.getAttribute("data-id")}).join(",")})')));

// один активный датчик: датасет один, легенды нет
await evalJs('app.settings.activeIds = [101]; renderIdChips(); syncChartDatasets(); 1');
console.log('single sensor: ' + (await evalJs('JSON.stringify({datasets: app.chart.data.datasets.length, legend: app.chart.options.plugins.legend.display})')));

const errs = events.filter(e => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error'));
console.log('ERRORS: ' + errs.length);
errs.slice(0, 5).forEach(e => console.log(JSON.stringify(e.params).slice(0, 400)));
ws.close(); chrome.kill(); process.exit(errs.length ? 1 : 0);

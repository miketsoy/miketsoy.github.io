import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const htmlPath = join(here, '..', 'index.html');
const html = readFileSync(htmlPath, 'utf8');

const BEGIN = '// ==== PURE-LOGIC-BEGIN ====';
const END = '// ==== PURE-LOGIC-END ====';
const start = html.indexOf(BEGIN);
const end = html.indexOf(END);
assert.ok(start > 0 && end > start, 'маркеры PURE-LOGIC не найдены в index.html');

const code = html.slice(start, end);
const api = new Function(
  code + '\nreturn { calcCRC16, crcBytes, buildReadCommand, buildResponseFrame, parseK30Response, fieldForSensor, co2Level, hexBytes, ftdiBaudDivisor };'
)();

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('PASS  ' + name); }
  catch (e) { console.error('FAIL  ' + name + '\n      ' + (e && e.message ? e.message : e)); process.exitCode = 1; }
}

test('CRC16 известный вектор Modbus', () => {
  const crc = api.calcCRC16([0x01, 0x03, 0x00, 0x00, 0x00, 0x0A]);
  assert.equal((crc & 0xff).toString(16).toUpperCase() + ' ' + ((crc >> 8) & 0xff).toString(16).toUpperCase(), 'C5 CD');
});

test('buildReadCommand(254) = FE 04 00 03 00 01 D5 C5 (пример из документации Senseair)', () => {
  assert.equal(api.hexBytes(api.buildReadCommand(254)), 'FE 04 00 03 00 01 D5 C5');
});

test('buildReadCommand для 101..104 совпадает с MATLAB Modbus_CRC16', () => {
  assert.equal(api.hexBytes(api.buildReadCommand(101)), '65 04 00 03 00 01 C9 EE');
  assert.equal(api.hexBytes(api.buildReadCommand(102)), '66 04 00 03 00 01 C9 DD');
  assert.equal(api.hexBytes(api.buildReadCommand(103)), '67 04 00 03 00 01 C8 0C');
  assert.equal(api.hexBytes(api.buildReadCommand(104)), '68 04 00 03 00 01 C8 F3');
});

test('buildResponseFrame(101,400) = значение в end-3/end-2 как в MATLAB', () => {
  const f = Array.from(api.buildResponseFrame(101, 400));
  assert.deepEqual(f.slice(0, 5), [101, 4, 2, 1, 144]);
  assert.equal(f[3] * 256 + f[4], 400);
});

test('parse: целый кадр', () => {
  const r = api.parseK30Response(Array.from(api.buildResponseFrame(101, 400)), 101);
  assert.equal(r.status, 'ok');
  assert.equal(r.value, 400);
});

test('parse: кадр дробится на чанки 3+2+2', () => {
  const f = Array.from(api.buildResponseFrame(102, 1234));
  let buf = [];
  buf = buf.concat(f.slice(0, 3));
  assert.equal(api.parseK30Response(buf, 102).status, 'incomplete');
  buf = buf.concat(f.slice(3, 5));
  assert.equal(api.parseK30Response(buf, 102).status, 'incomplete');
  buf = buf.concat(f.slice(5));
  const r = api.parseK30Response(buf, 102);
  assert.equal(r.status, 'ok');
  assert.equal(r.value, 1234);
});

test('parse: кадр по одному байту', () => {
  const f = Array.from(api.buildResponseFrame(104, 750));
  let buf = [];
  for (let i = 0; i < f.length; i++) {
    buf.push(f[i]);
    const r = api.parseK30Response(buf, 104);
    if (i < f.length - 1) assert.equal(r.status, 'incomplete', 'байт ' + i);
    else { assert.equal(r.status, 'ok'); assert.equal(r.value, 750); }
  }
});

test('parse: мусор перед кадром (эхо/шум) — кадр находится', () => {
  const buf = [0x00, 0xFF].concat(Array.from(api.buildResponseFrame(103, 1000)));
  const r = api.parseK30Response(buf, 103);
  assert.equal(r.status, 'ok');
  assert.equal(r.value, 1000);
});

test('parse: битый CRC отвергается', () => {
  const f = Array.from(api.buildResponseFrame(101, 900));
  f[5] ^= 0xff;
  assert.equal(api.parseK30Response(f, 101).status, 'invalid');
});

test('parse: ответ чужого ID отвергается', () => {
  assert.equal(api.parseK30Response(Array.from(api.buildResponseFrame(102, 900)), 101).status, 'invalid');
});

test('parse: исключение Modbus 0x84', () => {
  const body = [101, 0x84, 0x02];
  const c = api.crcBytes(body);
  const r = api.parseK30Response([101, 0x84, 0x02, c[0], c[1]], 101);
  assert.equal(r.status, 'invalid');
  assert.match(r.reason, /исключение/);
});

test('parse: 7 байт чужого мусора не даёт вечного incomplete', () => {
  assert.equal(api.parseK30Response([1, 2, 3, 4, 5, 6, 7], 101).status, 'invalid');
});

test('маппинг field1..field4', () => {
  assert.equal(api.fieldForSensor(101), 1);
  assert.equal(api.fieldForSensor(104), 4);
  assert.equal(api.fieldForSensor(99), 0);
});

test('пороги цвета', () => {
  assert.equal(api.co2Level(799), 'ok');
  assert.equal(api.co2Level(800), 'warn');
  assert.equal(api.co2Level(1200), 'warn');
  assert.equal(api.co2Level(1201), 'bad');
});

test('все 236 валидных ID дают кадр с корректным CRC', () => {
  for (let id = 1; id <= 247; id++) {
    const f = api.buildReadCommand(id);
    assert.equal(f.length, 8);
    assert.equal(api.calcCRC16(Array.from(f.slice(0, 6))), f[6] | (f[7] << 8), 'ID ' + id);
  }
});

test('FTDI: 9600 бод -> 0x4138 (алгоритм ftdi_sio)', () => {
  assert.equal(api.ftdiBaudDivisor(9600), 0x4138);
});
test('FTDI: 115200 бод -> 0x001A', () => {
  assert.equal(api.ftdiBaudDivisor(115200), 0x1A);
});
test('FTDI: 19200 бод -> 0x809C', () => {
  assert.equal(api.ftdiBaudDivisor(19200), 0x809c);
});

console.log('\n' + passed + ' проверок пройдено' + (process.exitCode ? ' (есть падения)' : ''));
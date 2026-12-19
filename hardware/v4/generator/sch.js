// The circuit as a drawing: one sheet, made of blocks. Sizes in mils, y up, on the 100 mil grid that Altium likes.
// Wires between parts are shown by their names, as is usual for a board with many of them.
'use strict';
const { pads } = require('./design');

const tca = { 1: 'INT', 2: 'A1', 3: 'A2', 12: 'GND', 21: 'A0', 22: 'SCL', 23: 'SDA', 24: 'VCC' };
for (let i = 0; i < 8; i++) { tca[4 + i] = 'P0' + i; tca[13 + i] = 'P1' + i; }
const esp = { 1: 'GND', 2: '3V3', 3: 'EN', 27: 'IO0', 28: 'NC', 29: 'NC', 30: 'NC', 36: 'RXD0', 37: 'TXD0', 38: 'IO2', 39: 'IO1', 40: 'GND', 41: 'PAD' };
[4, 5, 6, 7, 15, 16, 17, 18, 8, 19, 20, 3, 46, 9, 10, 11, 12, 13, 14, 21, 47, 48, 45].forEach((g, i) => { esp[4 + i] = 'IO' + g; });
[38, 39, 40, 41, 42].forEach((g, i) => { esp[31 + i] = 'IO' + g; });
const lcd = { 1: 'LED-', 2: 'LED+', 3: 'GND', 4: 'VDD', 29: 'GND', 30: 'DCLK', 31: 'DISP', 32: 'HSYNC', 33: 'VSYNC', 34: 'DEN', 35: 'NC', 36: 'GND', 37: 'NC', 38: 'NC', 39: 'NC', 40: 'NC', MP: 'MOUNT' };
for (let i = 0; i < 8; i++) { lcd[5 + i] = 'R' + i; lcd[13 + i] = 'G' + i; lcd[21 + i] = 'B' + i; }
const lcd50 = { 1: 'LED+', 2: 'LED+', 3: 'LED-', 4: 'LED-', 5: 'GND', 6: 'VCOM', 7: 'DVDD', 8: 'MODE', 9: 'DE', 10: 'VS', 11: 'HS', 36: 'GND', 37: 'DCLK', 38: 'GND', 39: 'L/R', 40: 'U/D', 41: 'VGH', 42: 'VGL', 43: 'AVDD', 44: 'RESET', 45: 'NC', 46: 'VCOM', 47: 'DITHB', 48: 'GND', 49: 'NC', 50: 'NC', MP: 'MOUNT' };
for (let i = 0; i < 8; i++) { lcd50[12 + i] = 'B' + (7 - i); lcd50[20 + i] = 'G' + (7 - i); lcd50[28 + i] = 'R' + (7 - i); }
const n = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
const flip = (names, k) => Object.fromEntries(Object.entries(names).map(([i, v]) => [i === 'MP' ? i : k + 1 - i, v]));
// names of the pins, and which are drawn at the left and the right
const CHIP = {
  'ESP32-S3-WROOM': [esp, [...n(1, 20), '41'], n(21, 40)],
  'TSSOP-10': [{ 1: 'REG', 2: 'SCL', 3: 'SDA', 4: 'IN/TRIG', 5: 'EN', 6: 'VDD', 7: 'OUT+', 8: 'GND', 9: 'OUT-', 10: 'VDD' }, ['10', '6', '5', '1', '4', '8'], ['2', '3', '7', '9']],
  'SM04B-SRSS-TB': [{ 1: 'GND', 2: '3V3', 3: 'SDA', 4: 'SCL', MP: 'MOUNT' }, [], ['1', '2', '3', '4', 'MP']],
  'APDS-9960': [{ 1: 'SDA', 2: 'INT', 3: 'LDR', 4: 'LED_K', 5: 'LED_A', 6: 'GND', 7: 'SCL', 8: 'VDD' }, ['8', '5', '6'], ['7', '1', '2', '3', '4']],
  'DFN-4-SHT': [{ 1: 'SDA', 2: 'SCL', 3: 'VDD', 4: 'VSS' }, ['3', '4'], ['2', '1']],
  'SON-8C7': [{ 1: 'CLKOUT', 2: 'INT', 3: 'SCL', 4: 'SDA', 5: 'VSS', 6: 'VBACKUP', 7: 'VDD', 8: 'EVI' }, ['7', '6', '5', '8'], ['3', '4', '2', '1']],
  'LGA-8': [{ 1: 'SD2', 2: 'SD3', 3: 'CLK', 4: 'VSS', 5: 'CMD', 6: 'SD0', 7: 'SD1', 8: 'VDD' }, ['3', '5', '6', '7', '1', '2'], ['8', '4']],
  // the screen's cable arrives turned around: its pin 1 is at the last pin of the socket
  'TE-2492111-40': [flip(lcd, 40), n(1, 20), [...n(21, 40), 'MP']],
  'TE-2492111-50': [flip(lcd50, 50), n(1, 25), [...n(26, 50), 'MP']],
  'FH12-8S-0.5SH': [{ 1: '1', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', MP: 'MOUNT' }, n(1, 8), ['MP']],
  'HTSSOP-24': [{ 1: 'FB', 2: 'DLY1', 3: 'DLY2', 4: 'VIN', 5: 'SW', 6: 'SW', 7: 'PGND', 8: 'PGND', 9: 'SUP', 10: 'VCOM', 11: 'IN', 12: 'FBP', 13: 'CTRL', 14: 'ADJ', 15: 'VGH', 16: 'CPI', 17: 'DRVP', 18: 'DRVN', 19: 'GND', 20: 'REF', 21: 'FBN', 22: 'COMP', 23: 'GD', 24: 'FDLY', 25: 'PAD' }, ['4', '13', '24', '22', '2', '3', '14', '20', '21', '18', '19', '7', '8', '25'], ['5', '6', '9', '1', '17', '16', '12', '15', '11', '10', '23']],
  'SOT-23': [{ 1: 'A1', 2: 'K2', 3: 'K1/A2' }, ['1'], ['3', '2']],
  'SOT-23-P': [{ 1: 'G', 2: 'S', 3: 'D' }, ['3', '1'], ['2']],
  'SOT-23-C': [{ 1: 'A1', 2: 'A2', 3: 'K' }, ['1', '2'], ['3']],
  'MSOP-8': [{ 1: 'OSCI', 2: 'OSCO', 3: 'INT', 4: 'VSS', 5: 'SDA', 6: 'SCL', 7: 'CLKOUT', 8: 'VDD' }, ['6', '5', '3', '7'], ['8', '1', '2', '4']],
  'XTAL-3215': [{ 1: '1', 2: '2' }, ['1'], ['2']],
  'MSD-104031': [{ 1: 'DAT2', 2: 'DAT3', 3: 'CMD', 4: 'VDD', 5: 'CLK', 6: 'VSS', 7: 'DAT0', 8: 'DAT1', 9: 'DET1', 10: 'DET2', MP: 'SHIELD' }, ['5', '3', '7', '8', '1', '2'], ['4', '6', 'MP', '9', '10']],
  TC33X: [{ 1: 'END', 2: 'WIPER', 3: 'END' }, ['1', '3'], ['2']],
  'PIN-2': [{ 1: '+', 2: '-' }, [], ['1', '2']],
  MAX16054: [{ 1: 'IN', 2: 'GND', 3: 'CLEAR', 4: '/OUT', 5: 'OUT', 6: 'VCC' }, ['6', '1', '3', '2'], ['4', '5']],
  USB4145: [{ A1: 'GND', A4: 'VBUS', A5: 'CC1', A6: 'D+', A7: 'D-', A8: 'SBU1', A9: 'VBUS', A12: 'GND', B1: 'GND', B4: 'VBUS', B5: 'CC2', B6: 'D+', B7: 'D-', B8: 'SBU2', B9: 'VBUS', B12: 'GND', S: 'SHELL' }, ['S', 'A1', 'A12', 'B1', 'B12', 'A8', 'B8'], ['A4', 'A9', 'B4', 'B9', 'A5', 'B5', 'A6', 'B6', 'A7', 'B7']],
  'VQFN-16': [{ 1: 'TS', 2: 'BAT', 3: 'BAT', 4: 'CE', 5: 'EN2', 6: 'EN1', 7: 'PGOOD', 8: 'VSS', 9: 'CHG', 10: 'OUT', 11: 'OUT', 12: 'ILIM', 13: 'IN', 14: 'TMR', 15: 'SYSOFF', 16: 'ISET', 17: 'PAD' }, ['13', '6', '5', '4', '15', '14', '16', '12', '1'], ['10', '11', '2', '3', '9', '7', '8', '17']],
  'TDFN-8': [{ 1: 'CTG', 2: 'CELL', 3: 'VDD', 4: 'GND', 5: 'ALRT', 6: 'QSTRT', 7: 'SCL', 8: 'SDA', 9: 'PAD' }, ['3', '2', '6', '1'], ['7', '8', '5', '4', '9']],
  'VSON-14': [{ 1: 'VINA', 2: 'GND', 3: 'FB', 4: 'VOUT', 5: 'VOUT', 6: 'L2', 7: 'L2', 8: 'L1', 9: 'L1', 10: 'VIN', 11: 'VIN', 12: 'EN', 13: 'PS/SYNC', 14: 'PG', 15: 'PGND' }, ['10', '11', '1', '12', '13', '8', '9'], ['4', '5', '3', '14', '2', '15', '6', '7']],
  'SOIC-8': [{ 1: 'P0', 2: 'P1', 3: 'P2', 4: 'GND', 5: 'P3', 6: 'SCL', 7: 'SDA', 8: 'VCC' }, ['8', '6', '7', '4'], ['1', '2', '3', '5']],
  'TSSOP-24': [tca, ['24', '22', '23', '1', '21', '2', '3', '12'], [...n(4, 11), ...n(13, 20)]],
  USBLC6: [{ 1: 'I/O1', 2: 'GND', 3: 'I/O2', 4: 'I/O2', 5: 'VBUS', 6: 'I/O1' }, ['1', '2', '3'], ['6', '5', '4']],
  AP3032: [{ 1: 'SW', 2: 'GND', 3: 'FB', 4: 'CTRL', 5: 'OV', 6: 'VIN' }, ['6', '4', '2'], ['1', '5', '3']],
  PEC11R: [{ A: 'A', B: 'B', C: 'C', S1: 'PUSH', S2: 'PUSH', MP: 'MOUNT' }, ['A', 'B', 'S1'], ['C', 'S2', 'MP']],
  'S2B-PH-SM4-TB': [{ 1: '+', 2: '-', MP: 'MOUNT' }, [], ['1', '2', 'MP']],
  PTS645V: [{ 1: 'BUTTON', 2: 'BUTTON', MP: 'MOUNT' }, ['1'], ['2', 'MP']],
};

const entry = (p) => CHIP[p.value.startsWith('USBLC') ? 'USBLC6' : p.value.startsWith('AP3032') ? 'AP3032' : p.value.startsWith('MAX16054') ? 'MAX16054' : p.fp];
/** The names of a part's pins, by their numbers. */
const names = (p) => (entry(p) || [{}])[0];

function schematic(d) {
  const items = [], blocks = [], part = (r) => d.parts.find((p) => p.ref === r), refs = (a, b) => a.split(' ').concat(b || []).filter((r) => part(r));
  const label = (it, x, y, dir, net) => {                // a short wire away from a pin, with a name or a power sign
    const L = 100, x2 = x + (dir === 0 ? L : dir === 180 ? -L : 0), y2 = y + (dir === 90 ? L : dir === 270 ? -L : 0);
    if (net === 'GND' || net === '3V3') { it.push({ t: 'wire', x1: x, y1: y, x2, y2 }, { t: 'power', x: x2, y: y2, net, dir }); return; }
    const far = dir === 0 ? 600 : dir === 180 ? -600 : 0;
    if (far) it.push({ t: 'wire', x1: x, y1: y, x2: x + far, y2: y }, { t: 'net', x: dir === 180 ? x - 600 : x + 100, y, net, dir: 0 });
    else it.push({ t: 'wire', x1: x, y1: y, x2, y2 }, { t: 'net', x: x2, y: y2, net, dir: 0 });
  };
  function chip(p) {                                       // returns {w, h, items} with the corner at top left
    const [names, left, right] = entry(p);
    const rows = Math.max(left.length, right.length), w = p.fp === 'PEC11R' || p.fp.startsWith('S2B') || /^(PTS645V|PIN-2|TC33X|SOT-23)$/.test(p.fp) ? 900 : 1200, x0 = left.length ? 900 : 100, h = (rows + 1) * 100, it = [], c = { t: 'part', p, x: x0, y: -200, lines: [], rects: [[x0, -200, x0 + w, -200 - h]], pins: [] };
    it.push(c);
    left.forEach((q, i) => { const y = -300 - i * 100; c.pins.push({ q, name: names[q], x: x0, y, dir: 180, len: 200 }); if (p.pins[q]) label(it, x0 - 200, y, 180, p.pins[q]); });
    right.forEach((q, i) => { const y = -300 - i * 100; c.pins.push({ q, name: names[q], x: x0 + w, y, dir: 0, len: 200 }); if (p.pins[q]) label(it, x0 + w + 200, y, 0, p.pins[q]); });
    c.ref = [x0, -180]; c.val = [x0, -200 - h - 120];
    return { w: x0 + w + 900, h: h + 500, it };
  }
  function small(p) {                                      // two ends, drawn upright
    const it = [], kind = p.ref.replace(/\d/g, ''), x = 300, [a, b] = [p.pins[1], p.pins[2]], flip = a === 'GND' || b === '3V3' || (b === 'VSYS' && a !== '3V3') || kind === 'D';
    const c = { t: 'part', p, x, y: -400, lines: [], rects: [], pins: [], ref: [x + 120, -420], val: [x + 120, -540] }, up = flip ? '2' : '1', down = flip ? '1' : '2';
    const l = (...v) => c.lines.push(v.map((q, i) => i % 2 ? q - 500 : q + x));
    if (kind === 'R') c.rects.push([x - 40, -400, x + 40, -600]);
    else if (kind === 'C') { l(-80, 20, 80, 20); l(-80, -20, 80, -20); l(0, 100, 0, 20); l(0, -100, 0, -20); }
    else if (kind === 'L') { for (let i = 0; i < 4; i++) { l(0, 100 - i * 50, 40, 85 - i * 50); l(40, 85 - i * 50, 40, 65 - i * 50); l(40, 65 - i * 50, 0, 50 - i * 50); } }
    else if (kind === 'D') { l(-60, 50, 60, 50); l(60, 50, 0, -40); l(0, -40, -60, 50); l(-60, -40, 60, -40); l(0, 100, 0, 50); l(0, -100, 0, -40); }
    else { l(0, 100, 0, 60); l(0, -100, 0, -60); l(0, -60, 60, 70); l(-20, 60, 20, 60); l(-20, -60, 20, -60); }
    c.pins.push({ q: up, name: up, x, y: -400, dir: 90, len: 100, plain: true }, { q: down, name: down, x, y: -600, dir: 270, len: 100, plain: true });
    it.push(c); label(it, x, -300, 90, p.pins[up]); label(it, x, -700, 270, p.pins[down]);
    return { w: kind === 'SW' ? 600 : 800, h: 1000, it };
  }
  const block = (title, wide, list) => {
    if (!list.length) return;
    const b = { title, items: [], w: 0, h: 0 }; let x = 0, y = -300, row = 0, last = null;
    for (const r of list) {
      const p = part(r), big = !!CHIP[p.fp] || p.fp === 'SOT-23-6', s = big ? chip(p) : small(p);
      if (x && (x + s.w > wide || (last !== null && last !== big))) { x = 0; y -= row; row = 0; }
      for (const i of s.it) b.items.push(move(i, x, y));
      x += s.w; row = Math.max(row, s.h); b.w = Math.max(b.w, x); last = big;
    }
    b.h = row - y; blocks.push(b);
  };
  const of = (re) => d.parts.filter((p) => re.test(p.ref)).map((p) => p.ref);
  block('CONTROLLER', 5600, refs('U1 C1 C2 C3 R1 R2 R3 R4 R5 R7 R8 S2 S3'));
  block('SCREEN', 4800, refs('J2 J4 C6 C7 R14'));
  block('RIBBON TO THE OTHER BOARD', 4800, refs('J5 J6 C26'));
  block('USB AND CHARGER', 9800, refs('J1 D1 U5 U14 C27 R15 R16 C8 C9 C10 R17 R18 R19'));
  block('BATTERY (OPTIONAL)', 5600, refs('J3 Q1 R35 S1 U12 C25 U6 C11'));
  block('3.3 V FOR ALL PARTS', 5600, refs('U7 L1 C12 C13 C14 C15 C16 C17 R20 R21'));
  block('BACKLIGHT', 4800, refs('U8 L2 D2 C18 C19 R22 R23'));
  if (part('U13')) block('VOLTAGES OF THE SCREEN', 9800, refs('U13 D4 D5 D6 RV1 L3 D3 C30 C31 C32 R24 R25 C33 C35 C36 R26 C34 C37 C38 C39 C40 C41 R27 R28 C42 C43 C44 C45 C46 R29 R30 R31 R32 C47 C48'));
  block('STORAGE FOR PICTURES (OPTIONAL)', 5600, refs('U2 R9 R10 R11 R12 R13 C4 C5'));
  block('CLOCK (OPTIONAL)', 4800, refs('U15 Y1 D8 C28'));
  block('KEY BUZZ (OPTIONAL)', 4800, refs('U18 C52 C53 J7'));
  block('STATUS LIGHT AND I2C PORT (OPTIONAL)', 4800, refs('D7 R34 J8'));
  block('SENSORS (OPTIONAL)', 5600, refs('U16 C49 C50 U17 C51'));
  block('CHIPS THAT READ THE KEYS AND DIALS', 9200, [...d.chips.map((c) => c.ref), ...d.chips.map((c) => 'C' + (20 + c.addr))]);
  if (d.dials.length) block('PUSH DIALS', 6000, of(/^ENC/));
  block('KEYS', 9600, of(/^SW/));
  // the blocks go on the sheet from left to right, then down
  const W = 23000; let x = 400, y = 0, row = 0;
  for (const b of blocks) {
    if (x + b.w > W - 400) { x = 400; y -= row + 300; row = 0; }
    b.x = x; b.y = y; items.push({ t: 'title', x: x + 100, y: y - 250, text: b.title }, { t: 'frame', x, y, w: b.w + 100, h: b.h + 100 }, ...b.items.map((i) => move(i, x, y)));
    x += b.w + 400; row = Math.max(row, b.h);
  }
  const H = Math.ceil((row - y + 700) / 100) * 100, up = Math.ceil(H / 100) * 100 - 300;
  return { w: W, h: H, items: items.map((i) => move(i, 0, up)) };
}
function move(i, dx, dy) {
  const o = { ...i };
  for (const k of ['x', 'x1', 'x2']) if (k in o) o[k] += dx; for (const k of ['y', 'y1', 'y2']) if (k in o) o[k] += dy;
  if (o.t === 'part') { o.lines = o.lines.map(([a, b, c, e]) => [a + dx, b + dy, c + dx, e + dy]); o.rects = o.rects.map(([a, b, c, e]) => [a + dx, b + dy, c + dx, e + dy]); o.pins = o.pins.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })); o.ref = [o.ref[0] + dx, o.ref[1] + dy]; o.val = [o.val[0] + dx, o.val[1] + dy]; }
  return o;
}

const STEP = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }, esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
function svg(s) {
  const Y = (y) => s.h - y, out = [], line = (a, b, c, e, k) => out.push(`<path d="M${a} ${Y(b)}L${c} ${Y(e)}" class="${k}"/>`), text = (x, y, t, k, a = 'start') => out.push(`<text x="${x}" y="${Y(y)}" class="${k}" text-anchor="${a}">${esc(t)}</text>`);
  for (const i of s.items) {
    if (i.t === 'frame') out.push(`<rect x="${i.x}" y="${Y(i.y)}" width="${i.w}" height="${i.h}" class="f"/>`);
    else if (i.t === 'title') text(i.x, i.y, i.text, 't');
    else if (i.t === 'wire') line(i.x1, i.y1, i.x2, i.y2, 'w');
    else if (i.t === 'net') text(i.x + 10, i.y + 15, i.net, 'n');
    else if (i.t === 'power') {
      const [a, b] = STEP[i.dir]; if (i.net === 'GND') for (const [k, r] of [[0, 50], [20, 32], [40, 14]]) line(i.x + a * k - b * r, i.y + b * k - a * r, i.x + a * k + b * r, i.y + b * k + a * r, 'g');
      else { line(i.x - b * 50, i.y - a * 50, i.x + b * 50, i.y + a * 50, 'g'); text(i.x + a * 20, i.y + (b ? b * 30 : -22), i.net, 'p', a > 0 ? 'start' : a < 0 ? 'end' : 'middle'); }
    } else if (i.t === 'part') {
      for (const [a, b, c, e] of i.rects) out.push(`<rect x="${a}" y="${Y(b)}" width="${c - a}" height="${b - e}" class="${c - a > 100 ? 'b' : 'r'}"/>`);
      for (const l of i.lines) line(...l, 's');
      for (const p of i.pins) { const [a, b] = STEP[p.dir]; line(p.x, p.y, p.x + a * p.len, p.y + b * p.len, 's'); if (!p.plain) { text(p.x - a * 30, p.y - 22, p.name, 'q', a > 0 ? 'end' : 'start'); text(p.x + a * 100, p.y + 12, p.q, 'o', 'middle'); } }
      text(i.ref[0], i.ref[1], i.p.ref, 'd'); text(i.val[0], i.val[1], i.p.skip ? 'spare' : i.p.value, 'v');
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s.w} ${s.h}" font-family="Segoe UI,Arial,sans-serif"><style>.f{fill:none;stroke:#b9c2d0;stroke-width:8}.t{font-size:130px;font-weight:700;fill:#24324a}.w{stroke:#1b4fa8;stroke-width:8;fill:none}.n{font-size:72px;fill:#1b4fa8}.g,.s{stroke:#333;stroke-width:8;fill:none}.p{font-size:72px;fill:#a5281b}.b{fill:#fff8dc;stroke:#333;stroke-width:8}.r{fill:#fff;stroke:#333;stroke-width:8}.q{font-size:68px;fill:#222}.o{font-size:50px;fill:#777}.d{font-size:84px;font-weight:700;fill:#222}.v{font-size:68px;fill:#555}</style><rect width="100%" height="100%" fill="#fff"/>${out.join('')}</svg>`;
}

/** Reads the drawing back and compares it with the parts: every pin has to end on the right name. */
function compare(d, s) {
  const bad = [], at = new Map(), key = (x, y) => x + ',' + y, ends = new Map();
  for (const i of s.items) { if (i.t === 'net') at.set(key(i.x, i.y), i.net); if (i.t === 'power') at.set(key(i.x, i.y), i.net); }
  for (const w of s.items) if (w.t === 'wire') { const found = new Set(); for (const [k, v] of at) { const [x, y] = k.split(',').map(Number); if (x >= Math.min(w.x1, w.x2) && x <= Math.max(w.x1, w.x2) && y >= Math.min(w.y1, w.y2) && y <= Math.max(w.y1, w.y2)) found.add(v); } if (found.size !== 1) bad.push(`a wire with ${found.size} names`); const v = [...found][0]; for (const k of [key(w.x1, w.y1), key(w.x2, w.y2)]) { if (ends.has(k) && ends.get(k) !== v) bad.push(`${v} touches ${ends.get(k)}`); ends.set(k, v); } }
  const drawn = new Set();
  for (const i of s.items) if (i.t === 'part') { drawn.add(i.p.ref); const has = new Set(); for (const q of i.pins) { has.add(q.q); const [a, b] = STEP[q.dir], v = ends.get(key(q.x + a * q.len, q.y + b * q.len)) || ''; if (v !== (i.p.pins[q.q] || '')) bad.push(`${i.p.ref}.${q.q} is ${v || 'open'}, not ${i.p.pins[q.q]}`); } for (const q of pads(i.p)) if (q.name && !has.has(q.name)) bad.push(`${i.p.ref}.${q.name} is not drawn`); }
  for (const p of d.parts) if (p.fp !== 'HOLE' && !drawn.has(p.ref)) bad.push(`${p.ref} is not drawn`);
  return bad;
}
module.exports = { names, schematic, svg, compare };

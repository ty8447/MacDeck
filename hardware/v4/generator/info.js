// What the page says about a part when it is clicked: its pins, where each one goes on this board, the main figures from its data
// sheet and a link to that. Only figures that were read in a data sheet or at a shop are here.
'use strict';
const { names } = require('./sch');
const SHEET = {
  'ESP32-S3-WROOM-2-N32R16V': ['Espressif', 'https://documentation.espressif.com/esp32-s3-wroom-2_datasheet_en.pdf', { Processor: 'Two cores, up to 240 MHz', Memory: '32 MB flash, 16 MB PSRAM', Radio: '2.4 GHz Wi-Fi and Bluetooth LE 5', Supply: '3.0 to 3.6 V', Temperature: '-40 to 65 °C' }, 'The end with the antenna needs free space: no copper, screws or metal near it.'],
  'MKDV4GCL-ABB': ['MK', 'https://www.lcsc.com/product-detail/C7500178.html', { Size: '4 Gbit, which is 512 MB', Supply: '2.7 to 3.6 V', Clock: 'Up to 50 MHz' }, 'Works like an SD card that is soldered in. Any SD NAND in LGA-8 (6 x 8 mm) with the same pins fits, such as XTSD04GLGEAG or CSNP4GCR01-AMW, or one with less room (1 or 2 Gbit).'],
  XTSD04GLGEAG: ['XTX', 'https://www.lcsc.com/product-detail/C558839.html', { Size: '4 Gbit, which is 512 MB', Supply: '2.7 to 3.6 V', Clock: 'Up to 50 MHz' }, 'Works like an SD card that is soldered in.'],
  TCA9555PWR: ['Texas Instruments', 'https://www.ti.com/lit/ds/symlink/tca9555.pdf', { Pins: '16 inputs or outputs', Supply: '1.65 to 5.5 V', Bus: 'I2C, up to 400 kHz', Standby: '3.5 µA at most' }],
  PCA9536DR: ['Texas Instruments', 'https://www.ti.com/lit/ds/symlink/pca9536.pdf', { Pins: '4 inputs or outputs', Supply: '2.3 to 5.5 V', Bus: 'I2C, up to 400 kHz, address 0x41', Standby: '1 µA at most' }],
  BQ24075RGTR: ['Texas Instruments', 'https://www.ti.com/lit/ds/symlink/bq24075.pdf', { Input: '4.35 to 6.4 V, survives 28 V', 'Battery full at': '4.2 V', 'Charge current': 'Up to 1.5 A' }, 'The large pad in the middle carries heat away and has to be soldered. Easiest with hot air.'],
  TPS63020DSJR: ['Texas Instruments', 'https://www.ti.com/lit/ds/symlink/tps63020.pdf', { Input: '1.8 to 5.5 V', Output: '2 A at 3.3 V, from 2.5 V and up', Frequency: '2.4 MHz', 'Own use': '25 µA' }, 'The large pad in the middle has to be soldered. Easiest with hot air.'],
  'RV-3028-C7 32.768KHZ 1PPM-TA-QC': ['Micro Crystal', 'https://www.microcrystal.com/fileadmin/Media/Products/RTC/App.Manual/RV-3028-C7_App-Manual.pdf', { Keeps: 'Time and date, about 1 minute a year off at room temperature', Supply: '1.2 to 5.5 V', Bus: 'I2C, up to 400 kHz, address 0x52', 'On the battery': '45 nA' }, 'Very small: tin the pads lightly, then hold it in place with tweezers while you heat each side. The metal lid is ground.'],
  'DRV2605LDGSR': ['Texas Instruments', 'https://www.ti.com/lit/ds/symlink/drv2605l.pdf', { Drives: 'Coin (ERM) and linear (LRA) vibration motors, with 123 built-in effects', Supply: '2 to 5.2 V', Bus: 'I2C, address 0x5A' }],
  'APDS-9960': ['Broadcom', 'https://docs.broadcom.com/doc/AV02-4191EN', { Senses: 'Light and color, a hand up to about 10 cm, and gestures', Supply: '2.4 to 3.6 V', Bus: 'I2C, address 0x39' }, 'The two round windows look out of the front. The case needs an opening in front of them.'],
  'SHT40-AD1B': ['Sensirion', 'https://sensirion.com/media/documents/33FD6951/624C4357/Datasheet_SHT4x.pdf', { Temperature: '\u00b10.2 \u00b0C', Humidity: '\u00b11.8 %', Bus: 'I2C, address 0x44' }, 'Only 1.5 mm: best left to the board maker\'s assembly, or soldered with hot air.'],
  'LTST-C191KGKT': ['Lite-On', 'https://optoelectronics.liteon.com/upload/download/DS22-2000-109/LTST-C191KGKT.pdf', { Color: 'Green', Size: '0603' }, 'The green line or the mark on its back is the cathode, pin 1.'],
  'SM04B-SRSS-TB': ['JST', 'https://www.jst-mfg.com/product/pdf/eng/eSH.pdf', { Contacts: '4, 1 mm apart', Order: 'GND, 3.3 V, SDA, SCL, as Qwiic and STEMMA QT' }],
  'MAX17048G+T10': ['Analog Devices', 'https://www.analog.com/media/en/technical-documentation/data-sheets/MAX17048-MAX17049.pdf', { Measures: 'Voltage and charge of one LiPo cell', Supply: '2.5 to 4.5 V', Accuracy: '7.5 mV', 'Own use': '23 µA, asleep 3 µA' }, 'The pad in the middle is under the part. Easiest with hot air.'],
  1040310811: ['Molex', 'https://www.molex.com/en-us/products/part-detail/1040310811', { Kind: 'Micro SD, push-push', Height: '1.45 mm' }, 'Push the card in until it clicks; push again to take it out.'],
  BM8563EMA: ['GATEMODE', 'https://www.lcsc.com/product-detail/C269878.html', { Supply: '1.0 to 5.5 V', 'Own use': '0.25 µA', Address: 'I2C 0x51' }, 'The same pins and registers as the NXP PCF8563TS, which fits too.'],
  'ABS07-32.768KHZ-T': ['Abracon', 'https://abracon.com/Resonators/abs07.pdf', { Frequency: '32.768 kHz', Load: '12.5 pF', Accuracy: '20 ppm' }, 'Any 32.768 kHz crystal of 3.2 x 1.5 mm with 12.5 pF fits.'],
  BAT54C: ['onsemi', 'https://www.onsemi.com/pdf/datasheet/bat54clt1-d.pdf', { Voltage: '30 V', Current: '200 mA' }],
  'DMG2305UX-7': ['Diodes Incorporated', 'https://www.diodes.com/assets/Datasheets/DMG2305UX.pdf', { Kind: 'P-channel MOSFET', Voltage: '20 V', Current: '4.2 A', 'Resistance on': '52 mΩ at 4.5 V' }],
  'MAX16054AZT+T': ['Analog Devices', 'https://www.analog.com/media/en/technical-documentation/data-sheets/MAX16054.pdf', { Supply: '2.7 to 5.5 V', 'Own use': '7 µA', Sparks: 'Protected to 15 kV' }],
  'AP3032KTR-G1': ['Diodes Incorporated', 'https://www.diodes.com/assets/Datasheets/AP3032.pdf', { Input: '2.7 to 9 V', Frequency: '1 MHz', 'Holds its feedback at': '200 mV' }],
  TPS65150PWPR: ['Texas Instruments', 'https://www.ti.com/lit/ds/symlink/tps65150.pdf', { Input: '1.8 to 6 V', 'Main output': 'Up to 15 V' }, 'The large pad under it carries heat away and has to be soldered.'],
  'USBLC6-2SC6': ['STMicroelectronics', 'https://www.st.com/resource/en/datasheet/usblc6-2.pdf', { Protects: 'Two data wires and the 5 V', Sparks: '15 kV through air, 8 kV on contact', Speed: 'USB 2.0, up to 480 Mbit/s' }],
  'USB4145-03-0230-C': ['GCT', 'https://gct.co/files/drawings/usb4145.pdf', { Speed: 'USB 2.0', Current: '5 A over all power pins', Height: '7.46 mm', Life: '20,000 plug-ins' }, 'Solder the four legs of the metal body first, they hold it. Its contacts stick out at both long sides, where a fine tip reaches them.'],
  'S2B-PH-SM4-TB': ['JST', 'https://www.jst-mfg.com/product/pdf/eng/ePH.pdf', { Contacts: '2, at 2 mm' }, 'Not all batteries have + at the same side. Compare yours with the + and - on the board before you plug it in.'],
  'FH12-8S-0.5SH(55)': ['Hirose', 'https://www.hirose.com/en/product/p/CL0586-0744-5-55', { Contacts: '8, at 0.5 mm, at the bottom', Current: '0.5 A each', Cable: '0.3 mm thick', Life: '20 plug-ins' }, 'Lift the brown bar before you put the ribbon in or take it out.'],
  'PEC11R-4215F-S0024': ['Bourns', 'https://www.bourns.com/docs/Product-Datasheet/PEC11R.pdf', { Steps: '24 per turn', Life: '30,000 turns, 20,000 presses' }],
  'TS-1088-AR02016': ['XUNPU', 'https://www.lcsc.com/product-detail/C720477.html', { Force: '160 gf', Rating: '50 mA at 12 V', Life: '100,000 presses' }],
  'PTS645VL58-2LFS': ['C&K', 'https://www.littelfuse.com/products/switches/tactile-switches/pts645v/pts645vl58-2', { Force: '130 gf', Rating: '50 mA at 12 V', Life: '100,000 presses' }],
  BAT54S: ['onsemi', 'https://www.onsemi.com/pdf/datasheet/bat54slt1-d.pdf', { Voltage: '30 V', Current: '200 mA' }],
  B5819W: ['MCC', 'https://www.mccsemi.com/pdf/Products/B5817W-B5819W(SOD-123).pdf', { Voltage: '40 V', Current: '1 A' }, 'The stripe on the part marks pin 1.'],
};
for (const n of ['4-2492111-0', '5-2492111-0']) SHEET[n] = ['TE Connectivity', `https://www.te.com/en/product-${n}.html`, { Contacts: `${n[0]}0, at 0.5 mm, at the top` }, 'Lift the brown bar, put the cable in all the way, then press the bar down.'];
const WHITE = 'The white dot on the board is next to pin 1.', EITHER = 'It fits either way round.';
/** What shows how a part is turned: {draw: SVG in the measures of its footprint, reach: [x0, y0, x1, y1] of that, say}. px: one pixel in mm. */
function turn(fp, px) {
  const f = require('./design').FP[fp], [w, h, cx = 0, cy = 0] = f.body, x0 = cx - w / 2, y0 = cy - h / 2, x1 = cx + w / 2, y1 = cy + h / 2, line = `stroke="#f2f4f7" stroke-width="${1.5 * px}" fill="none"`;
  const dot = (x, y, r) => `<circle class="dot" cx="${x}" cy="${y}" r="${Math.max(r, 3 * px)}" fill="#fff" stroke="#15171b" stroke-width="${1.5 * px}"/>`, text = (x, y, s, t, c = '#f2f4f7') => `<text x="${x}" y="${y}" font-size="${s}" style="fill:${c}">${t}</text>`, ring = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" ${line}/>`;
  const bar = (t, d) => { const s = Math.min(d * 0.7, w / t.length * 1.6); return `<rect x="${x0}" y="${y1 - d}" width="${w}" height="${d}" fill="#7a5a41"/>` + text(cx, y1 - d / 2, s, t); };
  switch (fp) {
    case 'LED0603': return { draw: `<rect x="${x0}" y="${y0}" width=".35" height="${h}" fill="#3fb950"/>`, say: 'The cathode, pin 1, is at the green line on its back.' };
    case 'ESP32-S3-WROOM': { const a = y0 + 0.9, b = y0 + 4.2; return { draw: `<path d="M${x0 + 1.5} ${b}V${a}${[0, 1, 2, 3].map((i) => `h1.9V${b - 1}h1.9V${a}`).join('')}" ${line}/>` + text(cx, y0 + 5.1, 1.2, 'ANTENNA') + dot(x0 + 2, y0 + 7.4, 0.35), say: `Pin 1 is at the end with the antenna, where the metal lid has a small dot. ${WHITE}` }; }
    case 'SOD-123': return { draw: `<rect x="${x0 + 0.2}" y="${y0}" width=".4" height="${h}" fill="#f2f4f7"/>`, say: `The stripe is at pin 1. ${WHITE}` };
    case 'SOT-23': case 'SOT-23-P': case 'SOT-23-C': return { draw: '', say: 'Its three legs fit only one way.' };
    case 'TC33X': return { draw: ring(cx, cy, 1.1) + `<path d="M${cx - 0.8} ${cy}h1.6" ${line}/>`, say: 'Its three legs fit only one way.' };
    case 'FH12-8S-0.5SH': return { draw: bar('BROWN BAR', 1.6), say: `The ribbon goes in at the side with the brown bar. ${WHITE}` };
    case 'TE-2492111-40': case 'TE-2492111-50': return { draw: bar('BROWN BAR', 1.5), say: `The cable goes in at the side with the brown bar. ${WHITE}` };
    case 'S2B-PH-SM4-TB': return { draw: bar('PLUG GOES IN HERE', 1.2), say: 'The opening looks away from the two small pads. The board has + and - next to them.' };
    case 'USB4145': return { draw: `<rect x="${x0 + 0.5}" y="${y0 + 0.5}" width="${w - 1}" height="${h - 1}" rx="${(h - 1) / 2}" ${line}/>`, say: EITHER };
    case 'TS-1088': return { draw: ring(cx, cy, 0.95), say: EITHER };
    case 'PEC11R': return { draw: ring(0, 0, 3), say: 'The side with three legs goes to the three holes A, C and B.' };
    case 'PTS645V': return { draw: `<rect x=".55" y="${y0 - 2.5}" width="3.4" height="2.5" fill="#c63d32"/>` + text(cx, y0 - 1.25, 0.95, 'BUTTON'), reach: [0.55, y0 - 2.5, 3.95, y1], say: 'The button looks over the edge of the board.' };
    case 'PIN-2': return { draw: '', say: 'Check in the data sheet of the screen which of the two lamp wires is +.' };
  }
  if (f.pads.length === 2) return { draw: '', say: EITHER };
  const [, x, y] = f.pads[0], o = Math.min(w, h) * 0.17;
  return { draw: dot(x < cx ? x0 + o : x1 - o, y < cy ? y0 + o : y1 - o, o * 0.4), say: `The dot or dimple on the part is at pin 1. ${WHITE}` };
}
// what the wires are for, where the name does not say it
const WIRE = { GND: 'ground', '3V3': '3.3 V', VBUS: '5 V from USB', VBAT: 'battery', VSYS: 'power from USB or the battery', USB_P: 'USB data +', USB_N: 'USB data -', SCL: 'I2C clock', SDA: 'I2C data', PROX_LED: 'light of the hand sensor', STATUS: 'status light', STATUS_A: 'status light', BUZZ_REG: 'buzz chip, its own supply', MOTOR_P: 'vibration motor', MOTOR_N: 'vibration motor', RTC_BAT: 'battery for the clock', KEY_INT: 'a key has changed', RESET: 'reset', LED_A: 'screen lamps +', LED_K: 'screen lamps -', SYSOFF: 'switches the battery off', CC1: 'tells the charger how much to give', CC2: 'tells the charger how much to give',
  PCLK: 'picture clock', PCLK_U: 'picture clock', HSYNC: 'start of a line', VSYNC: 'start of a picture', DE: 'picture data is valid', DISP: 'screen on', BACKLIGHT: 'brightness', CHARGING: 'battery is charging', USB_OK: 'USB has power', ILIM: 'sets the most current from USB', ISET: 'sets the charge current', TS: 'temperature of the battery', POWER: 'power button', G3: 'picture, green, and the BOOT button', FB33: 'measures the 3.3 V' };
const wire = (n) => WIRE[n] || (/^KEY\d/.test(n) ? `key ${n.slice(3)}` : /^D\d_/.test(n) ? `dial ${n[1]}, ${{ A: 'turning', B: 'turning', PUSH: 'pressing' }[n.slice(3)]}` : /^[RGB]\d$/.test(n) ? `picture, ${{ R: 'red', G: 'green', B: 'blue' }[n[0]]}` : /^SD_/.test(n) ? 'storage' : '');
/** The kind of a wire, for its color. */
const kind = (n) => !n ? 'free' : n === 'GND' ? 'gnd' : /^(3V3|VBUS|VBAT|VSYS|AVDD|VGH|VGL|LED_A|VCOM)$/.test(n) ? 'power' : 'signal';
const amps = (v) => `${v.toFixed(1)} A`, ohms = (v) => parseFloat(v) * (/k$/.test(v) ? 1e3 : /M$/.test(v) ? 1e6 : 1);
/** p: a part, d: the design. {maker, sheet, facts: [[what, figure]], tip, pins: [{n, name, net, use, to}]} */
function about(p, d) {
  const [maker = '', sheet = '', facts = {}, tip = ''] = SHEET[p.value] || [], b = d.boards.find((q) => q.parts.includes(p)), list = Object.entries(facts), value = (r) => ohms(d.main.parts.find((q) => q.ref === r).value);
  if (p.value.startsWith('TCA9555')) list.push(['Here', `I2C address 0x${(0x20 + d.chips.find((c) => c.ref === p.ref).addr).toString(16)}`]);
  if (p.value.startsWith('BQ24075')) list.push(['Here', `Charges with ${amps(890 / value('R17'))}, takes at most ${amps(1610 / value('R18'))} from USB`]);
  if (p.value.startsWith('AP3032')) list.push(['Here', `${Math.round(200 / value('R22'))} mA for the screen lamps`]);
  const says = names(p), other = (n, net) => net === 'GND' || net === '3V3' ? [] : [...new Set(b.parts.filter((q) => q !== p && Object.values(q.pins).includes(net)).map((q) => q.ref))];
  const plain = { 'SOD-123': { 1: 'Cathode, striped', 2: 'Anode' } }[p.fp] || {}, seen = new Set(), pins = [];
  for (const [n] of require('./design').FP[p.fp].pads) { if (!n || seen.has(n)) continue; seen.add(n); const net = p.pins[n] || ''; pins.push({ n, name: says[n] || plain[n] || '', net, use: wire(net), kind: kind(net), to: other(n, net) }); }
  return { maker, sheet, facts: list, tip, pins };
}
module.exports = { about, kind, wire, turn };

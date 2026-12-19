// Mac Deck V4: both boards from a few choices. Sizes in mm, x to the right and y up, seen from the front.
// The button board is in front of the screen, the main board behind it. Both use the same coordinates.
'use strict';

// ---------------------------------------------------------------- footprints
// Pads as [name, x, y, w, h, extra], seen from above with y DOWN, as data sheets and KiCad draw them.
// extra: {hole: diameter} or {hole: [w, h]} for a slot, np: no copper, round: a round pad
const row = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const two = (d, w, h) => [['1', -d, 0, w, h], ['2', d, 0, w, h]];
const FP = {
  // the small ones have longer pads than a machine needs, so that the tip of a soldering iron reaches them
  R0603: { pads: two(0.9125, 0.975, 0.95), body: [1.6, 0.8], court: [3.3, 1.46], h: 0.6 },
  C0603: { pads: two(0.9125, 0.975, 0.95), body: [1.6, 0.8], court: [3.3, 1.46], h: 0.9 },
  C0805: { pads: two(1.0375, 1.175, 1.45), body: [2, 1.25], court: [3.76, 1.96], h: 1.3 },
  'SOD-123': { pads: two(1.65, 0.9, 1.2), body: [2.7, 1.6], court: [4.5, 2], h: 1.2 },           // 1 is the cathode
  'L4x4': { pads: two(1.185, 0.98, 3.4), body: [4, 4], court: [4.4, 4.4], h: 2.1 },
  'TS-1088': { pads: two(2.225, 1.05, 2), body: [3.9, 3], court: [6, 3.5], h: 2 },
  'SOT-23-6': { pads: row(6, (i) => i < 3 ? [`${i + 1}`, -0.95 + i * 0.95, 1.35, 0.6, 1.56] : [`${i + 1}`, 0.95 - (i - 3) * 0.95, -1.35, 0.6, 1.56]), body: [2.9, 1.6], court: [3.4, 4.8], h: 1.45 },
  'SOT-23': { pads: [['1', -0.9375, -0.95, 1.475, 0.6], ['2', -0.9375, 0.95, 1.475, 0.6], ['3', 0.9375, 0, 1.475, 0.6]], body: [1.3, 2.9], court: [3.86, 3.4], h: 1.1 },
  // the same case, with a transistor in it, and with two diodes that share the cathode
  'SOT-23-C': { pads: [['1', -0.9375, -0.95, 1.475, 0.6], ['2', -0.9375, 0.95, 1.475, 0.6], ['3', 0.9375, 0, 1.475, 0.6]], body: [1.3, 2.9], court: [3.86, 3.4], h: 1.1 },
  'MSOP-8': { pads: [['1', -2.1125, -0.975, 1.625, 0.4], ['2', -2.1125, -0.325, 1.625, 0.4], ['3', -2.1125, 0.325, 1.625, 0.4], ['4', -2.1125, 0.975, 1.625, 0.4], ['5', 2.1125, 0.975, 1.625, 0.4], ['6', 2.1125, 0.325, 1.625, 0.4], ['7', 2.1125, -0.325, 1.625, 0.4], ['8', 2.1125, -0.975, 1.625, 0.4]], body: [3, 3], court: [5.4, 3.6], h: 1.1 },
  // micro SD socket, push-push. The card goes in from the side with the pins
  'MSD-104031': { pads: [['1', -3.105, -5.45, 0.85, 1.1], ['2', -2.005, -5.45, 0.85, 1.1], ['3', -0.905, -5.45, 0.85, 1.1], ['4', 0.195, -5.45, 0.85, 1.1], ['5', 1.295, -5.45, 0.85, 1.1], ['6', 2.395, -5.45, 0.85, 1.1], ['7', 3.495, -5.45, 0.85, 1.1], ['8', 4.545, -5.45, 0.75, 1.1], ['9', -5.74, 0.7, 1.2, 1], ['10', -5.74, 4.4, 1.2, 1], ['MP', -5.565, -5.325, 1.55, 1.35], ['MP', -2.24, 5.375, 1.9, 1.35], ['MP', 3.73, 5.375, 1.9, 1.35], ['MP', 5.755, -5.1, 1.17, 1.8]], body: [11.95, 11.4, 0.02, 0], court: [13.68, 13.05, 0, 0.025], h: 1.45 },
  'XTAL-3215': { pads: [['1', 1.25, 0, 1, 1.8], ['2', -1.25, 0, 1, 1.8]], body: [3.2, 1.5], court: [4.0, 2.3], h: 0.9 },
  'SOT-23-P': { pads: [['1', -0.9375, -0.95, 1.475, 0.6], ['2', -0.9375, 0.95, 1.475, 0.6], ['3', 0.9375, 0, 1.475, 0.6]], body: [1.3, 2.9], court: [3.86, 3.4], h: 1.1 },
  'HTSSOP-24': { pads: [...row(24, (i) => i < 12 ? [`${i + 1}`, -2.8625, -3.575 + i * 0.65, 1.575, 0.4] : [`${i + 1}`, 2.8625, 3.575 - (i - 12) * 0.65, 1.575, 0.4]), ['25', 0, 0, 2.4, 4.68]], body: [4.4, 7.8], court: [7.8, 8.3], h: 1.2,
    vias: [[-0.65, -1.6], [0.65, -1.6], [-0.65, 0], [0.65, 0], [-0.65, 1.6], [0.65, 1.6]] },
  TC33X: { pads: [['1', -1.8, -1, 1.2, 1.2], ['2', 1.45, 0, 1.5, 1.6], ['3', -1.8, 1, 1.2, 1.2]], body: [3.8, 3], court: [5.1, 3.7], h: 1.4 },
  'TSSOP-24': { pads: row(24, (i) => i < 12 ? [`${i + 1}`, -2.8, -3.575 + i * 0.65, 1.5, 0.42] : [`${i + 1}`, 2.8, 3.575 - (i - 12) * 0.65, 1.5, 0.42]), body: [4.4, 7.8], court: [7.4, 8], h: 1.2 },
  'SOIC-8': { pads: row(8, (i) => i < 4 ? [`${i + 1}`, -2.6, -1.905 + i * 1.27, 1.9, 0.6] : [`${i + 1}`, 2.6, 1.905 - (i - 4) * 1.27, 1.9, 0.6]), body: [3.9, 4.9], court: [7.4, 5.4], h: 1.75 },
  'VQFN-16': { pads: [...row(4, (i) => [`${1 + i}`, -1.4, -0.75 + i * 0.5, 0.6, 0.24]), ...row(4, (i) => [`${5 + i}`, -0.75 + i * 0.5, 1.4, 0.24, 0.6]),
    ...row(4, (i) => [`${9 + i}`, 1.4, 0.75 - i * 0.5, 0.6, 0.24]), ...row(4, (i) => [`${13 + i}`, 0.75 - i * 0.5, -1.4, 0.24, 0.6]), ['17', 0, 0, 1.68, 1.68]], body: [3, 3], court: [3.8, 3.8], h: 1, vias: [[-0.5, -0.5], [0.5, 0.5]] },
  'VSON-14': { pads: [...row(7, (i) => [`${1 + i}`, -1.5 + i * 0.5, -1.4, 0.24, 0.6]), ...row(7, (i) => [`${8 + i}`, 1.5 - i * 0.5, 1.4, 0.24, 0.6]), ['15', 0, 0, 2.85, 1.58]], body: [4, 3], court: [4.4, 3.8], h: 1, vias: [[-1, 0], [0, 0], [1, 0]] },
  'TDFN-8': { pads: [...row(4, (i) => [`${1 + i}`, -0.9875, -0.75 + i * 0.5, 0.775, 0.25]), ...row(4, (i) => [`${5 + i}`, 0.9875, 0.75 - i * 0.5, 0.775, 0.25]), ['9', 0, 0, 0.8, 1.2]], body: [2, 2], court: [3, 2.4], h: 0.8, vias: [[0, 0]] },
  'TSSOP-10': { pads: row(10, (i) => i < 5 ? [`${i + 1}`, -2.15, -1 + i * 0.5, 1.45, 0.3] : [`${i + 1}`, 2.15, 1 - (i - 5) * 0.5, 1.45, 0.3]), body: [3, 3], court: [6.26, 3.5], h: 1.1 },
  // the cable goes in at the side away from the pins
  'SM04B-SRSS-TB': { pads: [...row(4, (i) => [`${i + 1}`, -1.5 + i, -2, 0.6, 1.55]), ['MP', -2.8, 1.875, 1.2, 1.8], ['MP', 2.8, 1.875, 1.2, 1.8]], body: [6, 4.25, 0, 0.45], court: [7.8, 6.56], h: 2.95 },
  LED0603: { pads: [['1', -0.7875, 0, 0.875, 0.95], ['2', 0.7875, 0, 0.875, 0.95]], body: [1.6, 0.8], court: [2.96, 1.46], h: 0.6 },     // 1 is the cathode
  'APDS-9960': { pads: [...row(4, (i) => [`${i + 1}`, -1.455 + i * 0.97, -0.7, 0.72, 0.6]), ...row(4, (i) => [`${5 + i}`, 1.455 - i * 0.97, 0.7, 0.72, 0.6])], body: [3.94, 2.36], court: [4.44, 2.86], h: 1.35 },
  'DFN-4-SHT': { pads: [['1', -0.7, -0.4, 0.5, 0.3], ['2', -0.7, 0.4, 0.5, 0.3], ['3', 0.7, 0.4, 0.5, 0.3], ['4', 0.7, -0.4, 0.5, 0.3]], body: [1.5, 1.5], court: [2.4, 2], h: 0.5 },
  // Micro Crystal C7, as KiCad draws it from the maker's manual
  'SON-8C7': { pads: [...row(4, (i) => [`${1 + i}`, -0.65, -1.35 + i * 0.9, 0.95, 0.65]), ...row(4, (i) => [`${5 + i}`, 0.65, 1.35 - i * 0.9, 0.95, 0.65])], body: [1.5, 3.2], court: [2.76, 3.86], h: 0.8 },
  'LGA-8': { pads: row(8, (i) => i < 4 ? [`${i + 1}`, -3.75, -1.905 + i * 1.27, 1.2, 0.6] : [`${i + 1}`, 3.75, 1.905 - (i - 4) * 1.27, 1.2, 0.6]), body: [8, 6], court: [8.9, 6.2], h: 0.95 },
  'ESP32-S3-WROOM': { pads: [...row(14, (i) => [`${1 + i}`, -8.75, -5.26 + i * 1.27, 1.5, 0.9]), ...row(12, (i) => [`${15 + i}`, -6.985 + i * 1.27, 12.5, 0.9, 1.5]),
    ...row(14, (i) => [`${27 + i}`, 8.75, 11.25 - i * 1.27, 1.5, 0.9]), ['41', -1.36, 0.09, 4, 4]], body: [18, 25.5], court: [19.2, 26], h: 3.1,
    vias: [[-2.11, -0.66], [-0.61, -0.66], [-2.11, 0.84], [-0.61, 0.84]] },
  // the cable goes in from above the pins, and its contacts look away from the board
  'TE-2492111-40': { pads: [...row(40, (i) => [`${i + 1}`, -9.75 + i * 0.5, -1.35, 0.3, 1.2]), ['MP', -11.35, 0.82, 2.2, 3.3], ['MP', 11.35, 0.82, 2.2, 3.3]], body: [25.6, 4.2, 0, 1.44], court: [26.4, 7.1, 0, 1.3], h: 2 },
  'TE-2492111-50': { pads: [...row(50, (i) => [`${i + 1}`, -12.25 + i * 0.5, -1.35, 0.3, 1.2]), ['MP', -13.85, 0.82, 2.2, 3.3], ['MP', 13.85, 0.82, 2.2, 3.3]], body: [30.6, 4.2, 0, 1.44], court: [31.4, 7.1, 0, 1.3], h: 2 },
  'FH12-8S-0.5SH': { pads: [...row(8, (i) => [`${i + 1}`, -1.75 + i * 0.5, -1.85, 0.3, 1.3]), ['MP', -3.65, 1.4, 1.8, 2.2], ['MP', 3.65, 1.4, 1.8, 2.2]], body: [7.1, 5.6, 0, 1.6], court: [10.1, 7.9, 0, 0.95], h: 2 },
  // looks straight out of the back. From the maker's drawing of 28 June 2022. Its contacts end outside the metal body, and the
  // pads here are 0.65 mm longer than in the drawing, so that the tip of a soldering iron reaches them
  USB4145: { pads: [...[['A1', -2.75], ['A4', -1.25], ['A5', -0.75], ['A6', -0.25], ['A7', 0.25], ['A8', 0.75], ['A9', 1.25], ['A12', 2.75]].map(([n, x]) => [n, x, -1.81, 0.3, 1.8]),
    ...[['B12', -2.75], ['B9', -1.25], ['B8', -0.75], ['B7', -0.25], ['B6', 0.25], ['B5', 0.75], ['B4', 1.25], ['B1', 2.75]].map(([n, x]) => [n, x, 1.81, 0.3, 1.8]),
    ...[[-4, -1.43], [4, -1.43], [-4, 1.43], [4, 1.43]].map(([x, y]) => ['S', x, y, 1.71, 1.11, { hole: [1.2, 0.6] }]), ['', -4, 0, 0.71, 0.71, { hole: 0.71, np: true }], ['', 4, 0, 0.85, 0.85, { hole: 0.85, np: true }]], body: [8.94, 3.16], court: [10.1, 5.9], h: 7.46 },
  'S2B-PH-SM4-TB': { pads: [['1', -1, -2.85, 1, 3.5], ['2', 1, -2.85, 1, 3.5], ['MP', -3.35, 2.9, 1.5, 3.4], ['MP', 3.35, 2.9, 1.5, 3.4]], body: [7.9, 7.6, 0, 0.6], court: [8.4, 9.4], h: 5.5 },
  // a push button that looks out of the side
  PTS645V: { pads: [['1', 0, 0, 1.75, 1.75, { hole: 0.99, round: true }], ['2', 4.5, 0, 1.75, 1.75, { hole: 0.99, round: true }], ['MP', -1.25, 2.49, 2.1, 2.1, { hole: 1.3, round: true }], ['MP', 5.76, 2.49, 2.1, 2.1, { hole: 1.3, round: true }]], body: [7.5, 6.6, 2.25, 0.9], court: [9.55, 7.25, 2.275, 0.825], h: 7 },
  'PIN-2': { pads: [['1', -1.27, 0, 1.9, 1.9, { hole: 1, round: true }], ['2', 1.27, 0, 1.9, 1.9, { hole: 1, round: true }]], body: [5, 2.5], court: [5.4, 2.9], h: 8 },
  // the kind that stands up, with a push button: PEC11R-4xxxF-Sxxxx. Its two lugs get round holes, because board makers want
  // slots to be at least twice as long as wide
  PEC11R: { pads: [['A', -2.5, 7.5, 1.8, 1.8, { hole: 1.05, round: true }], ['C', 0, 7.5, 1.8, 1.8, { hole: 1.05, round: true }], ['B', 2.5, 7.5, 1.8, 1.8, { hole: 1.05, round: true }],
    ['S1', -2.5, -7, 1.8, 1.8, { hole: 1.05, round: true }], ['S2', 2.5, -7, 1.8, 1.8, { hole: 1.05, round: true }], ['MP', -5.7, 0, 3.22, 3.22, { hole: 2.7, round: true }], ['MP', 5.7, 0, 3.22, 3.22, { hole: 2.7, round: true }]], body: [12.5, 13.4], court: [14.82, 17], h: 6.5, tall: true },
  HOLE: { pads: [['', 0, 0, 2.2, 2.2, { hole: 2.2, np: true }]], body: [2.2, 2.2], court: [4.2, 4.2], h: 0 },
};

// ---------------------------------------------------------------- choices
// The keys keep their size, the board and the screen grow with their number. pitch: from key to key, window: the hole above
// the screen, over: how far the outer windows reach
const KEYS = { normal: { pitch: [20.55, 20], window: 12.7 }, large: { pitch: [24.85, 24.85], window: 17 } };
// Screens that can be bought and that the controller can drive, the smallest first. w, h: the whole screen, active: the
// picture in it from the lower left corner, cable: the middle of its cable from the left, lamps: the resistor that sets their
// current, plug: pins of the cable. tail: its widest part from the left, from x0 to x1, how far below the screen that part ends,
// and the length of the whole cable. All seen from the front, with the cable hanging down.
const SCREENS = [
  { size: '4.3', name: 'CH430WQ12A-T (4.3 inch, 480 x 272)', px: [480, 272], w: 105.5, h: 67.2, active: [5.23, 9.16, 95.04, 53.86], cable: 28.75, tail: [18.5, 65.5, 20.7, 45.9], plug: 40, lamps: '10', limit: '3.3k', t: 3 },
  { size: '5', name: 'KD50G21-40NT-A1 (5 inch, 800 x 480, 40 pins)', px: [800, 480], w: 120.7, h: 75.8, active: [6.35, 7.69, 108, 64.8], cable: 36.41, tail: [26.2, 74.9, 26.9, 48.8], plug: 40, lamps: '5.1', limit: '3.3k', t: 3 },
  { size: '7', name: 'NHD-7.0-800480EF-ATXL# (7 inch, 800 x 480)', px: [800, 480], w: 165, h: 104, active: [3.9, 11.485, 153.84, 85.63], cable: 30.64, tail: [20.4, 95.3, 30.5, 71], plug: 40, lamps: '3.3', limit: '2k', t: 3.5 },
  { size: '8', name: 'GT080S0M-N11 / DM-TFT800-508 (8 inch, 800 x 600)', px: [800, 600], w: 183, h: 141, active: [10.5, 9.85, 162, 121.5], cable: 91.33, tail: [77, 106, 40, 80], plug: 50, lamps: '2', limit: '2k', t: 5.6 },
  { size: '10.1', name: 'E101GB-RW200-R (10.1 inch, 1024 x 600)', px: [1024, 600], w: 235, h: 143, active: [5.29, 8.86, 222.72, 125.28], cable: 118.55, tail: [97.7, 136, 27, 66.1], plug: 50, lamps: '0.82', limit: '1.2k', t: 6.45, lampWires: true },
];
const MIN = { cols: 3, rows: 2 }, MAX = { cols: 10, rows: 8, keys: 64 };
const DIALS = { none: 0, '2-sides': 2, '4-sides': 4, '6-sides': 6, '2-bottom': 2, '4-bottom': 4, '6-bottom': 6 };
/** The smallest screen whose picture reaches behind all keys, or nothing. */
function screenFor(cols, rows, keys = 'normal') {
  const { pitch, window: w } = KEYS[keys];
  return SCREENS.find((s) => (cols - 1) * pitch[0] + w + 0.6 <= s.active[2] && (rows - 1) * pitch[1] + w + 0.6 <= s.active[3]);
}
/** How many rows go with this many columns: at most 64 keys, and there has to be a screen for it. */
const mostRows = (cols, keys = 'normal') => { let r = Math.min(MAX.rows, Math.floor(MAX.keys / cols)); while (r >= MIN.rows && !screenFor(cols, r, keys)) r--; return r < MIN.rows ? 0 : r; };

/** The dials that a board with this screen has room for: six at the bottom take 152 mm, three at a side 69 mm. */
const dialsFor = (cols, rows, keys = 'normal') => { const S = screenFor(cols, rows, keys); return Object.keys(DIALS).filter((k) => !(k === '6-sides' && S.h < 75 || k === '6-bottom' && S.w < 160)); };
/** The free part of the picture beside the keys, in one direction. The keys stay in the middle, and each side gets a cutout when
 *  a useful one fits. low: everything goes to the lower side, next to the dials there. Returns {n, w, shift}. */
function spare(picture, n, pitch, window, low) {
  const free = picture - (n - 1) * pitch - window, bar = pitch - window, w = low ? free - 0.6 - bar : free / 2 - bar - 0.3;
  return w < 9 ? { n: 0, w: 0, shift: 0 } : low ? { n: 1, w, shift: free / 2 - 0.3 } : { n: 2, w, shift: 0 };
}

function options(o = {}) {
  const grid = o.grid || '5x3', dials = o.dials || '4-sides', keys = o.keys || 'normal';
  const leave = (Array.isArray(o.leave) ? o.leave : String(o.leave || '').split(',')).map((s) => s.trim()).filter(Boolean);
  for (const b of leave) if (!(b in BLOCKS)) throw new Error('Blocks to leave out: ' + Object.keys(BLOCKS).join(', '));
  const [cols, rows] = grid.split('x').map(Number);
  if (!(keys in KEYS)) throw new Error('Keys: ' + Object.keys(KEYS).join(', '));
  if (!(cols >= MIN.cols && cols <= MAX.cols && rows >= MIN.rows && rows <= mostRows(cols, keys))) throw new Error(`No screen fits ${grid} ${keys} keys. The most is 10x6 normal or 9x5 large keys, the least 3x2`);
  if (!(dials in DIALS)) throw new Error('Dials: ' + Object.keys(DIALS).join(', '));
  if (!dialsFor(cols, rows, keys).includes(dials)) throw new Error(`The board for ${grid} ${keys} keys is too small for six dials there`);
  return { grid, cols, rows, dials, keys, leave };
}

// ---------------------------------------------------------------- the board
// What the two boards have in common: where the screen is, and how far they reach above and below it.
const ABOVE = 9, BELOW = 7, BELOW_KEYS = 12;
// Blocks that a deck works without. Each has a box of its own on the board, and the firmware looks for it at power-on.
const BLOCKS = {
  battery: { title: 'Battery', box: 'BATTERY', about: 'Runs the deck without a cable: battery socket, gauge and the power button. The charger stays, because USB power goes through it', refs: ['J3', 'Q1', 'R35', 'U6', 'C11', 'U12', 'C25', 'S1'] },
  clock: { title: 'Clock', box: 'CLOCK', about: 'Keeps the time while the deck is off, so clock and date keys work without a computer', refs: ['U15', 'Y1', 'D8', 'C28'] },
  storage: { title: 'Picture storage', box: 'STORAGE', about: 'Off by default: the controller\'s own flash already holds about 24 MB of pictures, enough for most decks. Tick it for a micro SD card with room for many animated keys', refs: ['U2', 'R9', 'R10', 'R11', 'R12', 'R13', 'C4', 'C5'] },
  sensor: { title: 'Light and hand sensor', box: 'LIGHT + HAND', about: 'Brightness follows the room, and the screen wakes when a hand comes near. Needs a small opening in the front', refs: ['U16', 'C49', 'C50'] },
  climate: { title: 'Temperature and humidity', box: 'TEMP', about: 'For a key, and for Home Assistant', refs: ['U17', 'C51'] },
  buzz: { title: 'Key buzz', box: 'BUZZ', about: 'A click you can feel, from a small vibration motor on two wires', refs: ['U18', 'C52', 'C53', 'J7'] },
  status: { title: 'Status light', box: 'STATUS', about: 'Shows charging, and whether the deck is connected', refs: ['D7', 'R34'] },
  port: { title: 'I2C port', box: 'I2C PORT', about: 'A Qwiic or STEMMA QT socket for more sensors, plugged in without soldering', refs: ['J8'] },
};
function design(choice) {
  const opt = options(choice), { cols, rows } = opt, S = screenFor(cols, rows, opt.keys), many = S.plug === 50, fix = (v) => +v.toFixed(2);
  const px = 19.3, py = fix(Math.max(0.1, 75.9 - S.h)), PANEL = { ...S, x: px, y: py, active: [px + S.active[0], py + S.active[1], S.active[2], S.active[3]] };
  const sides = opt.dials.endsWith('sides'), bottom = opt.dials.endsWith('bottom'), band = sides ? 21.3 : 3, px1 = fix(px + S.w), top = fix(py + S.h + ABOVE), low = fix(py - BELOW_KEYS);
  const sx = fix(px + S.w * 0.62), sy = fix(top - 4.4);   // the sensors, in the free strip above the screen
  const antenna = { x0: px + 6.9, x1: px + 26.1, y0: fix(top - 6.1), y1: top + 1 };
  const button = { name: 'button', title: 'Button board', opt, screen: S, panel: PANEL, parts: [], nets: new Set(), planes: {}, antenna, keep: [{ x0: px - 0.6, y0: py - 0.6, x1: px1 + 0.6, y1: py + S.h + 0.6 }],
    board: { x0: fix(px - band), y0: bottom ? fix(low - 19.7) : low, x1: fix(px1 + band), y1: top, r: 2 } };
  // the screen's cable comes around the lower edge of the main board: there it has a notch, and nothing under the cable
  const [t0, t1, wide, length] = S.tail, bend = S.t > 4.5 ? 10 : 8, notch = fix(py + 0.5), mouth = fix(notch + length - bend - 6), lx = fix(px + t1 + 6.5);
  const main = { name: 'main', title: 'Main board', opt, screen: S, panel: PANEL, parts: [], nets: new Set(), planes: { GND: 'gnd', '3V3': 'v33' }, antenna, keys: [], dials: [], chips: [],
    board: { x0: px, y0: fix(py - BELOW), x1: px1, y1: top, r: 2 }, windows: [{ open: true, x: fix((px + t0 - 1.5 + lx + 3.5) / 2), y: fix((notch + py - BELOW - 2) / 2), w: fix(lx + 3.5 - (px + t0 - 1.5)), h: fix(notch - (py - BELOW - 2)), r: 0 }],
    tail: [[px + t0, notch, px + t1, fix(notch + wide - bend)], [px + S.cable - S.plug / 4 - 0.25, notch, px + S.cable + S.plug / 4 + 0.25, mouth]] };
  main.keep = [...main.tail.map(([x0, y0, x1, y1]) => ({ x0: x0 - 1.3, y0, x1: x1 + 1.3, y1: y1 + (y1 === mouth ? 0 : 1.5) })), { x0: lx - 3.2, y0: notch, x1: lx + 3.2, y1: py + 8 }, { x0: px1 - 19.5, y0: py + 40.5, x1: px1 - 9.5, y1: py + 49.5 }];   // the last one: the battery's plug
  const L = fix(px + 16.5), R = fix(px1 - 10.75);          // the controller and the power supply, at the left and the right of the main board
  const ym = fix(py + S.h / 2), y1 = ym - 13, y2 = ym + 13;      // the two dials at a side
  let on = button; const signals = [];
  const add = (ref, fp, value, at, pins, more = {}) => {
    const p = { ref, fp, value, x: at[0], y: at[1], rot: at[2] || 0, side: at[3] || 'B', pins, ...more };
    Object.values(pins).forEach((n) => n && on.nets.add(n));
    on.parts.push(p);
    return p;
  };

  // ---- keys
  const a = PANEL.active, { pitch, window: size } = KEYS[opt.keys];
  const mid = [+(a[0] + a[2] / 2).toFixed(2), +(a[1] + a[3] / 2).toFixed(2)], keys = [];
  // what is left of the picture beside and above the keys becomes panels for information. Bars as wide as those between the
  // keys stay around them, and a panel along more than five keys is split: that keeps the board stiff and leaves ways for
  // the wires. The panels above and below reach into the corners of the picture
  const side = spare(a[2], cols, pitch[0], size), over = spare(a[3], rows, pitch[1], size, bottom), kx = mid[0], ky = mid[1] + over.shift;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    keys.push({ n: r * cols + c + 1, x: +(kx + (c - (cols - 1) / 2) * pitch[0]).toFixed(3), y: +(ky - (r - (rows - 1) / 2) * pitch[1]).toFixed(3) });
  }
  const windows = keys.map((k) => ({ x: k.x, y: k.y, w: size, h: size, r: 1.75 }));
  const W = (cols - 1) * pitch[0] + size, H = (rows - 1) * pitch[1] + size, panels = [];
  const split = (n) => { let at = 0; return ({ 6: [3, 3], 7: [2, 3, 2], 8: [4, 4], 9: [3, 3, 3], 10: [3, 4, 3] }[n] || [n]).map((m) => [(at += m) - m, m]); };   // [first key, how many], the same from both ends
  const box = (x0, y0, x1, y1) => panels.push({ x: fix((x0 + x1) / 2), y: fix((y0 + y1) / 2), w: fix(x1 - x0), h: fix(y1 - y0), r: 1.75 });
  const y0 = over.n ? ky - H / 2 : a[1] + 0.3, y9 = over.n ? ky + H / 2 : a[1] + a[3] - 0.3;
  const upright = (x0, x1) => split(rows).forEach(([i, m]) => { const t = ky + H / 2 - i * pitch[1]; box(x0, i + m === rows ? y0 : t - (m - 1) * pitch[1] - size, x1, i ? t : y9); });
  const flat = (y0, y1) => split(cols).forEach(([i, m]) => { const l = kx - W / 2 + i * pitch[0]; box(i || !side.n ? l : left[0], y0, i + m < cols || !side.n ? l + (m - 1) * pitch[0] + size : right[1], y1); });
  const left = [a[0] + 0.3, a[0] + 0.3 + side.w], right = [a[0] + a[2] - 0.3 - side.w, a[0] + a[2] - 0.3], under = [a[1] + 0.3, a[1] + 0.3 + over.w], above = [a[1] + a[3] - 0.3 - over.w, a[1] + a[3] - 0.3];
  if (side.n) for (const s of [left, right]) upright(...s);
  if (over.n) for (const s of over.n === 2 ? [above, under] : [under]) flat(...s);
  windows.push(...panels);
  // four switches for each key, so that it works wherever it is pressed. They sit in the middle of the bars, the left one
  // above the middle, the right one below it, the upper one to the right and the lower one to the left: so the switches of
  // two neighbors share one bar without meeting
  let sw = 0;
  const half = [pitch[0] / 2, pitch[1] / 2], off = [4.1, 4.1];
  for (const k of keys) for (const [x, y, rot] of [[-half[0], off[1], 90], [half[0], -off[1], 90], [off[0], half[1], 0], [-off[0], -half[1], 0]]) {
    add(`SW${++sw}`, 'TS-1088', 'TS-1088-AR02016', [+(k.x + x).toFixed(3), +(k.y + y).toFixed(3), rot, 'T'], { 1: `KEY${k.n}`, 2: 'GND' }, { key: k.n });
  }

  // ---- dials
  const spots = { none: [], '2-sides': [[-1, ym], [1, ym]], '6-sides': [[-1, ym + 26], [-1, ym], [-1, ym - 26], [1, ym + 26], [1, ym], [1, ym - 26]], '4-sides': [[-1, y2], [-1, y1], [1, y2], [1, y1]], '2-bottom': [-1, 1], '4-bottom': [-1.5, -0.5, 0.5, 1.5], '6-bottom': [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5] }[opt.dials]
    .map((s) => Array.isArray(s) ? [fix(s[0] < 0 ? px - 10.65 : px1 + 10.65), fix(s[1])] : [+(mid[0] + s * 27).toFixed(2), +(low - 9.2).toFixed(2)]);
  const dials = spots.map(([x, y], i) => {
    const [a, b, push] = ['A', 'B', 'PUSH'].map((k) => `D${i + 1}_${k}`);
    add(`ENC${i + 1}`, 'PEC11R', 'PEC11R-4215F-S0024', [x, y, 0, 'T'], { A: a, B: b, C: 'GND', S1: push, S2: 'GND', MP: 'GND' });
    signals.push({ net: a, x, y }, { net: b, x, y }, { net: push, x, y });
    return { n: i + 1, x, y };
  });

  // ---- the ribbon to the main board: both ends look down, the ribbon goes around once
  const link = { 1: '3V3', 2: 'GND', 3: 'SCL', 4: 'GND', 5: 'SDA', 6: 'KEY_INT', 7: 'GND', 8: '3V3', MP: 'GND' };
  add('J6', 'FH12-8S-0.5SH', 'FH12-8S-0.5SH(55)', [lx, fix(py - 3.6), 0], link, { label: 'MAIN BOARD' });
  add('C26', 'C0603', '10uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'J6.8' });

  // ---- sensors, on the front above the screen: light and hand (0x39), temperature and humidity (0x44). Their own interrupt
  // pins stay free: the firmware asks them.
  add('U16', 'APDS-9960', 'APDS-9960', [sx, sy, 0, 'T'], { 1: 'SDA', 3: 'PROX_LED', 4: 'PROX_LED', 5: '3V3', 6: 'GND', 7: 'SCL', 8: '3V3' });
  add('C49', 'C0603', '1uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U16.8' });
  add('C50', 'C0603', '1uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U16.5' });
  add('U17', 'DFN-4-SHT', 'SHT40-AD1B', [fix(sx + 8), sy, 0, 'T'], { 1: 'SDA', 2: 'SCL', 3: '3V3', 4: 'GND' });
  add('C51', 'C0603', '100nF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U17.3' });

  // ---- key chips: as many as the signals need, each signal on the chip that is nearest
  for (const k of keys) signals.push({ net: `KEY${k.n}`, x: k.x, y: k.y });
  const at = (f, y) => [fix(px + S.w * f), fix(y), 90], places = [at(0.22, py - 5.6), at(0.72, top - 4.6), at(0.47, top - 4.6), at(0.86, py - 5.6), at(0.9, top - 4.6)];
  const count = Math.ceil(signals.length / 16);
  const chips = places.slice(0, count).map(([x, y, rot], i) => ({ ref: ['U3', 'U4', 'U9', 'U10', 'U11'][i], x, y, rot, addr: i, sig: [] }));
  // the pairs that are sure of their side first
  const far = (s) => { const d = chips.map((c) => Math.abs(c.x - s.x) + Math.abs(c.y - s.y) / 2).sort((a, b) => a - b); return (d[1] ?? 0) - d[0]; };
  for (const s of [...signals].sort((a, b) => far(b) - far(a))) {
    chips.filter((c) => c.sig.length < 16).sort((a, b) => Math.abs(a.x - s.x) + Math.abs(a.y - s.y) / 2 - Math.abs(b.x - s.x) - Math.abs(b.y - s.y) / 2)[0].sig.push(s);
  }
  for (const c of chips) {
    const p = { 1: 'KEY_INT', 2: c.addr & 2 ? '3V3' : 'GND', 3: c.addr & 4 ? '3V3' : 'GND', 12: 'GND', 21: c.addr & 1 ? '3V3' : 'GND', 22: 'SCL', 23: 'SDA', 24: '3V3' };
    // port pins in the order in which they face the keys: pins 4 to 11 go down one side, 13 to 20 up the other
    const pins = [4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 18, 19, 20];
    const inner = c.x < mid[0] ? -1 : 1;                              // on the back, pin 1 is at the right as seen from the front
    const height = (n) => n < 12 ? 12 - n : n - 13;
    const order = c.rot ? pins : pins.sort((a, b) => ((a < 12 ? -inner : inner) - (b < 12 ? -inner : inner)) || height(b) - height(a));
    c.sig.sort((a, b) => b.y - a.y || (a.x - b.x) * -inner).forEach((s, i) => { p[order[i]] = s.net; s.pin = order[i]; });
    add(c.ref, 'TSSOP-24', 'TCA9555PWR', [c.x, c.y, c.rot], p);
    add(`C${20 + c.addr}`, 'C0603', '100nF', near(), { 1: '3V3', 2: 'GND' }, { by: `${c.ref}.24` });
  }

  // ================================================================ the main board, behind the screen
  on = main;
  // ---- the controller. IO47 and IO48 work at 1.8 V on the WROOM-2: the key chips only pull KEY_INT down, which is fine
  // with the pull-up inside the controller, so it must not get one to 3.3 V. IO48 is free. The storage has all four data wires.
  const io = { 4: 'SD_D0', 5: 'DE', 6: 'SD_D3', 7: 'PCLK_U', 15: 'G6', 16: 'BACKLIGHT', 17: 'B6', 18: 'B5', 8: 'SDA', 19: 'USB_N', 20: 'USB_P', 3: 'VSYNC', 46: 'HSYNC', 9: 'SCL', 10: 'B7', 11: 'SD_D2', 12: 'SD_D1',
    13: 'G5', 14: 'B3', 21: 'G7', 47: 'KEY_INT', 45: 'G4', 0: 'G3', 38: 'B4', 39: 'G2', 40: 'R7', 41: 'R6', 42: 'R5', 44: 'SD_CMD', 43: 'SD_CLK', 2: 'R4', 1: 'R3' };
  const pinIo = { 4: 4, 5: 5, 6: 6, 7: 7, 8: 15, 9: 16, 10: 17, 11: 18, 12: 8, 13: 19, 14: 20, 15: 3, 16: 46, 17: 9, 18: 10, 19: 11, 20: 12, 21: 13, 22: 14, 23: 21, 24: 47, 25: 48, 26: 45, 27: 0, 31: 38, 32: 39, 33: 40, 34: 41, 35: 42, 36: 44, 37: 43, 38: 2, 39: 1 };
  const u1 = { 1: 'GND', 2: '3V3', 3: 'RESET', 40: 'GND', 41: 'GND' };
  for (const [p, g] of Object.entries(pinIo)) if (io[g]) u1[p] = io[g];
  add('U1', 'ESP32-S3-WROOM', 'ESP32-S3-WROOM-2-N32R16V', [L, +(top - 12.75).toFixed(2)], u1);
  add('C1', 'C0805', '22uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U1.2' });
  add('C2', 'C0603', '100nF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U1.2' });
  add('R1', 'R0603', '10k', near(), { 1: 'RESET', 2: '3V3' }, { by: 'U1.3' });
  add('C3', 'C0603', '1uF', near(), { 1: 'RESET', 2: 'GND' }, { by: 'U1.3' });
  add('R2', 'R0603', '10k', near(), { 1: 'G3', 2: '3V3' }, { by: 'U1.27' });
  add('R3', 'R0603', '10k', near(), { 1: 'G4', 2: 'GND' }, { by: 'U1.26' });
  add('R4', 'R0603', '10k', near(), { 1: 'HSYNC', 2: 'GND' }, { by: 'U1.16' });
  add('R5', 'R0603', '33', near(), { 1: 'PCLK_U', 2: 'PCLK' }, { by: 'U1.15' });
  add('R7', 'R0603', '4.7k', near(), { 1: 'SCL', 2: '3V3' }, { by: 'U1.17' });
  add('R8', 'R0603', '4.7k', near(), { 1: 'SDA', 2: '3V3' }, { by: 'U1.17' });

  // ---- storage
  // a micro SD card at the edge of the board: any size, from any shop. The card goes in from the edge
  add('U2', 'MSD-104031', '1040310811', [fix(px + 7), fix(py + 29), 90], { 1: 'SD_D2', 2: 'SD_D3', 3: 'SD_CMD', 4: '3V3', 5: 'SD_CLK', 6: 'GND', 7: 'SD_D0', 8: 'SD_D1', MP: 'GND' });
  [['SD_CMD', 3], ['SD_D0', 7], ['SD_D1', 8], ['SD_D2', 1], ['SD_D3', 2]].forEach(([n, p], i) => add(`R${9 + i}`, 'R0603', '10k', near(), { 1: n, 2: '3V3' }, { by: `U2.${p}` }));
  add('C4', 'C0603', '100nF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U2.4' });
  add('C5', 'C0603', '4.7uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U2.4' });

  // ---- screen
  // pins in the middle of the grid that the wires use: a wide wire only just fits between them
  const jx = +(Math.round((px + S.cable) * 10 - 0.5) / 10 + 0.05).toFixed(2), jy = fix(mouth + 3.75); let lcd;
  if (!many) {
    lcd = { 1: 'LED_K', 2: 'LED_A', 3: 'GND', 4: '3V3', 29: 'GND', 30: 'PCLK', 31: 'DISP', 32: 'HSYNC', 33: 'VSYNC', 34: 'DE', 36: 'GND', MP: 'GND' };
    for (const [base, c, low] of [[5, 'R', 3], [13, 'G', 2], [21, 'B', 3]]) for (let i = 0; i < 8; i++) lcd[base + i] = i < low ? 'GND' : c + i;
  } else {
    lcd = { 5: 'GND', 6: 'VCOM', 7: '3V3', 8: '3V3', 9: 'DE', 10: 'VSYNC', 11: 'HSYNC', 36: 'GND', 37: 'PCLK', 38: 'GND', 39: '3V3', 40: 'GND', 41: 'VGH', 42: 'VGL', 43: 'AVDD', 44: 'DISP', 46: 'VCOM', 47: 'GND', 48: 'GND', MP: 'GND' };
    if (!S.lampWires) Object.assign(lcd, { 1: 'LED_A', 2: 'LED_A', 3: 'LED_K', 4: 'LED_K' });
    for (const [base, c, low] of [[12, 'B', 3], [20, 'G', 2], [28, 'R', 3]]) for (let i = 0; i < 8; i++) lcd[base + i] = 7 - i < low ? 'GND' : c + (7 - i);
  }
  const J = many ? 50 : 40, V = many ? 7 : 4;
  // the cable is folded behind the screen. Seen from the back its pin 1 is at the right, so it meets the last pin of the socket
  const turned = { MP: 'GND' }, P = (n) => J + 1 - n; for (const [n, v] of Object.entries(lcd)) if (n !== 'MP') turned[P(+n)] = v;
  add('J2', `TE-2492111-${J}`, `${J / 10}-2492111-0`, [jx, jy, 0], turned, { label: 'SCREEN' });
  add('J5', 'FH12-8S-0.5SH', 'FH12-8S-0.5SH(55)', [lx, fix(py + 12.9), 0], link, { label: 'BUTTON BOARD' });
  if (S.lampWires) add('J4', 'PIN-2', 'Lamps of the screen', [fix(jx + 24), fix(jy + 11), 0], { 1: 'LED_A', 2: 'LED_K' }, { label: 'LAMPS' });
  add('C6', 'C0603', '1uF', near(), { 1: '3V3', 2: 'GND' }, { by: `J2.${P(V)}` });
  add('C7', 'C0603', '100nF', near(), { 1: '3V3', 2: 'GND' }, { by: `J2.${P(V)}` });
  add('R14', 'R0603', '10k', near(), { 1: 'DISP', 2: 'GND' }, { by: `J2.${P(many ? 44 : 31)}` });

  // ---- USB, charger, gauge, 3.3 V
  add('J1', 'USB4145', 'USB4145-03-0230-C', [R, fix(py - 3.4), 180], { A1: 'GND', A4: 'VBUS', A5: 'CC1', A6: 'USB_P', A7: 'USB_N', A9: 'VBUS', A12: 'GND', B1: 'GND', B4: 'VBUS', B5: 'CC2', B6: 'USB_P', B7: 'USB_N', B9: 'VBUS', B12: 'GND', S: 'GND' }, { label: 'USB' });
  add('D1', 'SOT-23-6', 'USBLC6-2SC6', [R, fix(py + 3.6), 180], { 1: 'USB_N', 2: 'GND', 3: 'USB_P', 4: 'USB_P', 5: 'VBUS', 6: 'USB_N' });
  add('R15', 'R0603', '5.1k', near(), { 1: 'CC1', 2: 'GND' }, { by: 'J1.A5' });
  add('R16', 'R0603', '5.1k', near(), { 1: 'CC2', 2: 'GND' }, { by: 'J1.B5' });
  add('U5', 'VQFN-16', 'BQ24075RGTR', [fix(R + 5.3), fix(py + 12), 180], { 1: 'TS', 2: 'VBAT', 3: 'VBAT', 4: 'GND', 5: 'GND', 6: 'VSYS', 7: 'USB_OK', 8: 'GND', 9: 'CHARGING', 10: 'VSYS', 11: 'VSYS', 12: 'ILIM', 13: 'VBUS', 15: 'SYSOFF', 16: 'ISET', 17: 'GND' });
  // four more pins for slow signals. Its own pull-ups serve the two outputs of the charger
  add('U14', 'SOIC-8', 'PCA9536DR', [fix(R - 8.5), fix(py + 11), 0], { 1: 'CHARGING', 2: 'USB_OK', 3: 'DISP', 4: 'GND', 5: 'STATUS', 6: 'SCL', 7: 'SDA', 8: '3V3' });
  // the status light, on its fourth pin, which pulls it down
  add('D7', 'LED0603', 'LTST-C191KGKT', [fix(px1 - 34), fix(top - 3.5), 0], { 1: 'STATUS', 2: 'STATUS_A' });
  add('R34', 'R0603', '1k', near(), { 1: 'STATUS_A', 2: '3V3' }, { by: 'D7.2' });
  // a socket for more I2C sensors: Qwiic and STEMMA QT have this order
  add('J8', 'SM04B-SRSS-TB', 'SM04B-SRSS-TB', [fix(px1 - 48), fix(top - 3.6), 180], { 1: 'GND', 2: '3V3', 3: 'SDA', 4: 'SCL', MP: 'GND' });
  // the key buzz (0x5A): it drives a coin motor or a linear one on the two wires. EN stays on: the chip sleeps by itself
  add('U18', 'TSSOP-10', 'DRV2605LDGSR', [fix(px1 - 40), fix(py + 30), 0], { 1: 'BUZZ_REG', 2: 'SCL', 3: 'SDA', 4: 'GND', 5: '3V3', 6: '3V3', 7: 'MOTOR_P', 8: 'GND', 9: 'MOTOR_N', 10: '3V3' });
  add('C52', 'C0603', '1uF', near(), { 1: 'BUZZ_REG', 2: 'GND' }, { by: 'U18.1' });
  add('C53', 'C0603', '1uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U18.10' });
  add('J7', 'PIN-2', 'Vibration motor', [fix(px1 - 40), fix(py + 36.5), 0], { 1: 'MOTOR_P', 2: 'MOTOR_N' }, { label: 'MOTOR' });
  add('C27', 'C0603', '100nF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U14.8' });
  add('C8', 'C0603', '4.7uF', near(), { 1: 'VBUS', 2: 'GND' }, { by: 'U5.13' });
  add('C9', 'C0603', '10uF', near(), { 1: 'VSYS', 2: 'GND' }, { by: 'U5.10' });
  add('C10', 'C0603', '10uF', near(), { 1: 'VBAT', 2: 'GND' }, { by: 'U5.2' });
  add('R17', 'R0603', '1.8k', near(), { 1: 'ISET', 2: 'GND' }, { by: 'U5.16' });
  add('R18', 'R0603', S.limit, near(), { 1: 'ILIM', 2: 'GND' }, { by: 'U5.12' });
  add('R19', 'R0603', '10k', near(), { 1: 'TS', 2: 'GND' }, { by: 'U5.1' });
  add('U6', 'TDFN-8', 'MAX17048G+T10', [fix(px1 - 15), fix(py + 34), 0], { 1: 'GND', 2: 'VBAT', 3: 'VBAT', 4: 'GND', 6: 'GND', 7: 'SCL', 8: 'SDA', 9: 'GND' });
  add('C11', 'C0603', '100nF', near(), { 1: 'VBAT', 2: 'GND' }, { by: 'U6.3' });
  // the clock: runs from 3.3 V, and from the battery when the deck is off. Its own crystal is inside. Alarm and clock pins unused
  // the clock: a common, cheap chip and its crystal right next to it. It runs from 3.3 V, or from the battery when that is
  // higher or the deck is off: the two diodes pick the higher one
  add('U15', 'MSOP-8', 'BM8563EMA', [fix(px1 - 27), fix(py + 44), 0], { 1: 'RTC_XI', 2: 'RTC_XO', 4: 'GND', 5: 'SDA', 6: 'SCL', 8: 'RTC_VDD' });
  add('Y1', 'XTAL-3215', 'ABS07-32.768KHZ-T', [fix(px1 - 27), fix(py + 47.6), 0], { 1: 'RTC_XI', 2: 'RTC_XO' });
  add('D8', 'SOT-23-C', 'BAT54C', near(), { 1: '3V3', 2: 'VBAT', 3: 'RTC_VDD' }, { by: 'U15.8' });
  add('C28', 'C0603', '100nF', near(), { 1: 'RTC_VDD', 2: 'GND' }, { by: 'U15.8' });
  add('U7', 'VSON-14', 'TPS63020DSJR', [fix(R - 0.8), fix(py + 21.5), 0], { 1: 'VSYS', 2: 'GND', 3: 'FB33', 4: '3V3', 5: '3V3', 6: 'L1B', 7: 'L1B', 8: 'L1A', 9: 'L1A', 10: 'VSYS', 11: 'VSYS', 12: 'VSYS', 13: 'GND', 14: 'RESET', 15: 'GND' });
  add('L1', 'L4x4', '1.5uH', [fix(R - 6.9), fix(py + 21.5), 270], { 1: 'L1A', 2: 'L1B' });
  add('C12', 'C0603', '10uF', near(), { 1: 'VSYS', 2: 'GND' }, { by: 'U7.10' });
  add('C13', 'C0603', '10uF', near(), { 1: 'VSYS', 2: 'GND' }, { by: 'U7.11' });
  add('C14', 'C0603', '100nF', near(), { 1: 'VSYS', 2: 'GND' }, { by: 'U7.1' });
  add('C15', 'C0805', '22uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U7.4' });
  add('C16', 'C0805', '22uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U7.5' });
  add('C17', 'C0805', '22uF', near(), { 1: '3V3', 2: 'GND' }, { by: 'U7.5' });
  add('R20', 'R0603', '1M', near(), { 1: '3V3', 2: 'FB33' }, { by: 'U7.3' });
  add('R21', 'R0603', '180k', near(), { 1: 'FB33', 2: 'GND' }, { by: 'U7.3' });
  add('J3', 'S2B-PH-SM4-TB', 'S2B-PH-SM4-TB', [fix(px1 - 5.4), fix(py + 45), 270], { 1: 'BAT_IN', 2: 'GND', MP: 'GND' });
  // a battery wired the wrong way round: this transistor stays off. The right way round it is fully on, for charging too
  add('Q1', 'SOT-23-P', 'DMG2305UX-7', near(), { 1: 'BAT_G', 2: 'VBAT', 3: 'BAT_IN' }, { by: 'J3.1' });
  add('R35', 'R0603', '10k', near(), { 1: 'BAT_G', 2: 'GND' }, { by: 'Q1.1' });
  // the button for battery use: one press switches on, the next one off. Until the first press the battery stays off.
  add('S1', 'PTS645V', 'PTS645VL58-2LFS', [fix(px1 - 23.75), fix(top - 2.9), 0], { 1: 'POWER', 2: 'GND', MP: 'GND' }, { label: 'POWER' });
  add('U12', 'SOT-23-6', 'MAX16054AZT+T', [fix(px1 - 5), fix(py + 34), 0], { 1: 'POWER', 2: 'GND', 3: 'GND', 4: 'SYSOFF', 6: 'VBAT' });
  add('C25', 'C0603', '100nF', near(), { 1: 'VBAT', 2: 'GND' }, { by: 'U12.6' });

  // ---- backlight, next to the lamps' pins
  const bx = fix(jx + 4), by = fix(jy + 11);
  add('U8', 'SOT-23-6', 'AP3032KTR-G1', [bx, by, 90], { 1: 'BL_SW', 2: 'GND', 3: 'LED_K', 4: 'BACKLIGHT', 5: 'LED_A', 6: 'VSYS' });
  add('L2', 'L4x4', '10uH', [fix(bx + 6.6), by, 180], { 1: 'BL_SW', 2: 'VSYS' });
  add('D2', 'SOD-123', 'B5819W', near(), { 1: 'LED_A', 2: 'BL_SW' }, { by: 'U8.1' });
  add('C18', 'C0603', '10uF', near(), { 1: 'VSYS', 2: 'GND' }, { by: 'U8.6' });
  add('C19', 'C0805', '1uF 50V', near(), { 1: 'LED_A', 2: 'GND' }, { by: 'U8.5' });
  add('R22', 'R0603', S.lamps, near(), { 1: 'LED_K', 2: 'GND' }, { by: 'U8.3' });
  add('R23', 'R0603', '100k', near(), { 1: 'BACKLIGHT', 2: 'GND' }, { by: 'U8.4' });

  if (many) bias(add, fix(jx + 30), jy);

  add('S2', 'TS-1088', 'TS-1088-AR02016', [fix(px + 8.5), fix(py + 14), 0], { 1: 'RESET', 2: 'GND' }, { label: 'RESET' });
  add('S3', 'TS-1088', 'TS-1088-AR02016', [fix(px + 8.5), fix(py + 6), 0], { 1: 'G3', 2: 'GND' }, { label: 'BOOT' });

  // ---- screws: four go through both boards, the others hold the button board alone
  const four = [[px + 3.2, top - 3.2], [px1 - 3.2, top - 3.2], [px + 3.2, py - 3.6], [px1 - 3.2, py - 3.6]], b = button.board;
  const own = sides || bottom ? [[b.x0 + 3, b.y0 + 3], [b.x1 - 3, b.y0 + 3], ...(sides ? [[b.x0 + 3, b.y1 - 3], [b.x1 - 3, b.y1 - 3]] : [])] : [];
  for (const [d, list] of [[button, [...four, ...own]], [main, four]]) { on = d; list.forEach(([x, y], i) => add(`H${i + 1}`, 'HOLE', 'M2', [fix(x), fix(y), 0, 'T'], {})); }

  Object.assign(button, { keys, windows, panels, dials, size, pitch, chips });
  for (const [k, b] of Object.entries(BLOCKS)) for (const p of [...button.parts, ...main.parts]) if (b.refs.includes(p.ref)) { p.block = k; if (opt.leave.includes(k)) p.skip = true; }
  for (const d of [button, main]) { d.nets = [...d.nets].sort(); place(d); }
  const all = { parts: [...button.parts, ...main.parts], opt, screen: S, panel: PANEL, keys, panels, dials, chips, size, button, main, boards: [button, main] };
  all.firmware = firmware(all);
  return all;
}
const near = () => [0, 0, 0, 'B', true];

/** The voltages of the 8 and 10.1 inch screens: 10 V, 20.8 V, -7.8 V and about 3.6 V, all from one chip (TPS65150). */
function bias(add, x, y) {
  const U = (n) => ({ by: `U13.${n}` }), put = (ref, fp, v, a, b, n) => add(ref, fp, v, near(), { 1: a, 2: b }, U(n));
  add('U13', 'HTSSOP-24', 'TPS65150PWPR', [x, y, 0], { 1: 'FB_A', 2: 'DLY1', 3: 'DLY2', 4: 'VSYS', 5: 'BIAS_SW', 6: 'BIAS_SW', 7: 'GND', 8: 'GND', 9: 'AVDD', 10: 'VCOM', 11: 'VCOM_IN', 12: 'FB_P', 13: 'VSYS', 14: 'ADJ', 15: 'VGH', 16: 'CPI', 17: 'DRV_P', 18: 'DRV_N', 19: 'GND', 20: 'REF', 21: 'FB_N', 22: 'COMP', 24: 'FDLY', 25: 'GND' });
  add('L3', 'L4x4', '4.7uH', [+(x + 9).toFixed(2), +(y + 0.6).toFixed(2), 90], { 1: 'VSYS', 2: 'BIAS_SW' });
  add('D3', 'SOD-123', 'B5819W', near(), { 1: 'AVDD', 2: 'BIAS_SW' }, U(5));
  put('C30', 'C0805', '22uF', 'VSYS', 'GND', 4); put('C31', 'C0805', '22uF 25V', 'AVDD', 'GND', 9); put('C32', 'C0603', '1uF 25V', 'AVDD', 'GND', 9);
  put('R24', 'R0603', '430k', 'AVDD', 'FB_A', 1); put('R25', 'R0603', '56k', 'FB_A', 'GND', 1); put('C33', 'C0603', '47pF', 'AVDD', 'FB_A', 1);
  put('C35', 'C0603', '10nF', 'DLY1', 'GND', 2); put('C36', 'C0603', '10nF', 'DLY2', 'GND', 3);
  put('R26', 'R0603', '33k', 'COMP', 'COMP_C', 22); put('C34', 'C0603', '470pF', 'COMP_C', 'GND', 22);
  put('C37', 'C0603', '100nF', 'FDLY', 'VSYS', 24); put('C38', 'C0603', '220nF', 'REF', 'GND', 20); put('C39', 'C0603', '22pF', 'ADJ', 'GND', 14);
  // minus 7.8 V
  put('C40', 'C0603', '330nF 25V', 'DRV_N', 'PUMP_N', 18); add('D4', 'SOT-23', 'BAT54S', near(), { 1: 'VGL', 2: 'GND', 3: 'PUMP_N' }, U(18));
  put('C41', 'C0603', '330nF 25V', 'VGL', 'GND', 18); put('R27', 'R0603', '360k', 'VGL', 'FB_N', 21); put('R28', 'R0603', '56k', 'FB_N', 'REF', 21);
  // 20.8 V, in two steps
  put('C42', 'C0603', '330nF 25V', 'DRV_P', 'PUMP_1', 17); put('C44', 'C0603', '330nF 50V', 'DRV_P', 'PUMP_3', 17);
  add('D5', 'SOT-23', 'BAT54S', near(), { 1: 'AVDD', 2: 'PUMP_2', 3: 'PUMP_1' }, U(17)); add('D6', 'SOT-23', 'BAT54S', near(), { 1: 'PUMP_2', 2: 'CPI', 3: 'PUMP_3' }, U(16));
  put('C43', 'C0603', '330nF 50V', 'PUMP_2', 'GND', 17); put('C45', 'C0603', '330nF 50V', 'CPI', 'GND', 16); put('C46', 'C0603', '100nF 50V', 'VGH', 'GND', 15);
  put('R29', 'R0603', '1M', 'CPI', 'FB_P', 12); put('R30', 'R0603', '62k', 'FB_P', 'GND', 12);
  // about 3.6 V, set by hand until the picture does not flicker
  add('RV1', 'TC33X', 'TC33X-2-503E', near(), { 1: 'VCOM_HI', 2: 'VCOM_IN', 3: 'VCOM_LO' }, { ...U(11), label: 'VCOM' });
  put('R31', 'R0603', '150k', 'AVDD', 'VCOM_HI', 11); put('R32', 'R0603', '82k', 'VCOM_LO', 'GND', 11); put('C47', 'C0603', '1nF', 'VCOM_IN', 'GND', 11); put('C48', 'C0603', '1uF 25V', 'VCOM', 'GND', 10);
}

// ---------------------------------------------------------------- geometry
/** A point of a footprint (y down, from above) on the board. */
function onBoard(p, x, y) {
  let a = p.side === 'B' ? -x : x, b = -y;
  const t = ((p.rot % 360) + 360) % 360;
  if (t === 90) [a, b] = [-b, a]; else if (t === 180) [a, b] = [-a, -b]; else if (t === 270) [a, b] = [b, -a];
  return [+(p.x + a).toFixed(4), +(p.y + b).toFixed(4)];
}
const turned = (p) => ((p.rot % 180) + 180) % 180 === 90;
function pads(p) {
  return FP[p.fp].pads.map(([name, x, y, w, h, e = {}]) => {
    const [X, Y] = onBoard(p, x, y), t = turned(p), hole = Array.isArray(e.hole) ? (t ? [e.hole[1], e.hole[0]] : e.hole) : e.hole ? [e.hole, e.hole] : null;
    return { ref: p.ref, name, net: p.pins[name] || '', x: X, y: Y, w: t ? h : w, h: t ? w : h, hole, np: !!e.np, round: !!e.round || !!e.np, layer: e.hole ? 'TB' : p.side };
  });
}
function court(p, gap = 0) {
  const [w, h, cx = 0, cy = 0] = FP[p.fp].court, [X, Y] = onBoard(p, cx, cy), t = turned(p);
  const a = (t ? h : w) / 2 + gap, b = (t ? w : h) / 2 + gap;
  return { x0: X - a, y0: Y - b, x1: X + a, y1: Y + b };
}
const hit = (a, b) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6;

// steps of 0.25 mm around a point, the nearest first
const RINGS = [];
for (let i = -110; i <= 110; i++) for (let j = -110; j <= 110; j++) RINGS.push([i / 4, j / 4, Math.hypot(i, j) / 4]);
RINGS.sort((a, b) => a[2] - b[2]);

// nets that must not meet ground at the tip of a soldering iron
const SUPPLY = new Set(['VBUS', 'VSYS', 'VBAT', 'BAT_IN', '3V3', 'LED_A', 'AVDD', 'VGH', 'VGL', 'CPI', 'PUMP_2']);
// parts that only work close to their chip: capacitors, coils and diodes of the power supplies
const close = (p) => /^[CD]/.test(p.ref) && /^U(5|7|8|13)\./.test(p.by);

// parts that set a voltage: their middle picks up noise, so they follow right after
const exact = (p) => p.ref !== 'RV1' && Object.values(p.pins).some((n) => /^FB_|^FB33|^COMP/.test(n));

/** Puts every small part next to the pin it serves, with as much room around it as the board has. */
function place(d) {
  for (const gap of [1.2, 1, 0.8, 0.65, 0.5, 0.4, 0.3]) if (spread(d, gap)) { d.gap = gap; return; }
  throw new Error(`No room for ${d.stuck}`);
}
function spread(d, gap) {
  const { board, antenna } = d;
  const fixed = d.parts.filter((p) => !p.by), free = d.parts.filter((p) => p.by).sort((a, b) => 2 * close(b) + exact(b) - 2 * close(a) - exact(a)), used = [], metal = [];
  const keep = (p) => { const c = court(p); used.push({ c, close: !!p.by && close(p) }); for (const q of pads(p)) if (q.net === 'GND' || SUPPLY.has(q.net)) metal.push(q); };
  for (const p of fixed) {
    if (p.side === 'B') keep(p);
    else if (p.fp === 'HOLE') used.push({ c: court(p, 0.1), close: true });
    else for (const q of pads(p)) if (q.hole) used.push({ c: { x0: q.x - q.w / 2 - 0.35, y0: q.y - q.h / 2 - 0.35, x1: q.x + q.w / 2 + 0.35, y1: q.y + q.h / 2 + 0.35 }, close: true });
  }
  const pinAt = (by) => { const [ref, n] = by.split('.'), p = d.parts.find((q) => q.ref === ref); return pads(p).find((q) => q.name === n); };
  const apart = Math.min(0.8, gap);                    // supply against ground
  for (const p of free) {
    const t = pinAt(p.by), near = close(p), want = near ? Math.min(0.45, gap) : exact(p) ? Math.min(0.7, gap) : gap, most = near ? 12 : 24; let best = null;
    const area = used.filter((u) => u.c.x0 < t.x + most + 6 && u.c.x1 > t.x - most - 6 && u.c.y0 < t.y + most + 6 && u.c.y1 > t.y - most - 6), iron = metal.filter((q) => Math.hypot(q.x - t.x, q.y - t.y) < most + 8);
    // the part in its four turns around 0, 0
    const X = Math.round(t.x * 4) / 4, Y = Math.round(t.y * 4) / 4, g = want, g2 = Math.min(0.45, want), turns = [0, 90, 180, 270].map((rot) => {
      Object.assign(p, { x: 0, y: 0, rot }); const mine = pads(p), own = mine.find((q) => q.net === t.net) || mine[0];
      return { rot, c: court(p), own, other: mine.find((q) => q !== own), iron: mine.filter((q) => q.net === 'GND' || SUPPLY.has(q.net)) };
    });
    for (const [i, j, far] of RINGS) {
      if (far > most || best && far > best.cost + 1.3) break;
      const x = X + i, y = Y + j;
      for (const { rot, c, own, other, iron: mine } of turns) {
        const cost = Math.hypot(own.x + x - t.x, own.y + y - t.y) + 0.15 * Math.hypot(other.x + x - t.x, other.y + y - t.y);
        if (best && cost >= best.cost) continue;
        const x0 = c.x0 + x, x1 = c.x1 + x, y0 = c.y0 + y, y1 = c.y1 + y;
        if (x0 < board.x0 + 0.5 || x1 > board.x1 - 0.5 || y0 < board.y0 + 0.5 || y1 > board.y1 - 0.5) continue;
        if (d.keep.some((k) => x0 < k.x1 && x1 > k.x0 && y0 < k.y1 && y1 > k.y0) || x0 < antenna.x1 && x1 > antenna.x0 && y0 < antenna.y1 && y1 > antenna.y0) continue;
        if (area.some((u) => { const e = u.close || near ? g2 : g; return x0 < u.c.x1 + e && u.c.x0 < x1 + e && y0 < u.c.y1 + e && u.c.y0 < y1 + e; })) continue;
        if (mine.some((q) => iron.some((o) => (q.net === 'GND') !== (o.net === 'GND') && Math.hypot(Math.max(0, Math.abs(q.x + x - o.x) - (q.w + o.w) / 2), Math.max(0, Math.abs(q.y + y - o.y) - (q.h + o.h) / 2)) < apart))) continue;
        best = { cost, x, y, rot };
      }
    }
    if (!best) { d.stuck = `${p.ref} at ${p.by}, gap ${gap}`; return false; }
    Object.assign(p, { x: best.x, y: best.y, rot: best.rot });
    keep(p);
  }
  return true;
}

/** What the firmware has to know about this board. */
function firmware(d) {
  const at = {};
  for (const c of d.chips) for (const s of c.sig) at[s.net] = { chip: 0x20 + c.addr, bit: s.pin < 12 ? s.pin - 4 : s.pin - 13 + 8 };
  const px = d.screen.px[0] / d.panel.active[2], a = d.panel.active, top = a[1] + a[3];
  const k0 = d.keys[0], k1 = d.keys[d.keys.length - 1], side = Math.round((d.size + 0.8) * px);
  return {
    screen: { inches: +d.screen.size, width: d.screen.px[0], height: d.screen.px[1], pins: d.screen.plug },
    columns: d.opt.cols, rows: d.opt.rows, chips: d.chips.map((c) => 0x20 + c.addr),
    keys: d.keys.map((k) => at[`KEY${k.n}`]),
    dials: d.dials.map((e) => ({ a: at[`D${e.n}_A`], b: at[`D${e.n}_B`], push: at[`D${e.n}_PUSH`] })),
    keysChanged: 47, charging: { chip: 0x41, bit: 0 }, usb: { chip: 0x41, bit: 1 }, screenOn: { chip: 0x41, bit: 2 },
    storage: { clock: 43, command: 44, data: [4, 12, 11, 6] },
    // the cutouts for information, in pixels: left, top, width, height
    panels: d.panels.map((k) => [(k.x - k.w / 2 - a[0]) * px, (top - k.y - k.h / 2) * px, k.w * px, k.h * px].map(Math.round)),
    // center of the first key, first to last key, size of a key, in pixels
    layout: [(k0.x - a[0]) * px, (top - k0.y) * px, (k1.x - k0.x) * px, (k0.y - k1.y) * px, side, side].map(Math.round),
  };
}

module.exports = { BLOCKS, KEYS, SCREENS, screenFor, design, options, pads, court, hit, onBoard, FP, MIN, MAX, mostRows, DIALS, dialsFor };

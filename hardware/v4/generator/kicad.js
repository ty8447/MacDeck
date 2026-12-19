// The design as a KiCad project (made for KiCad 9 and newer): circuit, board, rules and an own library for both.
'use strict';
const { pads, FP } = require('./design');
const { RULES } = require('./route');
const { outline, holes, ring, marks } = require('./out');

const LIB = 'MacDeck', f = (v) => String(+(+v).toFixed(4) || 0), q = (s) => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
/** The same thing always gets the same id, so a board that is made again shows only real changes. */
function id(s) {
  let h = ''; for (let k = 0; k < 4; k++) { let n = 2166136261 ^ (k * 0x9e3779b1); for (const c of s) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0; n ^= n >>> 15; n = Math.imul(n, 2246822519); n ^= n >>> 13; h += (n >>> 0).toString(16).padStart(8, '0'); }
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`;
}
const uuid = (s) => `(uuid "${id(s)}")`, font = (h, w, more = '') => `(effects (font (size ${f(h)} ${f(h)})${w ? ` (thickness ${f(w)})` : ''})${more})`;

// the 3D models that come with KiCad: file, turn. The other parts are drawn as outlines only.
const MODEL = {
  R0603: ['Resistor_SMD.3dshapes/R_0603_1608Metric'], C0603: ['Capacitor_SMD.3dshapes/C_0603_1608Metric'], C0805: ['Capacitor_SMD.3dshapes/C_0805_2012Metric'], 'SOD-123': ['Diode_SMD.3dshapes/D_SOD-123'],
  L4x4: ['Inductor_SMD.3dshapes/L_Changjiang_FNR4020S'], 'TS-1088': ['Button_Switch_SMD.3dshapes/SW_SPST_TS-1088-xR020'], 'SOT-23-6': ['Package_TO_SOT_SMD.3dshapes/SOT-23-6', 90], 'TSSOP-24': ['Package_SO.3dshapes/TSSOP-24_4.4x7.8mm_P0.65mm'], 'SOIC-8': ['Package_SO.3dshapes/SOIC-8_3.9x4.9mm_P1.27mm'],
  'TSSOP-10': ['Package_SO.3dshapes/TSSOP-10_3x3mm_P0.5mm'], 'SM04B-SRSS-TB': ['Connector_JST.3dshapes/JST_SH_SM04B-SRSS-TB_1x04-1MP_P1.00mm_Horizontal'], LED0603: ['LED_SMD.3dshapes/LED_0603_1608Metric'],
  'TDFN-8': ['Package_DFN_QFN.3dshapes/DFN-8-1EP_2x2mm_P0.5mm_EP0.6x1.2mm'], 'ESP32-S3-WROOM': ['RF_Module.3dshapes/ESP32-S3-WROOM-2'], 'FH12-8S-0.5SH': ['Connector_FFC-FPC.3dshapes/Hirose_FH12-8S-0.5SH_1x08-1MP_P0.50mm_Horizontal'], PTS645V: ['Button_Switch_THT.3dshapes/SW_Tactile_SPST_Angled_PTS645Vx58-2LFS'],
  'VQFN-16': ['Package_DFN_QFN.3dshapes/QFN-16-1EP_3x3mm_P0.5mm_EP1.7x1.7mm'], 'VSON-14': ['Package_DFN_QFN.3dshapes/DFN-14-1EP_3x4mm_P0.5mm_EP1.7x3.3mm', 90],
  'HTSSOP-24': ['Package_SO.3dshapes/HTSSOP-24-1EP_4.4x7.8mm_P0.65mm_EP3.4x7.8mm_Mask2.4x4.68mm'], 'SOT-23': ['Package_TO_SOT_SMD.3dshapes/SOT-23'], 'SOT-23-P': ['Package_TO_SOT_SMD.3dshapes/SOT-23'], 'SOT-23-C': ['Package_TO_SOT_SMD.3dshapes/SOT-23'], 'MSOP-8': ['Package_SO.3dshapes/MSOP-8_3x3mm_P0.65mm'], 'XTAL-3215': ['Crystal.3dshapes/Crystal_SMD_3215-2Pin_3.2x1.5mm'], 'MSD-104031': ['Connector_Card.3dshapes/microSD_HC_Molex_104031-0811'], 'PIN-2': ['Connector_PinHeader_2.54mm.3dshapes/PinHeader_1x02_P2.54mm_Vertical', 270, -1.27],
};

module.exports = function kicad(d, w, s) {
  const NAME = `MacDeck-${d.name}`, ROOT = id('sheet' + d.name), out = {}, inner = Object.keys(d.planes);
  let pw = 0;
  const pinName = {}; for (const i of s.items) if (i.t === 'part') for (const p of i.pins) pinName[i.p.ref + '.' + p.q] = p.plain ? '' : p.name;
  // KiCad puts the sheet in front of names that are only known on it, and has a name for pins without a wire
  const net = (n) => n === 'GND' || n === '3V3' ? n : '/' + n;
  const padNet = (ref, n) => { const p = d.parts.find((k) => k.ref === ref), v = p.pins[n]; if (v) return net(v); const t = pinName[ref + '.' + n]; return t === undefined ? '' : `unconnected-(${ref}-${t ? t.replace(/\//g, '{slash}') + '-' : ''}Pad${n})`; };

  // ---------------------------------------------------------------- part outlines
  const attr = (p, more = '') => p.fp === 'HOLE' ? '(attr exclude_from_pos_files exclude_from_bom' + more + ')' : `(attr ${FP[p.fp].pads.some((k) => k[5] && k[5].hole && !k[5].np) && /^(PEC11R|PTS645V|PIN-2)$/.test(p.fp) ? 'through_hole' : 'smd'}${more})`;
  function outlineOf(p, where) {                                  // where: null for the library, else the place on the board
    const back = where && p.side === 'B', L = (t) => (back ? 'B.' : 'F.') + t, turn = where ? (((back ? p.rot + 180 : p.rot) % 360) + 360) % 360 : 0, my = back ? -1 : 1, key = where ? p.ref : p.fp, o = [];
    const X = (x) => f(x + 60), Y = (y) => f(140 - y);
    o.push(where ? `(footprint "${LIB}:${p.fp}" (layer "${L('Cu')}") ${uuid('fp' + key)} (at ${X(p.x)} ${Y(p.y)}${turn ? ' ' + turn : ''})` : `(footprint "${p.fp}" (version 20241229) (generator "mac_deck") (layer "F.Cu")`);
    const mark = where && where.find((m) => m.text === p.ref); let rx = 0, ry = 0;
    if (mark) { const a = turn * Math.PI / 180, x = mark.x - p.x, y = p.y - mark.y; rx = x * Math.cos(a) - y * Math.sin(a); ry = x * Math.sin(a) + y * Math.cos(a); }
    const mirror = back ? ' (justify mirror)' : '';
    o.push(`(property "Reference" "${where ? p.ref : 'REF**'}" (at ${f(rx)} ${f(ry)} ${where && !mark ? turn : 0}) ${mark || !where ? '' : '(unlocked yes) '}(layer "${mark ? L('SilkS') : L('Fab')}") ${uuid('r' + key)} ${font(1, 0.15, mirror)})`);
    o.push(`(property "Value" ${q(where ? p.value : p.fp)} (at 0 0 ${turn}) (layer "${L('Fab')}") (hide yes) ${uuid('v' + key)} ${font(1, 0.15, mirror)})`);
    if (where && p.fp !== 'HOLE') o.push(`(path "/${id('sym' + p.ref)}") (sheetname "/") (sheetfile "${NAME}.kicad_sch")`);
    o.push(attr(p, where ? (p.fp === 'HOLE' ? ' board_only' : p.skip ? ' dnp' : '') : ''));
    const box = ([bw, bh, cx = 0, cy = 0], layer, wd) => o.push(`(fp_rect (start ${f(cx - bw / 2)} ${f(my * (cy - bh / 2))}) (end ${f(cx + bw / 2)} ${f(my * (cy + bh / 2))}) (stroke (width ${wd}) (type solid)) (fill no) (layer "${L(layer)}") ${uuid(layer + key)})`);
    box(FP[p.fp].court, 'CrtYd', 0.05); box(FP[p.fp].body, 'Fab', 0.1);
    FP[p.fp].pads.forEach(([name, x, y, pw, ph, e = {}], i) => {
      const at = `(at ${f(x)} ${f(my * y)}${turn ? ' ' + turn : ''}) (size ${f(pw)} ${f(ph)})`, slot = Array.isArray(e.hole), n = where && !e.np ? padNet(p.ref, name) : '';
      const drill = e.hole ? ` (drill ${slot ? `oval ${f(e.hole[0])} ${f(e.hole[1])}` : f(e.hole)})` : '', layers = e.np ? '"*.Cu" "*.Mask"' : e.hole ? '"*.Cu" "*.Mask"' : `"${L('Cu')}" "${L('Mask')}" "${L('Paste')}"`;
      const kind = e.np ? 'np_thru_hole circle' : e.hole ? `thru_hole ${e.round ? 'circle' : 'rect'}` : 'smd rect', pn = pinName[p.ref + '.' + name];
      o.push(`(pad "${name}" ${kind} ${at}${drill} (layers ${layers})${e.hole && !e.np ? ' (remove_unused_layers no)' : ''}${n ? ` (net ${code(n)} ${q(n)})` : ''}${where && pn ? ` (pinfunction ${q(pn)}) (pintype "passive${n.startsWith('unconn') ? '+no_connect' : ''}")` : where && n ? ' (pintype "passive")' : ''} ${uuid('pad' + key + i)})`);
    });
    if (MODEL[p.fp] && !(where && p.skip)) o.push(`(model "\${KICAD10_3DMODEL_DIR}/${MODEL[p.fp][0]}.step" (offset (xyz ${MODEL[p.fp][2] || 0} 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 ${MODEL[p.fp][1] || 0})))`);
    return o.join('\n\t\t') + ')';
  }

  // ---------------------------------------------------------------- board
  const nets = ['']; const code = (n) => { let i = nets.indexOf(n); if (i < 0) { nets.push(n); i = nets.length - 1; } return i; };
  for (const n of d.nets) code(net(n));
  const X = (x) => f(x + 60), Y = (y) => f(140 - y), body = [], T = marks(d, 'T'), B = marks(d, 'B'), refs = new Set(d.parts.map((p) => p.ref));
  for (const p of d.parts) body.push(outlineOf(p, p.side === 'T' ? [] : B));
  for (const r of [outline(d), ...holes(d)]) {
    const pts = r.map(([x, y]) => [X(x), Y(y)]).filter((p, i, a) => { const z = a[(i + 1) % a.length]; return p[0] !== z[0] || p[1] !== z[1]; });
    body.push(`(gr_poly (pts ${pts.map(([x, y]) => `(xy ${x} ${y})`).join(' ')}) (stroke (width 0.1) (type solid)) (fill no) (layer "Edge.Cuts") ${uuid('edge' + pts[0])})`);
  }
  for (const [l, ms] of [['F.SilkS', T], ['B.SilkS', B]]) ms.forEach((m, i) => {
    if (m.text && refs.has(m.text)) return;
    if (m.text) body.push(`(gr_text ${q(m.text)} (at ${X(m.x)} ${Y(m.y)} 0) (layer "${l}") ${uuid('t' + l + i)} ${font(m.h, m.w, l[0] === 'B' ? ' (justify mirror)' : '')})`);
    else m.lines.forEach(([x, y, x2, y2], j) => body.push(x !== x2 || y !== y2 ? `(gr_line (start ${X(x)} ${Y(y)}) (end ${X(x2)} ${Y(y2)}) (stroke (width ${f(m.w)}) (type solid)) (layer "${l}") ${uuid('line' + l + i + '.' + j)})` : `(gr_circle (center ${X(x)} ${Y(y)}) (end ${f(x + 60 + m.w / 2)} ${Y(y)}) (stroke (width 0) (type solid)) (fill yes) (layer "${l}") ${uuid('dot' + l + i)})`));
  });
  w.tracks.forEach((t, i) => body.push(`(segment (start ${X(t.x1)} ${Y(t.y1)}) (end ${X(t.x2)} ${Y(t.y2)}) (width ${f(t.w)}) (layer "${t.layer === 'T' ? 'F.Cu' : 'B.Cu'}") (net ${code(net(t.net))}) ${uuid('s' + i)})`));
  w.vias.forEach((v, i) => body.push(`(via (at ${X(v.x)} ${Y(v.y)}) (size ${f(RULES.via)}) (drill ${f(RULES.hole)}) (layers "F.Cu" "B.Cu") (net ${code(net(v.net))}) ${uuid('via' + i)})`));
  const b = d.board, e = 0.4, poly = (p) => `(polygon (pts ${p.map(([x, y]) => `(xy ${X(x)} ${Y(y)})`).join(' ')}))`;
  for (const [n, l] of inner.map((n, i) => [n, `In${i + 1}.Cu`])) body.push(`(zone (net ${code(n)}) (net_name "${n}") (layer "${l}") ${uuid('zone' + n)} (name "${n}") (hatch edge 0.5) (connect_pads (clearance 0.2)) (min_thickness 0.2) (filled_areas_thickness no) (fill yes (thermal_gap 0.3) (thermal_bridge_width 0.4)) ${poly(ring(b.x0 + e, b.y0 + e, b.x1 - e, b.y1 - e, b.r))})`);
  // ground over the free places of the outer sides. Pads keep their own wires, so they can be soldered by hand
  for (const l of ['F.Cu', 'B.Cu']) body.push(`(zone (net ${code('GND')}) (net_name "GND") (layer "${l}") ${uuid('zone' + l)} (name "shield ${l[0]}") (hatch edge 0.5) (connect_pads no (clearance 0.3)) (min_thickness 0.3) (filled_areas_thickness no) (fill yes (thermal_gap 0.3) (thermal_bridge_width 0.4)) ${poly(ring(b.x0 + 0.5, b.y0 + 0.5, b.x1 - 0.5, b.y1 - 0.5, b.r))})`);
  // a hair smaller than the area the wires keep out of, or one that runs right along its edge counts as inside
  const own = d.antenna, a = { x0: own.x0 + 0.02, x1: own.x1 - 0.02, y0: own.y0 + 0.02, y1: own.y1 };
  body.push(`(zone (net 0) (net_name "") (layers "F.Cu" "B.Cu"${inner.map((_, i) => ` "In${i + 1}.Cu"`).join('')}) ${uuid('antenna')} (name "antenna") (hatch edge 0.5) (connect_pads (clearance 0)) (min_thickness 0.25) (filled_areas_thickness no) (keepout (tracks not_allowed) (vias not_allowed) (pads allowed) (copperpour not_allowed) (footprints allowed)) (fill (thermal_gap 0.5) (thermal_bridge_width 0.5)) ${poly([[a.x0, a.y0], [a.x1, a.y0], [a.x1, a.y1], [a.x0, a.y1]])})`);
  const layers = [[0, 'F.Cu', 'signal'], ...inner.map((_, i) => [4 + 2 * i, `In${i + 1}.Cu`, 'power']), [2, 'B.Cu', 'signal'], [9, 'F.Adhes'], [11, 'B.Adhes'], [13, 'F.Paste'], [15, 'B.Paste'], [5, 'F.SilkS'], [7, 'B.SilkS'], [1, 'F.Mask'], [3, 'B.Mask'], [17, 'Dwgs.User'], [19, 'Cmts.User'], [21, 'Eco1.User'], [23, 'Eco2.User'], [25, 'Edge.Cuts'], [27, 'Margin'], [31, 'F.CrtYd'], [29, 'B.CrtYd'], [35, 'F.Fab'], [33, 'B.Fab']];
  out[NAME + '.kicad_pcb'] = `(kicad_pcb (version 20241229) (generator "mac_deck") (generator_version "9.0")\n\t(general (thickness 1.6) (legacy_teardrops no))\n\t(paper "A3")\n\t(layers\n${layers.map(([n, l, t = 'user']) => `\t\t(${n} "${l}" ${t})`).join('\n')}\n\t)\n\t(setup (stackup ${[['F.SilkS', 'Top Silk Screen', '(color "White")'], ['F.Mask', 'Top Solder Mask', '(color "Black") (thickness 0.01)'], ['F.Cu', 'copper', '(thickness 0.035)'], ...(inner.length ? [['dielectric 1', 'prepreg', '(thickness 0.2) (material "FR4") (epsilon_r 4.5) (loss_tangent 0.02)'], ['In1.Cu', 'copper', '(thickness 0.0175)'], ['dielectric 2', 'core', '(thickness 1.075) (material "FR4") (epsilon_r 4.5) (loss_tangent 0.02)'], ['In2.Cu', 'copper', '(thickness 0.0175)'], ['dielectric 3', 'prepreg', '(thickness 0.2) (material "FR4") (epsilon_r 4.5) (loss_tangent 0.02)']] : [['dielectric 1', 'core', '(thickness 1.51) (material "FR4") (epsilon_r 4.5) (loss_tangent 0.02)']]), ['B.Cu', 'copper', '(thickness 0.035)'], ['B.Mask', 'Bottom Solder Mask', '(color "Black") (thickness 0.01)'], ['B.SilkS', 'Bottom Silk Screen', '(color "White")']].map(([n, t, m]) => `(layer "${n}" (type "${t}") ${m})`).join(' ')} (copper_finish "None") (dielectric_constraints no)) (pad_to_mask_clearance 0.05) (allow_soldermask_bridges_in_footprints yes) (aux_axis_origin 60 140) (grid_origin 60 140) (tenting front back))\n${nets.map((n, i) => `\t(net ${i} ${q(n)})`).join('\n')}\n\t${body.join('\n\t')}\n)\n`;

  // ---------------------------------------------------------------- circuit
  const mm = (v) => f(v * 0.0254), SX = (x) => mm(x), SY = (y) => mm(s.h - y), symbols = new Map(), draw = [], stroke = '(stroke (width 0.2) (type default))';
  const HIDE = ' (hide yes)', small = { R: 'R', C: 'C', L: 'L', D: 'D', SW: 'Switch', S: 'Switch' };
  const ends = new Set(s.items.filter((i) => i.t === 'net').map((i) => i.x + ',' + i.y));
  const wire = (x1, y1, x2, y2) => draw.push(`(wire (pts (xy ${SX(x1)} ${SY(y1)}) (xy ${SX(x2)} ${SY(y2)})) (stroke (width 0) (type default)) ${uuid(`w${x1},${y1},${x2},${y2}`)})`);
  for (const i of s.items) {
    if (i.t === 'title') draw.push(`(text ${q(i.text)} (exclude_from_sim no) (at ${SX(i.x)} ${SY(i.y)} 0) (effects (font (size 3.3 3.3) (bold yes)) (justify left bottom)) ${uuid('title' + i.text)})`);
    else if (i.t === 'frame') draw.push(`(rectangle (start ${SX(i.x)} ${SY(i.y)}) (end ${SX(i.x + i.w)} ${SY(i.y - i.h)}) (stroke (width 0.15) (type default) (color 150 160 180 1)) (fill (type none)) ${uuid('frame' + i.x + i.y)})`);
    else if (i.t === 'wire' && ends.has(i.x1 + 100 + ',' + i.y1) && i.x2 > i.x1) wire(i.x1, i.y1, i.x1 + 100, i.y1);     // up to its name, KiCad dislikes loose ends
    else if (i.t === 'wire') wire(i.x1, i.y1, i.x2, i.y2);
    else if (i.t === 'net') draw.push(`(label ${q(i.net)} (at ${SX(i.x)} ${SY(i.y)} 0) (effects (font (size 1.27 1.27)) (justify left bottom)) ${uuid(`l${i.x},${i.y}`)})`);
    else if (i.t === 'power') power(i.net, i.x, i.y, (i.net === 'GND' ? i.dir + 90 : i.dir + 270) % 360);
    else if (i.t === 'part') part(i);
  }
  function power(n, x, y, turn) {
    const k = `p${n}${x},${y}`;
    draw.push(`(symbol (lib_id "${LIB}:${n}") (at ${SX(x)} ${SY(y)} ${turn}) (unit 1) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no) ${uuid(k)} (property "Reference" "#PWR${++pw}" (at ${SX(x)} ${SY(y)} 0) ${font(1.27, 0, HIDE)}) (property "Value" "${n === 'PWR_FLAG' ? 'PWR_FLAG' : n}" (at ${SX(x)} ${f(+SY(y) + (turn === 0 && n !== 'GND' ? -2 : 0))} 0) ${font(1.27, 0, n === '3V3' && turn === 0 ? '' : HIDE)}) (property "Footprint" "" (at 0 0 0) ${font(1.27, 0, HIDE)}) (property "Datasheet" "" (at 0 0 0) ${font(1.27, 0, HIDE)}) (pin "1" ${uuid(k + '1')}) (instances (project "${NAME}" (path "/${ROOT}" (reference "#PWR${pw}") (unit 1)))))`);
  }
  function part(i) {
    const p = i.p, kind = small[p.ref.replace(/\d/g, '')] && i.pins[0].plain ? small[p.ref.replace(/\d/g, '')] : null, cx = i.x, cy = kind ? i.y - 100 : i.y, flip = kind && kind !== 'D' && i.pins[0].q === '2', g = flip ? -1 : 1;
    const name = kind || p.value.replace(/[^\w.+-]/g, '_'), rel = (x, y) => [mm((x - cx) * g), mm((y - cy) * g)];
    if (!symbols.has(name)) {
      const shape = [...i.rects.map(([x0, y0, x1, y1]) => { const [a0, b0] = rel(x0, y0), [a1, b1] = rel(x1, y1); return `(rectangle (start ${a0} ${b0}) (end ${a1} ${b1}) ${stroke} (fill (type ${kind ? 'none' : 'background'})))`; }),
        ...i.lines.map(([x0, y0, x1, y1]) => { const [a0, b0] = rel(x0, y0), [a1, b1] = rel(x1, y1); return `(polyline (pts (xy ${a0} ${b0}) (xy ${a1} ${b1})) ${stroke} (fill (type none)))`; })];
      const pins = i.pins.map((k) => { const [ux, uy] = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[k.dir], [x, y] = rel(k.x + ux * k.len, k.y + uy * k.len); return `(pin passive line (at ${x} ${y} ${(k.dir + 180 + (flip ? 180 : 0)) % 360}) (length ${mm(k.len)}) (name ${q(k.plain ? '' : k.name)} ${font(1.27)}) (number "${k.q}" ${font(1.27)}))`; });
      symbols.set(name, (n) => `(symbol "${n}"${kind ? ' (pin_numbers (hide yes))' : ''} (pin_names (offset 1)${kind ? ' (hide yes)' : ''}) (exclude_from_sim no) (in_bom yes) (on_board yes) (property "Reference" "${p.ref.replace(/\d/g, '')}" (at 2.54 1.27 0) ${font(1.27)}) (property "Value" "${name}" (at 2.54 -1.27 0) ${font(1.27)}) (property "Footprint" "" (at 0 0 0) ${font(1.27, 0, HIDE)}) (property "Datasheet" "" (at 0 0 0) ${font(1.27, 0, HIDE)}) (symbol "${name}_0_1" ${shape.join(' ')}) (symbol "${name}_1_1" ${pins.join(' ')}) (embedded_fonts no))`);
    }
    const text = (n, v, [x, y], more = '') => `(property "${n}" ${q(v)} (at ${SX(x)} ${SY(y)} 0) ${font(1.27, 0, ` (justify left bottom)${more}`)})`;
    draw.push(`(symbol (lib_id "${LIB}:${name}") (at ${SX(cx)} ${SY(cy)} ${flip ? 180 : 0}) (unit 1) (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp ${p.skip ? 'yes' : 'no'}) ${uuid('sym' + p.ref)} ${text('Reference', p.ref, i.ref)} ${text('Value', p.value, i.val)} ${text('Footprint', `${LIB}:${p.fp}`, [cx, cy], HIDE)} ${text('Datasheet', '', [cx, cy], HIDE)} ${i.pins.map((k) => `(pin "${k.q}" ${uuid('pin' + p.ref + k.q)})`).join(' ')} (instances (project "${NAME}" (path "/${ROOT}" (reference "${p.ref}") (unit 1)))))`);
    for (const k of i.pins) if (!p.pins[k.q]) { const [ux, uy] = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] }[k.dir]; draw.push(`(no_connect (at ${SX(k.x + ux * k.len)} ${SY(k.y + uy * k.len)}) ${uuid('nc' + p.ref + k.q)})`); }
  }
  // says that both supplies have a source, which is all KiCad wants to know
  ['GND', '3V3'].forEach((n, i) => { const x = 1000 + i * 1000, y = -300; draw.push(`(wire (pts (xy ${SX(x)} ${SY(y)}) (xy ${SX(x + 400)} ${SY(y)})) (stroke (width 0) (type default)) ${uuid('flag' + n)})`); power(n, x, y, 0); power('PWR_FLAG', x + 400, y, 0); });
  const supply = (n, lines, kind) => (full) => `(symbol "${full}" (power) (pin_numbers (hide yes)) (pin_names (offset 0) (hide yes)) (exclude_from_sim no) (in_bom yes) (on_board yes) (property "Reference" "${kind === 'power_out' ? '#FLG' : '#PWR'}" (at 0 -2 0) ${font(1.27, 0, HIDE)}) (property "Value" "${n}" (at 0 2 0) ${font(1.27)}) (property "Footprint" "" (at 0 0 0) ${font(1.27, 0, HIDE)}) (property "Datasheet" "" (at 0 0 0) ${font(1.27, 0, HIDE)}) (symbol "${n}_0_1" ${lines.map(([x0, y0, x1, y1]) => `(polyline (pts (xy ${x0} ${y0}) (xy ${x1} ${y1})) ${stroke} (fill (type none)))`).join(' ')}) (symbol "${n}_1_1" (pin ${kind} line (at 0 0 ${n === 'GND' ? 270 : 90}) (length 0) (name "" ${font(1.27)}) (number "1" ${font(1.27)}))) (embedded_fonts no))`;
  symbols.set('GND', supply('GND', [[-1.27, 0, 1.27, 0], [-0.8, -0.5, 0.8, -0.5], [-0.35, -1, 0.35, -1]], 'power_in'));
  symbols.set('3V3', supply('3V3', [[-1.27, 0, 1.27, 0]], 'power_in'));
  symbols.set('PWR_FLAG', supply('PWR_FLAG', [[0, 0, 0, 1.27], [-0.8, 1.27, 0.8, 1.27]], 'power_out'));
  out[NAME + '.kicad_sch'] = `(kicad_sch (version 20250114) (generator "mac_deck") (generator_version "9.0")\n\t(uuid "${ROOT}")\n\t(paper "User" ${mm(s.w)} ${mm(s.h + 900)})\n\t(lib_symbols\n\t\t${[...symbols].map(([n, g]) => g(`${LIB}:${n}`)).join('\n\t\t')}\n\t)\n\t${draw.join('\n\t')}\n\t(sheet_instances (path "/" (page "1")))\n\t(embedded_fonts no)\n)\n`;

  // ---------------------------------------------------------------- library, rules, project
  out[LIB + '.kicad_sym'] = `(kicad_symbol_lib (version 20241209) (generator "mac_deck") (generator_version "9.0")\n\t${[...symbols].map(([n, g]) => g(n)).join('\n\t')}\n)\n`;
  for (const n of new Set(d.parts.map((p) => p.fp))) out[`${LIB}.pretty/${n}.kicad_mod`] = outlineOf({ ref: '', fp: n, value: n, side: 'T', rot: 0, pins: {} }, null) + '\n';
  out['sym-lib-table'] = `(sym_lib_table\n\t(version 7)\n\t(lib (name "${LIB}")(type "KiCad")(uri "\${KIPRJMOD}/${LIB}.kicad_sym")(options "")(descr "Parts of the Mac Deck"))\n)\n`;
  out['fp-lib-table'] = `(fp_lib_table\n\t(version 7)\n\t(lib (name "${LIB}")(type "KiCad")(uri "\${KIPRJMOD}/${LIB}.pretty")(options "")(descr "Part outlines of the Mac Deck"))\n)\n`;
  const rules = { min_clearance: 0.135, min_track_width: 0.15, min_via_diameter: 0.6, min_through_hole_diameter: 0.3, min_hole_to_hole: 0.28, min_hole_clearance: 0.2, min_copper_edge_clearance: 0.29, min_via_annular_width: 0.15, min_text_height: 1, min_text_thickness: 0.15, min_silk_clearance: 0, solder_mask_to_copper_clearance: 0 };
  out[NAME + '.kicad_pro'] = JSON.stringify({ board: { design_settings: { rules, track_widths: [0, RULES.thin, RULES.wide], via_dimensions: [{ diameter: 0, drill: 0 }, { diameter: RULES.via, drill: RULES.hole }] } }, meta: { filename: NAME + '.kicad_pro', version: 3 }, net_settings: { classes: [{ name: 'Default', clearance: 0.14, track_width: RULES.thin, via_diameter: RULES.via, via_drill: RULES.hole, bus_width: 12, wire_width: 6, line_style: 0, microvia_diameter: 0.3, microvia_drill: 0.1, diff_pair_gap: 0.25, diff_pair_width: 0.2, diff_pair_via_gap: 0.25, pcb_color: 'rgba(0, 0, 0, 0.000)', schematic_color: 'rgba(0, 0, 0, 0.000)', priority: 2147483647 }], meta: { version: 4 } }, sheets: [[ROOT, 'Root']], text_variables: {} }, null, 2) + '\n';
  return out;
};
module.exports.MODEL = MODEL;

// Pictures of the parts for the page, drawn by KiCad from the 3D models that come with it: node parts_art.js
// Needs KiCad and ImageMagick. The result, parts.json, is part of the project, so this is only for new parts.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const { FP } = require('./design'), kicad = require('./kicad');
const CLI = process.env.KICAD_CLI || 'C:/Program Files/KiCad/10.0/bin/kicad-cli.exe', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'art'));
// parts without an own model in KiCad: one that looks the same
const FH = (n) => [`Connector_FFC-FPC.3dshapes/Hirose_FH12-${n}S-0.5SH_1x${n}-1MP_P0.50mm_Horizontal`, 0], LIKE = { 'APDS-9960': ['Package_DFN_QFN.3dshapes/DFN-8-1EP_3x2mm_P0.5mm_EP1.3x1.5mm', 0], 'DFN-4-SHT': ['Package_DFN_QFN.3dshapes/DFN-6-1EP_1.2x1.2mm_P0.4mm_EP0.3x0.94mm', 0], 'SON-8C7': ['Crystal.3dshapes/Crystal_SMD_3215-2Pin_3.2x1.5mm', 90], 'TE-2492111-40': FH(40), 'TE-2492111-50': FH(50), 'S2B-PH-SM4-TB': ['Connector_JST.3dshapes/JST_PH_S2B-PH-K_1x02_P2.00mm_Horizontal', 0, -1] };
// node parts_art.js SON-8C7: only these parts, the others stay as they are
const only = process.argv.slice(2), out = only.length ? JSON.parse(fs.readFileSync(path.join(__dirname, 'parts.json'), 'utf8')) : {};
for (const [fp, f] of Object.entries(FP)) {
  if (only.length && !only.includes(fp)) continue;
  const m = kicad.MODEL[fp] || LIKE[fp]; if (!m) { console.log('no model for', fp); continue; }
  const [w, h, cx = 0, cy = 0] = f.court, b = f.h > 5 ? 3.5 : 0.8, r = [cx - w / 2 - b, cy - h / 2 - b, cx + w / 2 + b, cy + h / 2 + b].map((v) => v + 50), copper = LIKE[fp] ? [] : f.pads.filter((p) => !(p[5] && p[5].np));
  const pcb = `(kicad_pcb (version 20241229) (generator "mac_deck") (general (thickness 1.2)) (paper "A4") (layers (0 "F.Cu" signal) (2 "B.Cu" signal) (1 "F.Mask" user) (3 "B.Mask" user) (25 "Edge.Cuts" user)) (setup (stackup (layer "F.Mask" (type "Top Solder Mask") (color "Black") (thickness 0.01)) (layer "F.Cu" (type "copper") (thickness 0.035)) (layer "dielectric 1" (type "core") (thickness 1.1) (material "FR4") (epsilon_r 4.5) (loss_tangent 0.02)) (layer "B.Cu" (type "copper") (thickness 0.035)) (layer "B.Mask" (type "Bottom Solder Mask") (color "Black") (thickness 0.01)))) (net 0 "")
(gr_rect (start ${r[0]} ${r[1]}) (end ${r[2]} ${r[3]}) (stroke (width 0.05) (type solid)) (fill no) (layer "Edge.Cuts"))
(footprint "a" (layer "F.Cu") (at 50 50) ${copper.map(([n, x, y, pw, ph, e = {}]) => { const s = Array.isArray(e.hole); return `(pad "${n}" ${e.hole ? `thru_hole ${e.round ? 'circle' : 'rect'}` : 'smd rect'} (at ${x} ${y}) (size ${pw} ${ph})${e.hole ? ` (drill ${s ? `oval ${e.hole.join(' ')}` : e.hole})` : ''} (layers ${e.hole ? '"*.Cu" "*.Mask"' : '"F.Cu" "F.Mask"'}))`; }).join(' ')} (model "\${KICAD10_3DMODEL_DIR}/${m[0]}.step" (offset (xyz ${m[2] || 0} 0 0)) (scale (xyz 1 1 1)) (rotate (xyz 0 0 ${m[1] || 0})))))`;
  const a = path.join(tmp, 'a.kicad_pcb'), p = path.join(tmp, 'a.png'), q = path.join(tmp, fp + '.webp'); fs.writeFileSync(a, pcb);
  execFileSync(CLI, ['pcb', 'render', '-w', '640', '--height', '480', '--quality', 'high', '--background', 'transparent', '--perspective', '--use-board-stackup-colors', '--rotate', fp === 'PTS645V' ? '310,0,215' : '310,0,35', '--zoom', '0.9', '-o', p, a], { stdio: 'ignore' });
  execFileSync('magick', [p, '-trim', '+repage', '-resize', '240x170', '-quality', '82', q]);
  out[fp] = { src: 'data:image/webp;base64,' + fs.readFileSync(q).toString('base64'), like: !!LIKE[fp] }; console.log(fp, out[fp].src.length);
}
fs.writeFileSync(path.join(__dirname, 'parts.json'), JSON.stringify(out));
console.log(tmp);

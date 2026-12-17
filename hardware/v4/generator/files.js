// From the choices to all files, as {name: text}. Throws an error with the reason when something does not fit.
'use strict';
const { design } = require('./design'), check = require('./check'), S = require('./sch'), { route } = require('./route'), { drc } = require('./drc'), { stitch } = require('./pour'), O = require('./out'), altium = require('./altium'), kicad = require('./kicad'), solid = require('./solid'), limits = require('./limits');

/** Both boards with all parts in place, without wires. */
function preview(choice) {
  const all = design(choice), faults = all.boards.flatMap((d) => check(d).map((t) => `${d.title}: ${t}`));
  if (faults.length) throw new Error('The parts do not fit:\n' + faults.join('\n'));
  return all;
}
/** One board: circuit, wires, files. */
function board(d, log) {
  const s = S.schematic(d), wrong = S.compare(d, s);
  if (wrong.length) throw new Error(`The circuit drawing of the ${d.name} board is wrong:\n` + wrong.join('\n'));
  const w = route(d, (t) => log(`${d.name}: ${t}`)); if (!w.open.length && !w.failed.length) stitch(d, w);
  const c = drc(d, w);
  if (w.open.length || w.failed.length || c.bad.length) throw new Error(`${d.title}: not every wire found a way:\n` + [...w.failed, ...w.open, ...c.bad].join('\n'));
  const fit = limits.compare(d, w, c); if (fit.bad.length) throw new Error(`${d.title}: board makers cannot make this in their standard service:\n` + fit.bad.join('\n'));
  const out = {}, name = `MacDeck-${d.name}`;
  for (const [n, t] of Object.entries(O.gerbers(d, w))) out['gerber/' + n] = t;
  Object.assign(out, O.lists(d), { 'board maker limits.csv': O.csv(limits.sheet(fit.rows)),
    'front.svg': O.picture(d, w, 'T'), 'back.svg': O.picture(d, w, 'B'), 'circuit.svg': S.svg(s), 'altium.txt': altium(d, w, s),
    ...kicad(d, w, s),
    [name + '.PrjPcb']: ['[Design]', 'Version=1.0', 'HierarchyMode=0', 'OpenOutputs=1', '', '[Document1]', `DocumentPath=${name}.SchDoc`, '', '[Document2]', `DocumentPath=${name}.PcbDoc`, ''].join('\r\n'),
  });
  return { out, w, fit: fit.rows, net: c.least.net };
}
function files(choice, log = () => {}) {
  const all = preview(choice), out = {}, wires = {}, fits = {}, gaps = {};
  for (const d of all.boards) { const b = board(d, log); wires[d.name] = b.w; fits[d.name] = b.fit; gaps[d.name] = b.net; for (const [n, t] of Object.entries(b.out)) out[`${d.name} board/${n}`] = t; }
  out['layout.json'] = JSON.stringify(all.firmware, null, 1) + '\n';
  out['also needed.csv'] = O.csv([['What', 'Quantity', 'Description'], ...O.extras(all).map((g) => [g.value, g.qty, g.about])]);
  Object.assign(out, solid.files(all));
  return { out, all, wires, fits, gaps };
}
/** Only the models to print, which takes no time. */
const prints = (choice) => solid.files(preview(choice));
module.exports = { preview, files, prints };

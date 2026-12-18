#!/usr/bin/env node
// node make.js --grid 5x3 --dials 4-sides --out somewhere
'use strict';
const fs = require('fs'), path = require('path');
const { DIALS } = require('./design');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
if (process.argv.includes('--help')) { console.log(`node make.js --grid COLUMNSxROWS (3x2 to 10x6) --keys normal|large --dials ${Object.keys(DIALS).join('|')} [--leave ${Object.keys(require('./design').BLOCKS).join(',')}] --out folder`); process.exit(); }
const grid = arg('grid', '5x3'), dials = arg('dials', '4-sides'), keys = arg('keys', 'normal'), leave = arg('leave', ''), dir = path.resolve(arg('out', `mac-deck-${grid}${keys === 'large' ? '-large' : ''}-${dials}`));
console.log(`${grid} ${keys} keys, dials: ${dials}. Drawing the wires, this takes up to a few minutes.`);
try {
  const { out, all, wires } = require('./files').files({ grid, dials, keys, leave }, process.argv.includes('--log') ? console.log : undefined);
  for (const [n, t] of Object.entries(out)) { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); }
  for (const d of all.boards) console.log(`${d.title}: ${d.parts.length} parts, ${wires[d.name].tracks.length} pieces of wire, ${wires[d.name].vias.length} vias, no faults.`);
  console.log(`The files are in ${dir}`);
} catch (e) { console.error(e.message); process.exit(1); }

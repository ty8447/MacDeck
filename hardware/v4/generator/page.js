// Puts all parts of the generator into one page that works without internet: node page.js
'use strict';
const fs = require('fs'), path = require('path'), at = (f) => path.join(__dirname, f);
const names = ['design', 'check', 'route', 'drc', 'out', 'sch', 'altium', 'kicad', 'files', 'pour', 'solid', 'cost', 'info', 'live', 'limits', 'trace'], data = ['prices.json'];
const lib = `const made = {}, need = (n) => { if (!made[n]) { const m = made[n] = { exports: {} }; parts[n](m, need); } return made[n].exports; };\nconst parts = {\n${names.map((n) => `'./${n}': function (module, require) {\n${fs.readFileSync(at(n + '.js'), 'utf8')}\n}`).join(',\n')},\n${data.map((n) => `'./${n}': (module) => { module.exports = ${fs.readFileSync(at(n), 'utf8').trim()}; }`).join(',\n')}\n};`;
const view = fs.readFileSync(at('view3d.js'), 'utf8'), art = fs.readFileSync(at('parts.json'), 'utf8');
if ((lib + view + art).includes('</script')) throw new Error('would end the script');
fs.writeFileSync(at('../board-maker.html'), fs.readFileSync(at('page.html'), 'utf8').replace('/*LIB*/', () => lib).replace('/*VIEW*/', () => view).replace('/*ART*/', () => art));
console.log('board-maker.html is ready');

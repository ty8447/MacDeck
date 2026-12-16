// The app starts this program while a key or dial uses one of its actions, with these arguments:
//   -port N  -pluginUUID id  -registerEvent name  -info json
// Everything after that is JSON over a WebSocket. Needs Node.js 22 or newer, and nothing else.
const os = require('os');
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^-+/, '')] = process.argv[i + 1];

const ws = new WebSocket(`ws://127.0.0.1:${args.port}`);
const send = (event, context, payload) => ws.send(JSON.stringify({ event, context, payload }));
ws.onopen = () => ws.send(JSON.stringify({ event: args.registerEvent, uuid: args.pluginUUID }));   // always first
ws.onclose = () => process.exit();

const keys = new Map();   // context -> { action, settings }: the keys on the deck's screen now

ws.onmessage = ({ data }) => {
  const { event, action, context, payload } = JSON.parse(data);
  const key = keys.get(context);
  switch (event) {
    case 'willAppear':
      keys.set(context, { action, settings: payload.settings });
      if (action.endsWith('.counter')) showCount(context);
      else showLoad();
      break;
    case 'willDisappear':
      keys.delete(context);
      break;
    case 'didReceiveSettings':   // changed on the settings page
      if (key) { key.settings = payload.settings; if (action.endsWith('.counter')) showCount(context); }
      break;
    case 'keyDown':
      if (key && action.endsWith('.counter')) key.hold = setTimeout(() => { key.hold = null; count(context, -Infinity); send('showOk', context); }, 700);
      break;
    case 'keyUp':
      if (key && key.hold) { clearTimeout(key.hold); count(context, 1); }
      break;
    case 'dialRotate':
      if (key) count(context, payload.ticks);
      break;
    case 'dialUp':
      if (key) count(context, -Infinity);
      break;
  }
};

// ---- counter: the number is kept in the key's settings, so it survives a restart
function count(context, by) {
  const s = keys.get(context).settings;
  s.count = by === -Infinity ? 0 : (s.count || 0) + by * (s.step || 1);
  send('setSettings', context, s);
  showCount(context);
}
function showCount(context) {
  send('setTitle', context, { title: String(keys.get(context).settings.count || 0) });
}

// ---- load: a picture drawn as SVG, every two seconds while such a key can be seen
let before = os.cpus();
function showLoad() {
  const shown = [...keys].filter(([, k]) => k.action.endsWith('.load'));
  if (!shown.length) return;
  const now = os.cpus();
  let idle = 0, all = 0;
  now.forEach((c, i) => {
    for (const t in c.times) {
      const d = c.times[t] - before[i].times[t];
      all += d;
      if (t === 'idle') idle += d;
    }
  });
  if (all) before = now;
  const cpu = all ? Math.round(100 * (1 - idle / all)) : 0, ram = Math.round(100 * (1 - os.freemem() / os.totalmem()));
  const row = (y, name, v, color) => `<text x="10" y="${y}" font-size="17" fill="#9aa0ad">${name}</text><text x="90" y="${y}" font-size="17" fill="#fff" text-anchor="end">${v}%</text>
    <rect x="10" y="${y + 7}" width="80" height="8" rx="4" fill="#333"/><rect x="10" y="${y + 7}" width="${Math.max(8, v * 0.8)}" height="8" rx="4" fill="${color}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" font-family="Segoe UI, Arial" font-weight="600">${row(32, 'CPU', cpu, '#4f8cff')}${row(73, 'RAM', ram, '#4cc38a')}</svg>`;
  for (const [context] of shown) send('setImage', context, { image: 'data:image/svg+xml,' + encodeURIComponent(svg) });
}
setInterval(showLoad, 2000);

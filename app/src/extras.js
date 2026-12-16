// The action picker, what keys can show by themselves, copying dials, and several decks.

// ---------------- what keys can show ----------------
// [value, name, group, words for the search, what `live_opt` is]
const LIVE = [
  ['time24', 'Clock (24 hours)', 'Time', 'digital time'], ['time12', 'Clock (AM / PM)', 'Time', 'digital time'], ['clock', 'Clock with hands', 'Time', 'analog time'],
  ['date', 'Date', 'Time', 'day month calendar'], ['meeting', 'Next meeting', 'Time', 'calendar countdown call zoom teams'],
  ['song', 'Song and artist', 'Music', 'now playing title track'], ['cover', 'Album cover', 'Music', 'now playing art artwork picture'],
  ['volume', 'System volume', 'Sound', 'loud percent'],
  ...(!IS_WIN ? [] : [['level', 'Sound level meter', 'Sound', 'audio peak db vu meter decibel', 'sound'], ['lufs', 'Loudness (LUFS)', 'Sound', 'audio meter broadcast level', 'sound']]),
  ['cpu', 'Processor load', 'Computer', 'cpu usage metrics performance'], ...(IS_MAC ? [] : [['gpu', 'Graphics card load', 'Computer', 'gpu usage metrics performance']]),
  ['ram', 'Memory in use', 'Computer', 'ram usage metrics'], ['disk', 'Disk space', 'Computer', 'drive storage free', 'disk'],
  ['down', 'Download speed', 'Network', 'internet traffic'], ['up', 'Upload speed', 'Network', 'internet traffic'], ['ping', 'Ping', 'Network', 'latency lag connection', 'host'],
  ['weather', 'Weather', 'From the web', 'temperature forecast', 'place'], ['value', 'A value from a web address', 'From the web', 'rank score api json number followers price', 'value'],
  ...[1, 2, 3, 4].map((n) => ['dial' + n, `What dial ${n} does`, 'Mac Deck', 'knob function', 'dial']),
];
// Without dials that this deck does not have.
const liveList = (now) => LIVE.filter((l) => l[4] !== 'dial' || l[0] === now || l[0][4] <= size().dials);
const DRAWN = ['clock', 'meeting', 'song', 'cover', 'level', 'lufs', 'cpu', 'gpu', 'ram', 'disk', 'down', 'up', 'ping', 'weather', 'value'];
// Keys the app draws as a whole. The last picture from the deck shows in the editor.
const drawnAs = (key) => (['focus', 'stopwatch'].includes(key.action.type) ? key.action.type : DRAWN.includes(key.live) ? `${key.live} ${key.live_opt || ''}` : '');
const LIVE_SAMPLE = { clock: '12:30', meeting: 'Next\nmeeting', song: 'Song', cover: 'Cover', level: '-12 dB', lufs: '-14\nLUFS', cpu: 'CPU\n12%', gpu: 'GPU\n30%', ram: 'RAM\n45%', disk: 'Disk', down: 'Down', up: 'Up', ping: '14 ms', weather: '21°', value: 'Value' };
// The clock with hands as the deck draws it, see clock() in live.rs.
function clockFace(h, m, size) {
  const line = (d, deg, color, width, more) => `<path d="${d}" transform="rotate(${deg} 50 50)" stroke="${color}" stroke-width="${width}" stroke-linecap="round"${more || ''}/>`;
  const ticks = Array.from({ length: 12 }, (_, i) => line(`M50 8v${i % 3 ? 5 : 9}`, i * 30, '#fff', 3, ` stroke-opacity="${i % 3 ? 0.45 : 0.9}"`)).join('');
  return `<svg viewBox="0 0 100 100" width="${size}" height="${size}">${ticks}${line('M50 50V28', (h % 12) * 30 + m / 2, '#fff', 7)}${line('M50 50V15', m * 6, '#5aa9ff', 4)}<circle cx="50" cy="50" r="5" fill="#fff"/></svg>`;
}
const option = (v, t) => Object.assign(el('option', '', t), { value: v });

// The weather's "unit|place|latitude,longitude|time zone". Older ones have no more than the first two.
function placeOf(opt) {
  const p = (opt || '').includes('|') ? opt.split('|') : ['C', opt || ''];
  return { unit: p[0] || 'C', place: p[1] || '', at: p[2] || '', zone: p[3] || '' };
}
/** "UTC-8" or "UTC+5:30", as it is there at the moment. */
function utcOffset(zone, now = new Date()) {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(now).map((x) => [x.type, +x.value]));
    const m = Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(now / 60000) * 60000) / 60000), a = Math.abs(m);
    return 'UTC' + (m < 0 ? '-' : '+') + Math.floor(a / 60) + (a % 60 ? ':' + String(a % 60).padStart(2, '0') : '');
  } catch { return ''; }
}

// A field that suggests places while a name is typed.
function placeField(box, o, set) {
  const i = el('input'), list = el('div', 'places'), about = own(el('p', 'hint'));
  let found = [], at = 0, asked = 0, timer = 0;
  Object.assign(i, { value: o.place, placeholder: 'For example Chicago', spellcheck: false, autocomplete: 'off' });
  i.setAttribute('role', 'combobox');
  const tell = () => {
    const now = o.zone && utcOffset(o.zone);
    about.textContent = now ? `${now} · ${new Date().toLocaleTimeString(lang.code, { timeZone: o.zone, hour: 'numeric', minute: '2-digit' })}` : '';
    about.hidden = !now;
  };
  const hide = () => { clearTimeout(timer); asked++; found = []; list.replaceChildren(); list.hidden = true; };
  const pick = (p) => { hide(); Object.assign(o, { place: [p.name, p.area].filter(Boolean).join(', '), at: p.at, zone: p.zone }); i.value = o.place; tell(); set(); };
  const draw = () => {
    list.replaceChildren(...found.map((p, n) => {
      const b = el('button', n === at ? 'on' : ''), t = own(el('span'));
      t.append(el('b', '', p.name), el('small', '', p.area));
      b.type = 'button';
      b.tabIndex = -1;
      b.append(t, own(el('em', '', utcOffset(p.zone))));
      b.onmousedown = (e) => e.preventDefault();   // the field keeps the cursor
      b.onclick = () => pick(p);
      return b;
    }));
  };
  const look = async (name) => {
    const mine = ++asked;
    const l = await invoke('find_places', { name, language: lang.code }).catch(() => null);
    if (mine !== asked || !list.isConnected) return;
    found = l || [];
    at = 0;
    draw();
    if (!found.length) list.append(el('p', 'hint', l ? 'No place with this name' : 'The place search cannot be reached'));
    list.hidden = false;
  };
  i.oninput = () => {
    i.stillNeeds = () => !i.value.trim();
    markNeeds();
    hide();
    const name = i.value.trim();
    if (name.length > 1) timer = setTimeout(() => look(name), 250);
  };
  i.onkeydown = (e) => {
    if (!found.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = (at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; draw(); }
    if (e.key === 'Enter') { e.preventDefault(); pick(found[at]); }
    if (e.key === 'Escape') { e.stopPropagation(); hide(); }
  };
  // left without choosing: the first one, which is what the weather would be for
  i.onblur = () => {
    const name = i.value.trim(), first = found[0];
    hide();
    if (name === o.place) return;
    if (name && first) return pick(first);
    Object.assign(o, { place: name.replace(/\|/g, ' '), at: '', zone: '' });
    tell();
    set();
  };
  field(box, 'Place', i);
  list.hidden = true;
  box.append(list, about);
  tell();
  return i;
}

function liveEditor(key, changedNow) {
  const box = el('div');
  const draw = () => {
    box.replaceChildren();
    const s = el('select');
    s.append(option('', 'Nothing'));
    const groups = {};
    for (const [v, t, g] of liveList(key.live)) {
      if (!groups[g]) { groups[g] = Object.assign(el('optgroup'), { label: g }); s.append(groups[g]); }
      groups[g].append(option(v, t));
    }
    s.value = key.live || '';
    s.onchange = () => { setField(key, 'live', s.value); delete key.live_opt; changedNow(); draw(); };
    field(box, 'Show on the key, always up to date', s);
    const kind = (LIVE.find((l) => l[0] === key.live) || [])[4];
    const hint = (t) => box.append(el('p', 'hint', t));
    const put = (v) => { setField(key, 'live_opt', v); changedNow(); };
    // not a lookup for every letter
    const text = (label, example, value, f) => {
      const i = el('input');
      Object.assign(i, { value, placeholder: example, spellcheck: false });
      i.oninput = () => { i.stillNeeds = () => !i.value.trim(); markNeeds(); };
      i.onchange = () => f(i.value.trim());
      return field(box, label, i);
    };
    if (kind === 'sound') {
      const o = el('select'), now = key.live_opt || '';
      o.append(option('', 'Everything you hear'));
      if (key.live === 'level') o.append(option('mic', 'Microphone, while a program uses it'));
      if (now && now !== 'mic') o.append(option(now, now.startsWith('app:') ? `Only ${now.slice(4).replace(/\.exe$/i, '')}` : 'The chosen output'));
      o.value = now;
      const add = (l) => l.forEach(([v, t]) => { const had = [...o.options].find((x) => x.value === v); if (had) had.textContent = t; else o.append(option(v, t)); });
      invoke('sound_devices', { input: false }).then((l) => add(l.map(([id, n]) => ['dev:' + id, n]))).catch(() => {});
      invoke('audio_apps').then((l) => add(l.map((n) => ['app:' + n, `Only ${n.replace(/\.exe$/i, '')}`]))).catch(() => {});
      o.onchange = () => put(o.value);
      field(box, 'What to measure', o);
      if (key.live === 'lufs') hint('The large number is the loudness of the last 3 seconds, "avg" is the average since the key came on the screen. Music services aim for about -14.');
      hint('Programs are in this list once they have made a sound. Nothing is recorded.');
    }
    if (kind === 'host') { text('Computer to ping', '1.1.1.1', key.live_opt || '', put); hint('A game server, your router (often 192.168.1.1) or a website. Empty pings 1.1.1.1.'); }
    if (kind === 'disk') text('Drive', IS_WIN ? 'C:' : '/', key.live_opt || '', put);
    if (kind === 'place') {
      const o = placeOf(key.live_opt), set = () => put(o.place ? [o.unit, o.place, ...(o.at ? [o.at, o.zone] : [])].join('|') : '');
      needs(placeField(box, o, set), () => !o.place);
      box.append(el('label', '', 'Unit'), seg([['C', 'Celsius'], ['F', 'Fahrenheit']], o.unit, (v) => { o.unit = v; set(); }));
      hint('Weather data by Open-Meteo.com. Only the place you type here is sent there.');
    }
    if (kind === 'value') {
      let [path, url] = (key.live_opt || '').includes('\n') ? key.live_opt.split('\n') : ['', key.live_opt || ''];
      const set = () => put(url ? (path ? path + '\n' : '') + url : '');
      needs(text('Web address', 'https://…', url, (v) => { url = v; set(); }), () => !url);
      text('Where the value is, if the answer is JSON', 'For example data.0.rank', path, (v) => { path = v; set(); });
      hint('Shows a text or number from a web address, read every 5 minutes: your rank in a game, followers, a price. It needs an address that answers with that value. If the address contains a secret key, do not share this page.');
    }
    if (key.live === 'meeting') hint(config.calendar ? 'To join with one press, set "When pressed" to "Join the next meeting".' : 'Add the address of your calendar under Deck settings > Calendar first.');
    if (['song', 'cover'].includes(key.live)) hint(IS_MAC ? 'Works with Spotify and Music. macOS asks once whether Mac Deck may control them.' : IS_WIN ? 'Works with every player that shows in the Windows volume panel.' : 'Works with most players. It needs the program playerctl.');
  };
  draw();
  return box;
}

// ---------------- choosing an action ----------------
// Words that people may use for an action and that are not in its name.
const WORDS = {
  hotkey: 'macro keybind key combo', text: 'write snippet paste emoji password message', open: 'launch program game website link folder url', close_app: 'quit exit kill program',
  web: 'webhook api smart home http', command: 'terminal script cmd powershell', deck: 'dim light screen off', dial_next: 'knob encoder', page: 'folder profile switch back home',
  timer: 'alarm', focus: 'pomodoro work break session', stopwatch: 'count up', join: 'call zoom teams meet calendar', reset: 'timer clear restart',
  app_volume: 'discord spotify game louder quieter mixer', sound_device: 'headphones speakers output switch', sound: 'soundboard audio mp3 effect play', mic_mute: 'microphone voice talk',
  mouse: 'macro record replay repeat loop auto clicker', window: 'minimize maximize', click: 'button press', scroll: 'wheel', multi: 'macro sequence routine', cycle: 'toggle switch on off', random: 'dice', obs: 'record stream scene', media: 'music play pause volume',
  midi: 'daw ableton live fl studio logic cubase reaper mackie note control', osc: 'light theater theatre console eos grandma qlab resolume show cue dmx',
};
const KEY_ONLY = ['timer', 'focus', 'stopwatch'];   // they need a key to show themselves on
function actionItems(opts) {
  const out = [];
  const allowed = (v) => !((v === 'multi' && opts.noMulti) || (['cycle', 'random'].includes(v) && (opts.noMulti || opts.noCycle)) || (KEY_ONLY.includes(v) && !opts.key));
  const group = (v) => (TYPE_GROUPS.find((x) => x[1].includes(v)) || [''])[0];
  for (const [v, t] of TYPES) if (allowed(v)) out.push({ name: t, group: group(v), words: WORDS[v] || '', make: () => defaultAction(v), type: v });
  // the choices inside some actions can be found directly
  const one = (name, words, make) => out.push({ name, group: 'Ready to use', words, make, extra: true });
  const ctrl = (key) => () => ({ type: 'hotkey', mods: IS_MAC ? 8 : 1, keys: [HID[key]] });
  for (const [u, t] of MEDIA) one(t, 'media music', () => ({ type: 'media', usage: u }));
  for (const [v, t] of WINDOW_OPS) one(t.startsWith('Computer') ? t : `Window: ${t}`, '', () => ({ type: 'window', op: v }));
  for (const [v, t] of OBS_OPS) one(`OBS: ${t}`, '', () => ({ type: 'obs', op: v, name: '' }));
  for (const [v, t] of [['next', 'Next page'], ['prev', 'Previous page'], ['back', 'Back to the last page'], ['home', 'Home page'], ['profile-next', 'Next profile'], ['profile-prev', 'Previous profile']]) one(t, 'folder', () => ({ type: 'page', target: v }));
  for (const p of config.pages) one(`Go to ${p.name || 'Untitled'}`, 'page folder switch', () => ({ type: 'page', target: p.id }));
  if (profiles().length > 1) for (const p of profiles()) one(`Go to profile ${profileName(p)}`, 'page set switch', () => ({ type: 'page', target: '=' + p }));
  for (const [op, t, w] of [['brighter', 'Deck brighter', 'brightness'], ['dimmer', 'Deck dimmer', 'brightness dark'], ['sleep', 'Deck screen off', 'sleep dark']]) one(t, w, () => ({ type: 'deck', op, level: 10 }));
  if (opts.live && opts.at !== undefined) out.push({ name: 'A folder of buttons on the deck', group: 'Mac Deck', words: 'folder page open group', folder: true });
  for (const [t, k] of [['Copy', 'KeyC'], ['Paste', 'KeyV'], ['Cut', 'KeyX'], ['Undo', 'KeyZ'], ['Save', 'KeyS'], ['Select all', 'KeyA']]) one(t, 'clipboard shortcut', ctrl(k));
  if (opts.live) for (const [v, t, g, w] of liveList()) out.push({ name: `Show: ${t}`, group: 'Shows something', words: `${g} ${w} display live`, live: v, extra: true });
  if (opts.key) for (const p of plugins) for (const a of p.actions.filter((x) => x.key)) out.push({ name: a.name, group: p.group || p.name, words: `${a.tooltip || ''} ${p.name} plugin`, make: () => pluginChoice(`plugin|${p.id}|${a.id}`), type: `plugin|${p.id}|${a.id}` });
  return out;
}

// A window in the window. Returns its card and a function that closes it.
function dialog(cls, closed) {
  const box = $('#picker'), card = el('div', 'card ' + (cls || ''));
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    if (box.contains(card)) { box.hidden = true; box.replaceChildren(); }
    window.removeEventListener('keydown', esc, true);
    if (closed) closed();
  };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  box.replaceChildren(card);
  box.onclick = (e) => { if (e.target === box) close(); };
  box.hidden = false;
  window.addEventListener('keydown', esc, true);
  return [card, close];
}

function pickAction(current, opts, done) {
  const [card, close] = dialog('narrow');
  const items = actionItems(opts);
  const find = el('input'), list = el('div', 'actions');
  Object.assign(find, { type: 'search', placeholder: 'What should it do? For example: play music, mute mic, open a game', spellcheck: false });
  let shown = [], at = -1;
  const choose = (i) => { close(); done(i); };
  const mark = () => {
    list.querySelectorAll('button').forEach((b, i) => b.classList.toggle('at', i === at));
    const b = list.querySelector('.at');
    if (b) b.scrollIntoView({ block: 'nearest' });
  };
  const draw = () => {
    list.replaceChildren();
    const text = find.value.trim();
    if (text) shown = search(text, items, (i) => [tr(i.name), `${i.name} ${i.words} ${i.group}`]).slice(0, 40);
    else {
      const order = ['', ...TYPE_GROUPS.map((g) => g[0])];
      shown = items.filter((i) => !i.extra).sort((a, b) => (order.indexOf(a.group) + 1 || 99) - (order.indexOf(b.group) + 1 || 99));
    }
    let last = '';
    for (const i of shown) {
      if (!text && i.group !== last) { last = i.group; list.append(el('h3', '', last)); }
      const b = el('button', 'ghost' + (i.type && i.type === current ? ' on' : ''));
      b.append(el('span', '', i.name));
      if (text && i.group) b.append(el('small', '', i.group));
      b.onclick = () => choose(i);
      list.append(b);
    }
    if (!shown.length) list.append(el('p', 'hint', 'Nothing fits. Try other words, or clear the search to see the whole list.'));
    at = text && shown.length ? 0 : -1;
    mark();
  };
  find.oninput = draw;
  find.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { at = Math.min(shown.length - 1, at + 1); e.preventDefault(); mark(); }
    if (e.key === 'ArrowUp') { at = Math.max(0, at - 1); e.preventDefault(); mark(); }
    if (e.key === 'Enter' && shown[at]) choose(shown[at]);
  };
  card.append(find, list);
  draw();
  find.focus();
}
const typeName = (a) => (a.type === 'plugin' ? a.name || 'Plugin' : (TYPES.find((t) => t[0] === a.type) || [0, 'Nothing'])[1]);

// ---------------- dials: copying them to other pages ----------------
let dialClip = null;      // { dial, from }
// "Next function of dial 1" has to mean the dial it is on now.
function dialFor(d, from, to) {
  return JSON.parse(JSON.stringify(d), (k, v) => (v && v.type === 'dial_next' && v.dial === from ? { ...v, dial: to } : v));
}
function dialTools(i) {
  const r = el('div', 'row');
  const b = (t, tip, f) => { const x = el('button', 'ghost', t); x.title = tip; x.onclick = f; r.append(x); };
  b('Copy', 'Copy this dial with all its functions', () => { dialClip = { dial: clone(page().dials[i]), from: i }; toast('Dial copied. Open any dial and choose Paste.'); renderInspector(); });
  if (dialClip) b('Paste', 'Replace this dial with the copied one', () => { page().dials[i] = dialFor(dialClip.dial, dialClip.from, i); sel.fn = 0; changed(); renderInspector(); });
  if (config.pages.length > 1) b('Use on other pages…', 'Copy the dials of this page to other pages', () => guarded(() => spreadDials(i)));
  return r;
}
function spreadDials(i) {
  const [card, close] = dialog('narrow');
  let which = [i];
  card.append(el('h1', '', 'Use on other pages'), seg([['one', `Only dial ${i + 1}`], ...(size().dials > 1 ? [['all', size().dials === 2 ? 'Both dials' : 'All dials']] : [])], 'one', (v) => { which = v === 'all' ? dialList() : [i]; }));
  const list = el('div', 'checks'), boxes = [];
  for (const p of config.pages.filter((x) => x !== page())) {
    const l = check((profiles().length > 1 ? profileName(p.profile) + ': ' : '') + (p.name || 'Untitled'), sameProfile(page()).includes(p), () => {});
    l.append(el('small', '', `now ${p.dials.slice(0, size().dials).map(dialSummary).map((x) => tr(x)).join(', ')}`));
    boxes.push([l.querySelector('input'), p]);
    list.append(l);
  }
  const foot = el('div', 'foot'), all = el('button', 'ghost', 'All or none'), x = el('button', 'ghost', 'Cancel'), go = el('button', '', 'Copy to the ticked pages');
  all.onclick = () => { const on = boxes.some((b) => !b[0].checked); boxes.forEach((b) => (b[0].checked = on)); };
  x.onclick = close;
  go.onclick = () => {
    letGo();
    const to = boxes.filter((b) => b[0].checked).map((b) => b[1]);
    for (const p of to) for (const n of which) p.dials[n] = clone(page().dials[n]);
    close();
    changed();
    toast(`Copied to ${to.length} page${to.length === 1 ? '' : 's'}. Undo brings the old dials back.`);
  };
  foot.append(all, el('span', 'spacer'), x, go);
  card.append(list, foot);
}

// ---------------- several decks ----------------
let decks = [];                // the state of every deck seen since the app started
const deckIds = new Map();     // its number -> its id, also while it is away
function deckName(s) {
  const id = (s.caps && s.caps.id) || deckIds.get(s.no), known = config.decks[id] || {};
  if (known.name) return known.name;
  const model = (s.caps && s.caps.model) || 'Mac Deck';
  return id && id !== 'unknown' ? `${model} ${id.slice(-4)}` : model;
}
function keepStatus(s) {
  if (s.caps) deckIds.set(s.no, s.caps.id);
  const i = decks.findIndex((d) => d.no === s.no);
  if (i < 0) decks.push(s); else decks[i] = s;
}
const realDecks = () => decks.filter((d) => d.connected || deckIds.has(d.no));
function renderDecks() {
  const s = $('#deckPick'), all = realDecks();
  s.hidden = all.length < 2;
  s.replaceChildren(...all.map((d) => option(d.no, d.connected ? deckName(d) : `${deckName(d)} (not connected)`)));
  s.value = status.no;
}
async function selectDeck(no, told) {
  if (!told) await invoke('select_deck', { no });
  const s = decks.find((d) => d.no === no);
  if (!s) return;
  status = s;
  if (dirty()) return renderAll();   // the key being edited stays open
  if (status.connected && status.page < config.pages.length) pageIdx = status.page;
  editOn = false;
  if (sel.kind !== 'settings') sel = { kind: 'key', index: 0 };
  renderAll();
  maybeOpenGuide();
}
// How a dial is wired belongs to the deck, not to the setup.
const invertNow = () => { const v = deckInfo().invert; return v === undefined || v === null ? config.dial_invert : v; };
function flipDial(i) {
  const v = invertNow() ^ (1 << i);
  if (status.caps) setDeckInfo({ invert: v }); else { config.dial_invert = v; changed({ grid: false }); }
}

// Which deck this is, at the top of the settings.
function deckPanel(box, st) {
  if (!st.connected || !st.info) return box.append(el('p', 'hint', 'The deck is not connected. Plug it in; the app finds it on its own.'));
  const id = st.caps ? st.caps.id : '', t = el('dl', 'facts small');
  const row = (k, v) => t.append(el('dt', '', k), el('dd', '', v));
  row('Firmware', st.info.firmware + (st.new_firmware ? ` (${st.new_firmware} is ready to install)` : ' (up to date)'));
  row('Connected', st.wireless ? `by Wi-Fi, ${st.port}` : `by cable, ${st.port}`);
  if (st.caps) row('Model', st.caps.model);
  row('Keys and dials', `${st.info.grid.cols} x ${st.info.grid.rows} keys, ${st.info.grid.dials || 'no'} dial${st.info.grid.dials === 1 ? '' : 's'}`);
  if (id && id !== 'unknown') row('Serial number', id);
  box.append(t);
  if (!st.caps) return;
  const nm = el('input');
  Object.assign(nm, { value: deckInfo().name || '', placeholder: deckName(st), maxLength: 30 });
  nm.oninput = () => { setDeckInfo({ name: nm.value.trim() }); renderDecks(); };
  const nr = el('div', 'inline'), who = el('button', 'ghost fixed', 'Which one is it?');
  who.title = 'Lights up the keys of this deck';
  who.onclick = () => invoke('identify_deck');
  nr.append(nm, who);
  field(box, 'Name of this deck', nr);
  const p = el('select'), mine = deckInfo().profile, own = mine !== undefined && mine !== null;
  p.append(option('*', 'All pages'), ...profiles().map((x) => option('=' + x, `Only the profile "${profileName(x)}"`)));
  p.value = own ? '=' + mine : '*';
  p.onchange = () => {
    const to = p.value === '*' ? null : p.value.slice(1);
    setDeckInfo({ profile: to });
    if (to !== null) save().then(() => invoke('show_page', { index: config.pages.findIndex((x) => (x.profile || '') === to && !x.parent) }));
  };
  field(box, 'Pages of this deck', p);
  box.append(el('p', 'hint', realDecks().length > 1 ? 'Give each deck its own profile and they work side by side. A key can also change the page of another deck: choose "Go to a page" and then the deck.' : 'With several decks, give each one its own profile. You make profiles at the top left of this window.'));
}

// Mac Deck editor. Plain DOM, no framework: this window only exists while you edit.
const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

let config = null;        // the whole setup. Changes are saved shortly after, those to a key or dial with Save: see draft.js
let status = {};          // deck connection, from the engine
let pageIdx = 0;          // page shown in the editor
let sel = { kind: 'key', index: 0 };   // 'key' | 'dial' | 'settings'
let clip = null;          // copied key
const urls = new Map();   // asset id -> data URL for previews

const $ = (s) => document.querySelector(s);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const page = () => config.pages[pageIdx];
const newId = () => Date.now().toString(16) + Math.random().toString(16).slice(2, 8);
const blankKey = () => ({ bg: '#000000', image: null, fit: 'contain', padding: 0, title: '', title_color: '#ffffff', title_size: 30, title_pos: 'bottom', overlay: null, action: { type: 'none' } });
const volumeDial = () => ({ left: { type: 'media', usage: 0xEA }, right: { type: 'media', usage: 0xE9 }, press: { type: 'media', usage: 0xE2 } });
const LOOK = ['bg', 'image', 'fit', 'padding', 'title', 'title_color', 'title_size', 'title_pos', 'title_font', 'title_style', 'overlay', 'icon', 'icon_color', 'design'];
const lookOf = (key) => Object.fromEntries(LOOK.filter((f) => key[f] !== undefined).map((f) => [f, key[f]]));
let editOn = false;       // the inspector shows the key's second look
const clone = (o) => JSON.parse(JSON.stringify(o));

function toast(text, err) {
  const t = $('#toast');
  t.textContent = text;
  t.className = 'toast' + (err ? ' err' : '');
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), err ? 6000 : 2500);
}

// ---------------- saving ----------------
let saveTimer = null;   // set while there are unsaved changes
function changed(opts = {}) {
  clearTimeout(saveTimer);
  if (!dirty()) syncPinned();
  saveTimer = setTimeout(save, 350);
  if (opts.grid !== false) renderGrid();
  if (opts.pages) renderPages();
  drawSaveBar();
}
let lastSaved = '';
async function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  record();
  const now = { ...config, pages: settled() }, text = JSON.stringify(now);
  if (text === lastSaved) return;
  try {
    await invoke('save_config', { config: now });
    lastSaved = text;
    renderMissing();
  } catch (e) {
    toast(`Could not save: ${e}`, true);
  }
}

async function assetUrl(id) {
  if (!id) return null;
  if (!urls.has(id)) {
    try { urls.set(id, await invoke('asset_url', { id })); } catch { urls.set(id, null); }
  }
  return urls.get(id);
}

// ---------------- titles: drawn here with system fonts, stored as a transparent PNG ----------------
let titleTimer = null;   // a title being typed, not drawn yet
async function makeOverlay(key) {
  if (key.design) await fitDesign(key); else if (key.icon) await makeIcon(key);   // they make room for the title
  if (!key.title.trim()) { key.overlay = null; return; }
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const g = c.getContext('2d');
  const size = key.title_size;
  const style = key.title_style || '';
  g.font = `${style.includes('italic') ? 'italic ' : ''}${style.includes('light') ? 400 : style.includes('bold') ? 800 : 600} ${size}px ${key.title_font ? `"${key.title_font}", ` : ''}"Segoe UI", -apple-system, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lines = key.title.split('\n').slice(0, 4);
  const lh = size * 1.15, total = lines.length * lh;
  const y0 = key.title_pos === 'top' ? 8 + lh / 2 : key.title_pos === 'middle' ? 80 - total / 2 + lh / 2 : 152 - total + lh / 2;
  g.lineJoin = 'round';
  g.lineWidth = Math.max(3, size / 6);
  g.strokeStyle = 'rgba(0,0,0,.85)';
  g.fillStyle = key.title_color;
  lines.forEach((l, i) => {
    const y = y0 + i * lh, w = Math.min(150, g.measureText(l).width), under = style.includes('underline') && l.trim();
    if (under) g.strokeRect(80 - w / 2, y + size * 0.42, w, size / 14);
    g.strokeText(l, 80, y, 150);
    if (under) g.fillRect(80 - w / 2, y + size * 0.42, w, size / 14);
    g.fillText(l, 80, y, 150);
  });
  const url = c.toDataURL('image/png');
  const id = await invoke('save_overlay', { pngBase64: url });
  urls.set(id, url);
  key.overlay = id;
}

// ---------------- action summaries ----------------
const clockLength = (s) => (s >= 3600 ? Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') : Math.floor(s / 60)) + ':' + String(s % 60).padStart(2, '0');

// Text the app keeps up to date on the deck; here it is only an example.
function liveSample(key) {
  if (key.action.type === 'timer') return clockLength(key.action.seconds);
  const now = new Date();
  switch (key.live) {
    case 'time24': return now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    case 'time12': return now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(' ', '\n');
    case 'date': return now.toLocaleDateString(lang.code, { weekday: 'short' }) + '\n' + now.toLocaleDateString(lang.code === 'en' ? 'en-GB' : lang.code, { day: 'numeric', month: 'short' });
    case 'volume': return '50%';
    case undefined: case '': return { focus: '25:00', stopwatch: '0:00' }[key.action.type] || '';
    case 'dial1': case 'dial2': case 'dial3': case 'dial4': { const n = +key.live[4], d = page().dials[n - 1] || {}; return (d.name || tr(`Dial ${n}`)).replace(/ /g, '\n'); }
    default: return { focus: '25:00', stopwatch: '0:00' }[key.action.type] || LIVE_SAMPLE[key.live] || '';
  }
}

// What switches a key to its second look, in words. Empty: the app cannot know, so every press switches it.
function stateOf(a) {
  switch (a.type) {
    case 'media': return a.usage === 0xE2 ? 'the sound is muted' : a.usage === 0xCD ? 'something is playing' : '';
    case 'mic_mute': return 'the microphone is muted';
    case 'app_volume': return a.change ? '' : a.app ? `${a.app.replace(/\.exe$/i, '')} is muted` : 'the app in front is muted';
    case 'timer': return 'the countdown runs';
    case 'focus': case 'stopwatch': return 'it runs';
    case 'join': return 'a meeting is about to start';
    case 'open': return (IS_MAC ? /\.app\/?$/i : /\.exe$/i).test(a.target.trim()) ? `${a.target.trim().replace(/\/$/, '').split(/[\\/]/).pop().replace(/\.(exe|app)$/i, '')} is running` : '';
    case 'dial_next': return 'the dial does not have its first function';
    case 'midi': return a.kind === 'program' ? '' : a.port ? (a.mode === 'toggle' ? 'the last press switched it on' : '') : 'the music program says it is on';
    case 'plugin': return 'the plugin shows its second state';
    case 'cycle': return 'the next press will not run the first action';
    case 'sound': return 'the sound is playing';
    case 'sound_device': return a.id ? `${a.name || 'that device'} is in use` : '';
    case 'mouse': return 'the recording is playing';
    case 'page': return ['next', 'prev', 'back', 'home', 'profile-next', 'profile-prev'].includes(a.target) ? '' : a.target[0] === '=' ? 'that profile is showing' : 'that page is showing';
    case 'obs': return { record: 'OBS is recording', pause: 'the recording is paused', stream: 'OBS is streaming', virtual_cam: 'the virtual camera is on', scene: `"${a.name || 'the scene'}" is live`, mute: `"${a.name || 'the source'}" is muted` }[a.op] || '';
    case 'multi': return a.steps.map((s) => stateOf(s.action)).find(Boolean) || '';
    default: return '';
  }
}

// Icons that fit what an action switches: normal, when on, and the background when on.
function readyLook(a) {
  const red = '#b3261e', blue = '#1f4e8c', dark = '#000000';
  switch (a.type) {
    case 'media': return a.usage === 0xCD ? ['play', 'pause', dark] : a.usage === 0xE2 ? ['volume-2', 'volume-x', red] : null;
    case 'mic_mute': return ['mic', 'mic-off', red];
    case 'app_volume': return a.change ? null : ['volume-2', 'volume-x', red];
    case 'sound': return ['play', 'square', dark];
    case 'obs': return { record: ['circle-dot', 'circle-stop', red], pause: ['pause', 'play', dark], stream: ['radio', 'radio', red], virtual_cam: ['camera-off', 'camera', blue], mute: ['volume-2', 'volume-x', red] }[a.op] || null;
    default: return null;
  }
}
async function useReadyLook(key) {
  const [off, on, bg] = readyLook(key.action);
  delete key.design;
  key.icon = off;
  key.icon_color = key.icon_color || '#ffffff';
  await makeIcon(key);
  key.on = { ...clone(lookOf(key)), icon: on, bg };
  await makeIcon(key.on);
  changed();
}

function mediaName(u) { const m = MEDIA.find((x) => x[0] === u); return m ? m[1] : 'Media 0x' + u.toString(16); }
function summary(a) {
  switch (a.type) {
    case 'hotkey': return comboName(a.mods, a.keys);
    case 'plugin': return a.name;
    case 'media': return mediaName(a.usage);
    case 'text': return 'Type "' + a.text.slice(0, 14) + (a.text.length > 14 ? '…' : '') + '"';
    case 'obs': { const o = OBS_OPS.find((x) => x[0] === a.op); return 'OBS: ' + (a.name || (o ? o[1] : a.op)); }
    case 'web': return 'Web request';
    case 'midi': return midiName(a);
    case 'osc': return a.address || 'OSC';
    case 'command': return '> ' + (a.command.split('\n')[0].slice(0, 18) || 'Command');
    case 'close_app': return a.app ? `Close ${a.app.replace(/\.exe$/i, '')}` : 'Close active app';
    case 'deck': return a.op === 'sleep' ? 'Deck sleep' : a.op === 'set' ? `Brightness ${a.level}%` : a.op === 'brighter' ? 'Brighter' : 'Dimmer';
    case 'dial_next': return `Dial ${a.dial + 1}: next`;
    case 'open': return `Open ${a.target.split(/[\\/]/).pop() || '…'}`;
    case 'app_volume': { const x = a.app ? a.app.replace(/\.exe$/i, '') : tr('Active app'); return a.change ? `${x} vol ${a.change > 0 ? '+' : ''}${a.change}%` : `${x} mute`; }
    case 'scroll': return a.horizontal ? (a.amount > 0 ? 'Scroll right' : 'Scroll left') : (a.amount > 0 ? 'Scroll up' : 'Scroll down');
    case 'page': {
      const named = { next: 'Next page', prev: 'Previous page', back: 'Back', home: 'Home page', 'profile-next': 'Next profile', 'profile-prev': 'Previous profile' }[a.target];
      if (named) return named;
      if (a.target[0] === '=') return '→ ' + profileName(a.target.slice(1));
      const p = config.pages.find((x) => x.id === a.target);
      return '→ ' + (p ? p.name : 'missing page') + (a.deck ? ' (other deck)' : '');
    }
    case 'multi': return `${a.steps.length} steps`;
    case 'mic_mute': return 'Mic mute';
    case 'focus': return `Focus ${a.work} min`;
    case 'stopwatch': return 'Stopwatch';
    case 'unlock': return 'Unlock';
    case 'reset': return 'Reset timer';
    case 'join': return 'Join meeting';
    case 'timer': return `Timer ${clockLength(a.seconds)}`;
    case 'cycle': return a.steps.map(summary).filter(Boolean).join(' / ') || 'Alternate';
    case 'random': return `Random of ${a.steps.length}`;
    case 'mouse': return 'Mouse recording';
    case 'click': return (a.double ? 'Double-click' : 'Click') + (a.button === 'left' ? '' : ' ' + a.button);
    case 'window': return (WINDOW_OPS.find((o) => o[0] === a.op) || [0, a.op])[1];
    case 'sound_device': return a.id ? (a.name || 'Sound device').replace(/ \(.*/, '') : a.input ? 'Next microphone' : 'Next sound output';
    case 'sound': return a.mode === 'silence' ? 'Stop all sounds' : '♪ ' + (a.path.split(/[\\/]/).pop() || 'Sound');
    default: return '';
  }
}

// ---------------- pages list ----------------
function renderPages() {
  const ol = $('#pageList');
  ol.replaceChildren();
  const profile = page().profile || '';
  const ps = $('#profile');
  ps.replaceChildren();
  for (const [v, t] of [...profiles().map((x) => ['=' + x, profileName(x)]), ['+', '+ New profile']]) { const o = el('option', '', t); if (v !== '+') own(o); o.value = v; ps.append(o); }
  ps.value = '=' + profile;
  for (const p of listed(profile)) {
    const i = config.pages.indexOf(p);
    const li = own(el('li', i === pageIdx ? 'sel' : '', p.name || tr('Untitled')));
    li.dataset.page = p.id;
    if (depth(p)) { li.classList.add('sub'); li.style.marginLeft = depth(p) * 14 + 'px'; }
    li.oncontextmenu = (e) => { e.preventDefault(); pageMenu(e, p); };
    if (status.connected && status.page === i) li.append(el('span', 'live'));
    li.title = status.page === i ? 'Showing on the deck' : '';
    li.onclick = () => { editOn = false; pageIdx = i; if (sel.kind === 'settings') sel = { kind: 'key', index: 0 }; renderAll(); };
    ol.append(li);
  }
  $('#pagePicture').textContent = 'Page background…';
  renderMissing();
  if (document.activeElement !== $('#pageName')) $('#pageName').value = page().name;
  const ap = $('#pageApps');
  if (document.activeElement !== ap) ap.value = (page().apps || []).join(', ');
  $('#delPage').disabled = config.pages.length < 2;
  $('#upPage').disabled = !siblings(-1);
  $('#downPage').disabled = !siblings(1);
}

$('#pageName').oninput = (e) => { page().name = e.target.value; changed({ grid: false, pages: true }); };
$('#pageApps').oninput = (e) => {
  page().apps = e.target.value.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (IS_MAC ? x.replace(/\.app$/i, '') : !IS_WIN || /\.exe$/i.test(x) ? x : x + '.exe'));
  changed({ grid: false });
};
$('#pageApps').onblur = () => renderPages();
$('#pickApp').onclick = async () => {
  const p = await invoke('pick_file', { images: false });
  if (!p) return;
  const exe = IS_MAC ? p.split('/').pop().replace(/\.app$/i, '') : p.split(/[\\/]/).pop();
  if (IS_WIN && !/\.exe$/i.test(exe)) return toast('Pick a program (.exe)', true);
  if (!page().apps.includes(exe)) page().apps.push(exe);
  changed({ grid: false, pages: true });
};
$('#pagePicture').onclick = () => editBackground();
$('#addPage').onclick = () => newPage();
$('#deckPick').onchange = (e) => selectDeck(+e.target.value);
$('#dupPage').onclick = () => {
  if (config.pages.length >= 64) return toast('The deck holds up to 64 pages', true);
  const c = clone(page()); c.id = newId(); c.name = tr(`${page().name} copy`); c.apps = [];
  config.pages.splice(pageIdx + 1, 0, c); pageIdx++;
  changed({ pages: true }); renderAll();
};
$('#delPage').onclick = () => {
  if (config.pages.length < 2) return;
  const gone = family(page()), n = gone.length - 1;
  if (gone.length >= config.pages.length) return toast('At least one page has to stay', true);
  if (!confirm(`Delete the page "${page().name}"${n ? ` and the ${n} folder${n > 1 ? 's' : ''} in it` : ''}?`)) return;
  const next = page().parent || (listed(page().profile || '').find((p) => !gone.includes(p)) || {}).id;
  config.pages = config.pages.filter((p) => !gone.includes(p));
  pageIdx = Math.max(0, config.pages.findIndex((p) => p.id === next));
  changed({ pages: true }); renderAll();
};
// The page this one changes places with: the nearest one at the same level of the same profile.
function siblings(d) {
  const same = config.pages.filter((p) => (p.profile || '') === (page().profile || '') && (p.parent || '') === (page().parent || ''));
  return same[same.indexOf(page()) + d];
}
function movePage(d) {
  const j = config.pages.indexOf(siblings(d));
  if (j < 0) return;
  [config.pages[pageIdx], config.pages[j]] = [config.pages[j], config.pages[pageIdx]];
  pageIdx = j;
  changed({ pages: true }); renderAll();
}
$('#undo').onclick = () => undo();
$('#redo').onclick = () => redo();
$('#find').oninput = () => renderSearch();
$('#find').onkeydown = (e) => { if (e.key === 'Escape') { $('#find').value = ''; renderSearch(); } };
$('#profile').onchange = () => {
  const v = $('#profile').value;
  editOn = false;
  sel = { kind: 'key', index: 0 };
  if (v !== '+') { pageIdx = config.pages.findIndex((p) => (p.profile || '') === v.slice(1)); return renderAll(); }
  if (config.pages.length >= 64) { toast('The deck holds up to 64 pages', true); return renderAll(); }
  let n = 2;
  while (profiles().includes('Profile ' + n)) n++;
  config.pages.push({ id: newId(), name: 'Page 1', keys: emptyKeys(), dials: [volumeDial(), noDial()], apps: [], profile: 'Profile ' + n });
  pageIdx = config.pages.length - 1;
  changed({ pages: true }); renderAll();
  $('#renameProfile').onclick();
};
$('#renameProfile').onclick = () => {
  const inp = $('#profileName'), old = page().profile || '';
  inp.value = profileName(old);
  inp.hidden = false;
  $('#profile').hidden = true;
  inp.focus();
  inp.select();
  let over = false;
  const end = (keep) => {
    if (over) return;
    over = true;
    inp.hidden = true;
    $('#profile').hidden = false;
    const name = inp.value.trim().slice(0, 40);
    if (keep && name && name !== profileName(old)) {
      if (profiles().some((p) => profileName(p) === name)) toast('There already is a profile with that name', true);
      else { config.pages.filter((p) => (p.profile || '') === old).forEach((p) => setField(p, 'profile', name === 'Main' ? '' : name)); allActions((a) => { if (a.type === 'page' && a.target === '=' + old) a.target = '=' + (name === 'Main' ? '' : name); }); changed({ pages: true }); }
    }
    renderPages();
  };
  inp.onblur = () => end(true);
  inp.onkeydown = (e) => { if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); };
};
function pageMenu(e, p) {
  const m = $('#menu');
  m.replaceChildren();
  const item = (t, f) => { const b = el('button', '', t); b.onclick = () => { m.hidden = true; f(); }; m.append(b); };
  item('Keep as a template', () => keepTemplate(p));
  item('Show on deck', () => save().then(() => invoke('show_page', { index: config.pages.indexOf(p) })));
  for (const to of profiles().filter((x) => x !== (p.profile || ''))) item(`Move to ${profileName(to)}`, () => {
    family(p).forEach((x) => setField(x, 'profile', to));
    delete p.parent;
    pageIdx = config.pages.indexOf(p);
    changed({ pages: true }); renderAll();
  });
  m.style.left = e.clientX + 'px';
  m.style.top = e.clientY + 'px';
  m.hidden = false;
}
// A new V4 needs the layout.json that the board maker made for it.
function chooseBoard() {
  const f = el('input');
  f.type = 'file';
  f.accept = '.json,application/json';
  f.onchange = async () => {
    const file = f.files[0];
    if (!file) return;
    const json = await file.text();
    try { JSON.parse(json); } catch { return toast('That is not a layout.json', true); }
    invoke('send_board', { json });
    toast('Sent. The deck starts again with it');
  };
  f.click();
}
$('#updateDeck').onclick = () => {
  if (status.caps && status.caps.needs_board) return chooseBoard();
  if (status.repairable && !status.updating) {
    if (confirm('A controller without working firmware is plugged in. Put the Mac Deck firmware on it? Only do this if it is your Mac Deck. Keys and pictures stored on it stay.')) invoke('repair_deck');
    return;
  }
  if (!confirm(`Update the deck to firmware ${status.new_firmware}? It takes about half a minute. Your keys, pictures and settings stay.${status.caps && status.caps.safe_update ? ' The deck keeps the version it has now and goes back to it by itself if the new one does not work.' : ' Keep the cable plugged in. From this version on, the deck can also undo an update by itself.'}`)) return;
  invoke('update_deck');
};
$('#upPage').onclick = () => movePage(-1);
$('#downPage').onclick = () => movePage(1);
$('#showOnDeck').onclick = () => invoke('show_page', { index: pageIdx });
$('#settingsBtn').onclick = () => { sel = { kind: 'settings' }; renderAll(); };

// ---------------- the key grid ----------------
function keyView(key, size, live, at, part) {
  const d = el('div', 'key');
  d.style.background = key.bg;
  if (part && key.bg.toLowerCase() === '#000000') {
    const b = el('img', 'ovl');
    assetUrl(part).then((u) => { if (u) b.src = u; });
    d.append(b);
  }
  const s = size / 160;
  if (key.image) {
    const img = el('img', 'pic');
    const pad = key.padding * s;
    Object.assign(img.style, { inset: pad + 'px', width: `calc(100% - ${2 * pad}px)`, height: `calc(100% - ${2 * pad}px)`, objectFit: key.fit === 'cover' ? 'cover' : 'contain' });
    assetUrl(key.image).then((u) => { if (u) img.src = u; });
    d.append(img);
  }
  if (key.overlay) {
    const o = el('img', 'ovl');
    assetUrl(key.overlay).then((u) => { if (u) o.src = u; });
    d.append(o);
  }
  const plug = pluginPicture(key, at);
  if (plug) {
    const i = el('img', 'plug');
    i.src = plug;
    d.append(i);
  }
  if (live && !plug) {
    const t = el('span', 'live-text' + (key.overlay && key.title_pos !== 'middle' ? ' ' + key.title_pos : ''), live);
    const longest = Math.max(...live.split('\n').map((x) => x.length));
    t.style.color = key.title_color;
    t.style.fontSize = Math.min(size * 0.38, (size * 1.5) / longest) + 'px';
    if (key.live === 'clock') { const now = new Date(); t.innerHTML = clockFace(now.getHours(), now.getMinutes(), size); }
    d.append(t);
  }
  return d;
}

function renderGrid() {
  const g = $('#grid');
  g.replaceChildren();
  config.pages.forEach(makeRoom);
  const { cols, rows } = size();
  const px = Math.min(112, Math.floor(620 / cols) - 10, Math.max(76, Math.floor(480 / rows) - 10));
  g.style.setProperty('--cols', cols);
  g.style.setProperty('--key', px + 'px');
  spots().forEach((i, n) => {
    const key = page().keys[i];
    const d = keyView(key, px, liveSample(key), `${page().id}.${i}`, partOf(i));
    d.dataset.key = i;
    d.append(el('span', 'num', String(n + 1)));
    const sm = summary(key.action);
    d.title = sm;
    if (key.on) d.append(el('span', 'two'));
    if (key.pinned) d.append(el('span', 'pin', '📌'));
    if (key.needs_unlock) { d.classList.add('guarded'); d.append(el('span', 'pin lock', '🔒')); }
    if (sm && !pluginPicture(key, `${page().id}.${i}`) && !key.title.trim() && !liveSample(key) && !key.image) d.append(el('span', 'tag', sm));
    if (missing(key).length) { const w = el('span', 'lacks', '!'); w.title = `Still needed: ${missing(key).map((x) => tr(x)).join(', ')}`; d.append(w); }
    if (sel.kind === 'key' && sel.index === i) d.classList.add('sel');
    d.onclick = () => { if (sel.index !== i) editOn = false; sel = { kind: 'key', index: i }; renderAll(); };
    d.oncontextmenu = (e) => { e.preventDefault(); keyMenu(e, i); };
    g.append(d);
  });
  const gone = outside(page().keys).length, note = $('#outside');
  note.hidden = !gone;
  note.textContent = `This page has ${gone} more key${gone === 1 ? '' : 's'} in places that this deck does not have. ${gone === 1 ? 'It shows' : 'They show'} on a larger deck.`;
  $('.dials').replaceChildren(...dialList().map((i) => {
    const b = el('button', 'dial');
    b.dataset.dial = i;
    b.append(el('span', '', `Dial ${i + 1}`), el('small'));
    return b;
  }));
  document.querySelectorAll('.dial').forEach((b) => {
    const i = +b.dataset.dial;
    b.classList.toggle('sel', sel.kind === 'dial' && sel.index === i);
    const dl = page().dials[i];
    b.querySelector('small').textContent = dialSummary(dl);
    b.onclick = () => { sel = { kind: 'dial', index: i }; renderAll(); };
  });
}

function dialSummary(d) {
  if (d.plugin) return d.plugin.name;
  if (d.more && d.more.length) return [d, ...d.more].map(functionName).join(' / ');
  if (d.left.type === 'media' && d.left.usage === 0xEA && d.right.type === 'media' && d.right.usage === 0xE9) return 'Volume';
  if (d.left.type === 'none' && d.right.type === 'none') return 'Not set';
  if (d.right.type === 'app_volume' && d.right.change) return (d.right.app ? d.right.app.replace(/\.exe$/i, '') : 'Active app') + ' vol';
  if (d.right.type === 'scroll') return 'Scroll';
  return summary(d.right) || summary(d.left);
}

function keyMenu(e, i) {
  const m = $('#menu');
  m.replaceChildren();
  const item = (t, f) => { const b = el('button', '', t); b.onclick = () => { m.hidden = true; f(); }; m.append(b); };
  item('Copy', () => { clip = clone(page().keys[i]); toast('Key copied'); });
  if (clip) item('Paste', () => pasteKey(i));
  item('Premade button…', () => { editOn = false; sel = { kind: 'key', index: i }; renderAll(); choosePreset(i); });
  if (!isEmpty(page().keys[i])) item('Save as my own button', () => keepButton(i));
  if (!isEmpty(page().keys[i])) item('Use its style on this page', () => spreadStyle(i));
  item('Make a folder here', () => makeFolder(i));
  if (page().keys[i].pinned) item('Only on this page', () => unpin(i)); else item('Show on every page', () => pin(i));
  item('Clear', () => clearKey(i));
  m.style.left = e.clientX + 'px';
  m.style.top = e.clientY + 'px';
  m.hidden = false;
}
document.addEventListener('click', () => ($('#menu').hidden = true));

function flash(selector, cls, ms) {
  const e = document.querySelector(selector);
  if (!e) return;
  e.classList.add(cls);
  if (ms) setTimeout(() => e.classList.remove(cls), ms);
  return e;
}

// ---------------- inspector ----------------
function section(parent, title) { parent.append(el('h3', '', title)); }
function field(parent, labelText, input) {
  const l = el('label', '', labelText);
  parent.append(l, input);
  return input;
}
function seg(options, value, onPick) {
  const s = el('div', 'seg');
  for (const [v, t] of options) {
    const b = el('button', v === value ? 'on' : '', t);
    b.onclick = () => { onPick(v); s.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
    s.append(b);
  }
  return s;
}
function range(min, max, value, oninput) {
  const r = el('input');
  Object.assign(r, { type: 'range', min, max, value });
  r.oninput = () => oninput(+r.value);
  return r;
}

function renderInspector() {
  const box = $('#inspector');
  box.replaceChildren();
  if (sel.kind === 'settings') return renderSettings(box);
  hold();
  if (sel.kind === 'dial') renderDial(box, sel.index); else renderKey(box, sel.index);
  saveBar(box);
}

function renderKey(box, i) {
  const whole = page().keys[i];
  if (!whole.on) editOn = false;
  const key = editOn ? whole.on : whole;   // both have the same look fields
  box.append(el('h2', '', `Key ${keyNo(i)}`));
  if (!editOn) presetHead(box, whole, i);
  const prev = el('div', 'preview');
  const drawPrev = () => prev.replaceChildren(keyView(editOn ? { ...key, action: { type: 'none' } } : key, 160, liveSample(whole), whole.action.type === 'plugin' ? `${page().id}.${i}` : null, partOf(i)));
  drawPrev();
  box.append(prev);
  const redraw = () => { drawPrev(); changed(); };

  section(box, 'Look');
  if (whole.on) {
    const s = stateOf(whole.action);
    box.append(seg([[false, 'Normal'], [true, 'When on']], editOn, (v) => { editOn = v; renderInspector(); }));
    box.append(el('p', 'hint', s ? `"When on" shows while ${s}.` : 'Mac Deck cannot see whether this is on, so each press of the key switches the look.'));
  }
  const pic = el('div', 'row');
  const choose = el('button', 'ghost', key.image ? 'Change picture…' : 'Choose picture…');
  choose.onclick = async () => {
    const path = await invoke('pick_file', { images: true });
    if (path) await setPicture(i, path);
  };
  pic.append(choose);
  const ic = el('button', 'ghost', key.icon || key.design ? 'Change icon…' : 'Choose icon…'), looked = () => { changed(); renderInspector(); };
  ic.onclick = () => pickIcon(key, looked);
  const ed = el('button', 'ghost', 'Edit icon…');
  ed.title = 'Layers, effects and key frames';
  ed.onclick = () => editIcon(key, looked);
  pic.append(ic, ed);
  if (key.image) {
    const rm = el('button', 'ghost danger', 'Remove');
    rm.onclick = () => { key.image = null; delete key.icon; delete key.icon_color; delete key.design; changed(); renderInspector(); };
    pic.append(rm);
  }
  box.append(pic);
  if (key.icon) {
    const c = el('input');
    c.type = 'color';
    c.value = key.icon_color || '#ffffff';
    c.oninput = () => { key.icon_color = c.value; retitle(); };
    field(box, 'Icon color', c);
  }
  if (key.icon || simpleDesign(key.design)) {
    const fx = el('select');
    fx.append(...EFFECTS.filter((e) => e[0] !== 'keys').map(([v, t]) => option(v, t)));
    fx.value = key.design ? (movesOf(key.design.layers[0])[0] || {}).fx || '' : '';
    fx.onchange = () => animateIcon(key, fx.value).then(looked);
    field(box, 'Movement', fx);
  }
  if (!key.icon && !key.design && key.image) {
    box.append(el('label', '', 'Picture'), seg([['contain', 'Fit'], ['cover', 'Fill']], key.fit, (v) => { key.fit = v; redraw(); }));
    field(box, 'Border', range(0, 40, key.padding, (v) => { key.padding = v; redraw(); }));
  }
  const bg = el('input');
  bg.type = 'color';
  bg.value = key.bg;
  bg.oninput = () => { key.bg = bg.value; redraw(); };
  field(box, 'Background', bg);

  const title = el('textarea');
  title.rows = 2;
  title.value = key.title;
  title.placeholder = 'Optional text on the key';
  const retitle = () => {
    if (titleTimer) clearTimeout(titleTimer.id);
    const flush = async () => { clearTimeout(t.id); if (titleTimer === t) titleTimer = null; await makeOverlay(key); redraw(); };
    const t = { flush, id: setTimeout(flush, 250) };
    titleTimer = t;
  };
  title.oninput = () => { key.title = title.value; retitle(); };
  field(box, 'Title', title);
  const trow = el('div', 'inline');
  const tc = el('input');
  tc.type = 'color';
  tc.value = key.title_color;
  tc.className = 'fixed';
  tc.oninput = () => { key.title_color = tc.value; retitle(); };
  trow.append(range(16, 64, key.title_size, (v) => { key.title_size = v; retitle(); }), tc);
  field(box, 'Title size and color', trow);
  box.append(el('label', '', 'Title position'), seg([['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']], key.title_pos, (v) => { key.title_pos = v; retitle(); }));

  const frow = el('div', 'inline'), ff = el('select');
  for (const f of ['', ...FONTS]) { const o = el('option', '', f || 'Standard font'); o.value = f; ff.append(o); }
  if (key.title_font && !FONTS.includes(key.title_font)) { const o = el('option', '', key.title_font); o.value = key.title_font; ff.append(o); }
  ff.value = key.title_font || '';
  ff.onchange = () => { setField(key, 'title_font', ff.value); retitle(); };
  frow.append(ff);
  for (const [w, t, tip] of [['bold', 'B', 'Bold'], ['italic', 'I', 'Italic'], ['underline', 'U', 'Underline'], ['light', 'L', 'Light']]) {
    const b = el('button', 'ghost fixed style ' + w + ((key.title_style || '').includes(w) ? ' on' : ''), t);
    b.title = tip;
    b.onclick = () => {
      let s = (key.title_style || '').split(' ').filter(Boolean);
      const had = s.includes(w);
      s = s.filter((x) => x !== w && !(w === 'bold' && x === 'light') && !(w === 'light' && x === 'bold'));
      if (!had) s.push(w);
      setField(key, 'title_style', s.join(' '));
      frow.querySelectorAll('.style').forEach((x) => x.classList.toggle('on', s.some((y) => x.classList.contains(y))));
      retitle();
    };
    frow.append(b);
  }
  field(box, 'Title font', frow);

  const two = el('div', 'row');
  const tb = el('button', whole.on ? 'ghost danger' : 'ghost', whole.on ? 'Remove the second look' : 'Add a look for when it is on…');
  tb.title = 'For example red while your microphone is muted';
  tb.onclick = async () => {
    if (titleTimer) await titleTimer.flush();
    if (whole.on) { delete whole.on; editOn = false; } else {
      whole.on = clone(lookOf(whole));
      whole.on.bg = '#b3261e';   // a clear difference to start from
      editOn = true;
    }
    changed();
    renderInspector();
  };
  two.append(tb);
  box.append(two);
  if (readyLook(whole.action) && !whole.on) {
    const b = el('button', 'ghost', 'Use icons that show the state');
    b.title = 'Replaces the picture of this key';
    b.onclick = () => useReadyLook(whole).then(renderInspector);
    two.append(b);
  }
  if (whole.on && status.caps && !status.caps.states) box.append(el('p', 'hint', 'The deck needs firmware 0.5 or newer to show this.'));
  if (!['timer', 'focus', 'stopwatch', 'plugin'].includes(whole.action.type)) box.append(liveEditor(whole, redraw));

  section(box, 'When pressed');
  const before = () => stateOf(whole.action) + '|' + whole.action.type;
  let was = before();
  box.append(actionEditor(whole, 'action', { key: true, live: true, at: i }, () => {
    changed();
    drawPrev();
    // a key that is still empty gets icons that show the state, such as play and pause
    if (readyLook(whole.action) && !whole.image && !whole.title.trim() && !whole.on && !whole.live) return useReadyLook(whole).then(renderInspector);
    // the texts above depend on the action, but a field being typed in must keep the cursor
    if (before() !== was && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { was = before(); renderInspector(); }
  }));
  // a countdown before it runs. It takes the place of hold and double-press.
  if (whole.action.type !== 'none' || whole.wait) {
    const cd = el('div');
    const drawWait = () => {
      const mode = !whole.wait ? 'off' : whole.wait_free ? 'free' : 'held';
      cd.replaceChildren(el('label', '', 'Countdown before it runs'), seg([['off', 'None'], ['held', 'While held'], ['free', 'After a press']], mode, (v) => {
        if (v === 'off') { delete whole.wait; delete whole.wait_free; }
        else {
          whole.wait = whole.wait || 3;
          if (v === 'free') whole.wait_free = true; else delete whole.wait_free;
          delete whole.hold; delete whole.double; delete whole.triple; delete whole.repeat;
        }
        changed();
        renderInspector();
      }));
      if (mode === 'off') return;
      const n = el('input');
      Object.assign(n, { type: 'number', min: 1, max: 86400, value: whole.wait });
      n.oninput = () => { whole.wait = Math.min(86400, Math.max(1, Math.round(+n.value) || 1)); changed(); };
      field(cd, 'Seconds', n);
      cd.append(el('p', 'hint', mode === 'held' ? 'Hold the key until the ring is empty. Letting go earlier cancels it. Without this app the key does nothing.' : 'One press starts the countdown and another one cancels it. Without this app the key does nothing.'));
    };
    drawWait();
    box.append(cd);
  }
  // hold and double-press: out of the way until they are used
  const none = { type: 'none' };
  const more = el('details', 'more');
  const gestures = () => (whole.hold && whole.hold.type !== 'none') || (whole.double && whole.double.type !== 'none') || (whole.triple && whole.triple.type !== 'none') || whole.repeat;
  more.open = !!gestures() || /\/Press, hold/.test(whole.made_from || '');
  more.append(el('summary', '', 'Hold, double-press and triple-press'));
  const inner = el('div');
  more.append(inner);
  const drawMore = () => {
    inner.replaceChildren();
    const mode = whole.repeat ? 'repeat' : whole.hold ? 'own' : 'none';
    inner.append(el('label', '', 'While it is held'), seg([['none', 'Nothing more'], ['repeat', 'Repeat'], ['own', 'Own action']], mode, (v) => {
      delete whole.hold; delete whole.repeat;
      if (v === 'repeat') whole.repeat = true;
      if (v === 'own') whole.hold = { ...none };
      changed(); drawMore();
    }));
    if (whole.hold) inner.append(actionEditor(whole, 'hold', {}, () => changed()));
    inner.append(el('label', '', 'Double-press'));
    const extra = (f) => {
      const slot = { [f]: whole[f] || { ...none } };
      inner.append(actionEditor(slot, f, {}, () => { if (slot[f].type === 'none') delete whole[f]; else whole[f] = slot[f]; changed(); }));
    };
    extra('double');
    inner.append(el('label', '', 'Triple-press'));
    extra('triple');
    if (gestures() && !whole.repeat) inner.append(el('p', 'hint', 'The normal action now runs when you let go, and with a double-press or triple-press a quarter of a second later, because the deck first has to see which one you mean. Without this app the deck only runs the normal action.'));
  };
  drawMore();
  if (!whole.wait) box.append(more);
  if (whole.action.type !== 'unlock') box.append(check('Needs the unlock key: only works while an unlock key is held', !!whole.needs_unlock, (v) => { if (v) whole.needs_unlock = true; else delete whole.needs_unlock; changed(); }));
  if (whole.needs_unlock && !config.pages.some((p) => p.keys.some((k) => k.action.type === 'unlock'))) box.append(el('p', 'hint', 'No key is an unlock key yet. Give one key the action "Unlock key".'));
  if (config.locked !== 'all') box.append(check('Also works while the computer is locked', !!whole.locked, (v) => { if (v) whole.locked = true; else delete whole.locked; changed({ grid: false }); }));
  const tools = el('div', 'row');
  const test = el('button', 'ghost', 'Test');
  test.title = 'Runs the action now';
  test.onclick = () => invoke('test_action', { action: whole.action, at: whole.action.type === 'plugin' ? [page().id, i] : null });
  const clear = el('button', 'ghost danger', 'Clear key');
  clear.onclick = () => { page().keys[i] = { ...blankKey(), ...(whole.pinned ? { pinned: true } : {}) }; changed(); renderInspector(); };
  const fold = el('button', 'ghost', 'Make a folder');
  fold.title = 'Adds a page that this key opens, with a Back key on it';
  fold.onclick = () => guarded(() => makeFolder(i));
  if (whole.action.type === 'none') tools.append(fold);
  const pb = el('button', 'ghost', whole.pinned ? 'Only on this page' : 'Show on every page');
  pb.title = 'Keeps this key in the same place on every page of the profile';
  pb.onclick = () => guarded(() => (whole.pinned ? unpin(i) : pin(i)));
  const mine = el('button', 'ghost', 'Save as my own button');
  mine.title = 'Puts it in the list of premade buttons';
  mine.onclick = () => guarded(() => keepButton(i));
  if (!isEmpty(whole)) tools.append(mine);
  if (whole.action.type !== 'none' || whole.pinned) tools.append(pb);
  tools.append(test, clear);
  box.append(tools);
}

function recordMouse(a, done) {
  const [card, close] = dialog('ask'), foot = el('div', 'foot'), no = el('button', 'ghost', 'Cancel'), go = el('button', '', 'Start recording');
  no.onclick = close;
  go.onclick = async () => {
    close();
    try { Object.assign(a, await invoke('record_mouse')); toast('Mouse recorded'); done(); } catch (e) { toast(String(e), true); }
  };
  foot.append(el('span', 'spacer'), no, go);
  card.append(el('h1', '', 'Record the mouse'), el('p', 'hint', 'This window goes away and the recording starts at once. Do with the mouse what the key should do, then press Esc. This window comes back.'),
    el('p', 'hint', 'It records movements, clicks and the wheel for up to 10 minutes, but no keys. The time until you press Esc counts too, as the pause before it repeats.'), foot);
  go.focus();
}

async function setPicture(i, path) {
  const key = page().keys[i];
  const look = editOn && sel.kind === 'key' && sel.index === i && key.on ? key.on : key;
  try {
    const a = await invoke('import_image', { path });
    urls.set(a.id, a.url);
    look.image = a.id;
    delete look.icon;
    delete look.icon_color;
    delete look.design;
    changed();
    if (sel.kind === 'key' && sel.index === i) renderInspector();
  } catch (e) {
    toast(String(e), true);
  }
}

async function importPages(path) {
  if (!(await ask())) return;
  await save();
  letGo();
  lastSaved = '';
  const first = config.pages.length;
  config = await invoke('import_pages', { path });
  record();
  pageIdx = first;
  sel = { kind: 'key', index: 0 };
  renderAll();
  const missing = new Set();
  for (const p of config.pages.slice(first)) for (const x of [...p.keys.map((k) => k.action), ...p.dials.map((d) => d.plugin)]) if (x && x.type === 'plugin' && !pluginOf(x)) missing.add(x.name || x.plugin);
  const n = config.pages.length - first;
  toast(`Added ${n} page${n === 1 ? '' : 's'}${missing.size ? `. Plugins are missing for: ${[...missing].join(', ')}` : ''}`, missing.size > 0);
}

function renderDial(box, i) {
  const whole = page().dials[i], more = whole.more || [];
  if (sel.fn === undefined || sel.fn > more.length) sel.fn = 0;
  const d = sel.fn ? more[sel.fn - 1] : whole;
  box.append(el('h2', '', `Dial ${i + 1}`), dialTools(i));
  if (more.length) {
    box.append(seg([whole, ...more].map((f, n) => [n, functionName(f, n)]), sel.fn, (v) => { sel.fn = v; renderInspector(); }));
    const nm = el('input');
    nm.value = d.name || '';
    nm.placeholder = functionName(d, sel.fn);
    nm.maxLength = 20;
    nm.oninput = () => { setField(d, 'name', nm.value.trim()); changed(); };
    field(box, 'Name of this function', nm);
  }
  if (!whole.plugin) {
    const fr = el('div', 'row'), add = el('button', 'ghost', 'Add a function');
    add.title = 'The dial can do several things, and a key switches between them';
    add.onclick = () => {
      whole.more = [...more, { left: { type: 'none' }, right: { type: 'none' }, press: hasPush() ? { type: 'dial_next', dial: i } : { type: 'none' } }];
      if (hasPush() && !more.length) whole.press = { type: 'dial_next', dial: i };
      sel.fn = whole.more.length;
      changed(); renderInspector();
    };
    if (more.length < 7) fr.append(add);
    if (sel.fn) {
      const rm = el('button', 'ghost danger', 'Remove this function');
      rm.onclick = () => { whole.more.splice(sel.fn - 1, 1); if (!whole.more.length) delete whole.more; sel.fn = 0; changed(); renderInspector(); };
      fr.append(rm);
    }
    box.append(fr);
    const all = config.pages[pageIdx].keys.some((k) => [k.action, k.hold, k.double, k.triple].some((x) => x && x.type === 'dial_next' && x.dial === i));
    if (more.length && !hasPush() && !all) {
      const b = el('button', 'ghost', 'Make a key that switches it');
      b.onclick = () => guarded(() => {
        const at = spots().find((s) => isEmpty(page().keys[s]));
        if (at === undefined) return toast('This page has no empty key', true);
        page().keys[at] = { ...blankKey(), live: 'dial' + (i + 1), action: { type: 'dial_next', dial: i } };
        changed(); renderInspector();
        toast(`Key ${keyNo(at)} now switches dial ${i + 1} and shows what it does`);
      });
      const r = el('div', 'row');
      r.append(b);
      box.append(r);
    }
  }
  box.append(el('p', 'hint', 'Each click of the dial runs the action once.'));
  if (d === whole && !more.length && (d.plugin || plugins.some((p) => p.actions.some((a) => a.dial)))) {
    const s = el('select'), o = el('option', '', 'No plugin');
    o.value = '';
    s.append(o);
    pluginOptions(s, 'dial', d.plugin || { type: 'none' });
    s.onchange = () => { if (s.value) d.plugin = pluginChoice(s.value); else delete d.plugin; changed(); renderInspector(); };
    field(box, 'Plugin for this dial', s);
    if (d.plugin) return box.append(pluginSettings(d.plugin, DIAL + i));
  }
  section(box, 'Presets');
  const pr = el('div', 'row');
  const preset = (t, l, r) => {
    const b = el('button', 'ghost', t);
    b.onclick = () => { d.left = l; d.right = r; if (more.length && !d.name) d.name = t; changed(); renderInspector(); };
    pr.append(b);
  };
  preset('System volume', { type: 'media', usage: 0xEA }, { type: 'media', usage: 0xE9 });
  preset('Track skip', { type: 'media', usage: 0xB6 }, { type: 'media', usage: 0xB5 });
  preset('Zoom', { type: 'hotkey', mods: IS_MAC ? 8 : 1, keys: [0x2D] }, { type: 'hotkey', mods: IS_MAC ? 8 : 1, keys: [0x2E] });
  if (!IS_MAC) preset('Active app volume', { type: 'app_volume', app: '', change: -4 }, { type: 'app_volume', app: '', change: 4 });
  if (IS_WIN) {
    preset('Scroll', { type: 'scroll', amount: 1, horizontal: false }, { type: 'scroll', amount: -1, horizontal: false });
  }
  const ctl = (number, step, mode) => ({ type: 'midi', port: '', kind: 'control', channel: 1, number, value: 127, mode, step });
  preset('MIDI knob', ctl(16 + i, -2, 'step'), ctl(16 + i, 2, 'step'));
  preset('Mackie wheel', ctl(60, -1, 'relative'), ctl(60, 1, 'relative'));
  preset('OSC level', { type: 'osc', host: '', port: 8000, address: '/eos/sub/1', args: '', step: -0.02 }, { type: 'osc', host: '', port: 8000, address: '/eos/sub/1', args: '', step: 0.02 });
  preset('Brightness', { type: 'deck', op: 'dimmer', level: 4 }, { type: 'deck', op: 'brighter', level: 4 });
  preset('Pages', { type: 'page', target: 'prev' }, { type: 'page', target: 'next' });
  preset('Nothing', { type: 'none' }, { type: 'none' });
  box.append(pr);
  section(box, 'Turn left');
  box.append(actionEditor(d, 'left', { noHold: true }, () => changed()));
  section(box, 'Turn right');
  box.append(actionEditor(d, 'right', { noHold: true }, () => changed()));
  if (hasPush()) {
    section(box, 'Push');
    box.append(actionEditor(d, 'press', {}, () => changed()));
    for (const [f, t] of [['push_left', 'Push and turn left'], ['push_right', 'Push and turn right']]) {
      section(box, t);
      const slot = { a: d[f] || { type: 'none' } };
      box.append(actionEditor(slot, 'a', {}, () => { if (slot.a.type === 'none') delete d[f]; else d[f] = slot.a; changed(); }));
    }
  }
  const inv = el('label', 'inline');
  const cb = el('input');
  cb.type = 'checkbox';
  cb.checked = !!(invertNow() & (1 << i));
  cb.onchange = () => flipDial(i);
  inv.append(cb, el('span', '', 'Reverse this dial (all pages)'));
  box.append(inv);
}

// What was typed, so that a redraw does not lose it. Only the deck keeps the password.
const wifiDraft = { open: false, network: '', password: '' };
function wifiSettings(box, st) {
  const w = st.wifi, hint = (t) => box.append(el('p', 'hint', t));
  if (!st.caps.links.includes('wifi')) return hint('Connecting without the cable needs firmware 0.6 or newer on the deck.');
  if (st.wireless) return hint('Plug the deck in and it switches to the cable by itself. Wi-Fi settings can only be changed with the cable.');
  const on = w.state !== 'off';
  box.append(el('label', '', 'How this deck connects'), seg([[false, 'Cable only'], [true, 'Cable or Wi-Fi']], on || wifiDraft.open, (v) => {
    wifiDraft.open = v;
    if (!v && on) invoke('wifi_off');
    renderInspector();
  }));
  if (!on && !wifiDraft.open) return;
  if (w.state === 'joining') hint(`The deck is joining ${w.network || 'the network'}…`);
  if (w.state === 'joined') hint(`Ready. The deck is on ${w.network}. Unplug it from this computer and power it some other way, and it stays connected. With the cable plugged in, the cable is used.`);
  if (w.state === 'failed') hint(`The deck could not join ${w.network}. Check the name and the password. It can only use 2.4 GHz networks.`);
  if (w.state === 'elsewhere') hint('Another computer set up the Wi-Fi of this deck. Setting it up here replaces that.');
  if (w.state === 'joined' && !wifiDraft.open) {
    const r = el('div', 'row'), b = el('button', 'ghost', 'Use another network…');
    b.onclick = () => { wifiDraft.open = true; renderInspector(); };
    r.append(b);
    return box.append(r);
  }
  const net = el('input'), pw = el('input');
  Object.assign(net, { value: wifiDraft.network || w.network, placeholder: 'Name of your Wi-Fi network', maxLength: 32 });
  Object.assign(pw, { type: 'password', value: wifiDraft.password, placeholder: 'Wi-Fi password', maxLength: 64, autocomplete: 'off' });
  net.oninput = () => { wifiDraft.network = net.value; };
  pw.oninput = () => { wifiDraft.password = pw.value; };
  field(box, 'Network (2.4 GHz) and password', net);
  pw.style.marginTop = '6px';
  box.append(pw);
  const r = el('div', 'row'), go = el('button', 'ghost', 'Connect the deck');
  go.onclick = () => {
    if (!net.value.trim()) return toast('Type the name of your Wi-Fi network', true);
    invoke('wifi_setup', { network: net.value, password: pw.value });
    Object.assign(wifiDraft, { open: false, network: '', password: '' });
  };
  r.append(go);
  box.append(r);
  hint('The password goes to the deck over the cable and is stored there, not on this computer. The connection is encrypted, and only this computer can use it.');
}

const homeDraft = { open: false, host: '', port: '1883', user: '', password: '' };
function homeSettings(box, st) {
  const h = st.caps.home, hint = (t) => box.append(el('p', 'hint', t));
  if (!h) return;
  section(box, 'Home Assistant');
  const on = h !== 'off';
  box.append(seg([[false, 'Off'], [true, 'On']], on || homeDraft.open, (v) => {
    homeDraft.open = v;
    if (!v && on) invoke('home_off');
    renderInspector();
  }));
  if (!on && !homeDraft.open) return hint('With Wi-Fi on, the deck can talk to Home Assistant by itself, also without a computer. Every key and dial shows up there, for your automations.');
  if (st.wireless) return hint('Plug the deck in with its cable to change this.');
  if (h === 'connected' && !homeDraft.open) {
    hint('Connected. The keys and dials of this deck are in Home Assistant, under Settings, Devices.');
  } else if (h === 'connecting' && !homeDraft.open) {
    hint(st.wifi.state === 'joined' ? 'The deck is looking for Home Assistant…' : 'The deck reaches Home Assistant once it is on Wi-Fi. Turn Wi-Fi on above.');
  }
  if (on && !homeDraft.open) {
    const r = el('div', 'row'), b = el('button', 'ghost', 'Change…');
    b.onclick = () => { homeDraft.open = true; renderInspector(); };
    r.append(b);
    return box.append(r);
  }
  const host = el('input'), port = el('input'), user = el('input'), pw = el('input');
  Object.assign(host, { value: homeDraft.host, placeholder: 'homeassistant.local', maxLength: 63 });
  Object.assign(port, { value: homeDraft.port, placeholder: '1883', maxLength: 5, inputMode: 'numeric' });
  Object.assign(user, { value: homeDraft.user, placeholder: 'User name', maxLength: 32, autocomplete: 'off' });
  Object.assign(pw, { type: 'password', value: homeDraft.password, placeholder: 'Password', maxLength: 64, autocomplete: 'off' });
  host.oninput = () => { homeDraft.host = host.value; };
  port.oninput = () => { homeDraft.port = port.value; };
  user.oninput = () => { homeDraft.user = user.value; };
  pw.oninput = () => { homeDraft.password = pw.value; };
  field(box, 'Address of Home Assistant', host);
  field(box, 'MQTT port', port);
  field(box, 'MQTT user and password', user);
  pw.style.marginTop = '6px';
  box.append(pw);
  const r = el('div', 'row'), go = el('button', 'ghost', 'Connect to Home Assistant');
  go.onclick = () => {
    const p = parseInt(port.value || '1883', 10);
    if (!host.value.trim()) return toast('Type the address of Home Assistant', true);
    if (!(p > 0 && p < 65536)) return toast('The port is a number up to 65535', true);
    invoke('home_setup', { host: host.value, port: p, user: user.value, password: pw.value });
    Object.assign(homeDraft, { open: false, host: '', port: '1883', user: '', password: '' });
  };
  r.append(go);
  box.append(r);
  hint('Home Assistant needs its MQTT broker, such as the Mosquitto add-on, and the MQTT integration. Make a user of its own for the deck there. The password goes to the deck over the cable and is stored there, not on this computer.');
}

async function renderSettings(box) {
  const autostart = await invoke('get_autostart').catch(() => false);
  if (sel.kind !== 'settings') return;
  box.replaceChildren();
  const st = status;
  box.append(el('h2', '', realDecks().length > 1 ? `Settings of ${deckName(st)}` : 'Deck settings'));
  section(box, 'This deck');
  deckPanel(box, st);
  if (st.connected && st.info) {
    const i = st.info;
    const pct = Math.round((100 * i.storage_used) / Math.max(1, i.storage_total));
    box.append(el('label', '', `Storage on the deck: ${(i.storage_used / 1048576).toFixed(1)} of ${(i.storage_total / 1048576).toFixed(0)} MB (${pct}%)`));
    const bar = el('div', 'storage');
    const fill = el('span');
    fill.style.width = pct + '%';
    bar.append(fill);
    box.append(bar);
    if (i.safe_mode) box.append(el('p', 'hint', 'The deck recovered from a freeze and started in safe mode. Unplug it and plug it back in.'));
  }
  if (st.connected && st.caps) {
    if (st.caps.dial_buttons === 'optional') {
      const l = el('label', 'inline');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = deckInfo().dial_buttons;
      cb.onchange = () => setDeckInfo({ dial_buttons: cb.checked });
      l.append(cb, el('span', '', 'My dials are also push buttons'));
      box.append(l);
    }
    const r = el('div', 'row');
    const t = el('button', 'ghost', 'Test keys and dials…');
    t.onclick = () => openGuide();
    const a = el('button', 'ghost', 'Line up the screen…');
    a.onclick = () => openGuide('screen');
    r.append(t, a);
    box.append(r);
  }
  if (st.connected && st.caps) wifiSettings(box, st);
  if (st.connected && st.caps) homeSettings(box, st);
  section(box, 'Language');
  const lg = el('select');
  lg.append(option('', 'The language of this computer'), ...LANGS.map(([v, t]) => own(option(v, t))));
  lg.value = config.language || '';
  // loading the window again is simpler than putting every text back
  lg.onchange = async () => { config.language = lg.value; await save(); location.reload(); };
  box.append(lg);
  section(box, 'While the computer is locked');
  box.append(seg([['', 'Harmless only'], ['all', 'Everything'], ['none', 'Nothing']], config.locked || '', (v) => { config.locked = v; changed({ grid: false }); drawLock(); }));
  const lock = el('p', 'hint');
  const drawLock = () => {
    lock.textContent = config.locked === 'all' ? 'Every key and dial works. Anyone at the deck can then open programs, type and run commands without your password.'
      : config.locked === 'none' ? 'No key or dial works, except keys where you allow it.'
        : 'Music, volume, microphone, timers, MIDI and changing pages work. Programs, shortcuts, text, commands and messages wait until you unlock it, except for keys where you allow it.';
  };
  drawLock();
  box.append(lock);
  section(box, 'Screen');
  field(box, 'Brightness', range(5, 255, config.brightness, (v) => {
    config.brightness = v;
    invoke('preview_brightness', { level: v });
    changed({ grid: false });
  }));
  const rest = (f, text) => {
    const s = el('select');
    for (const [v, t] of [[0, 'Never'], [1, '1 minute'], [5, '5 minutes'], [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours']]) { const o = el('option', '', t); o.value = v; s.append(o); }
    s.value = config[f];
    s.onchange = () => { config[f] = +s.value; changed({ grid: false }); };
    field(box, text, s);
  };
  rest('dim_after', 'Dim when nobody uses the computer for');
  rest('off_after', 'Turn the screen off after');
  box.append(el('p', 'hint', 'It wakes when you move the mouse, type or touch the deck. If the screen was off, the first press only wakes it.'));
  const sp = el('select');
  for (const [v, t] of [['', 'Nothing'], ...config.pages.map((p) => [p.id, (p.profile ? p.profile + ': ' : '') + (p.name || tr('Untitled'))])]) { const o = el('option', '', t); if (v) own(o); o.value = v; sp.append(o); }
  sp.value = config.rest_after && config.pages.some((p) => p.id === config.rest_page) ? config.rest_page : '';
  sp.onchange = () => { config.rest_page = sp.value; config.rest_after = sp.value ? config.rest_after || 5 : 0; changed({ grid: false }); renderInspector(); };
  field(box, 'Page to show as a screen saver', sp);
  if (config.rest_after) rest('rest_after', 'Show it when nobody uses the computer for');
  box.append(el('p', 'hint', 'For example a page with a page picture and a clock. Touching the deck or the mouse brings your page back.'));
  const hl = el('label', 'inline');
  const hc = el('input');
  hc.type = 'checkbox';
  hc.checked = config.highlight;
  hc.onchange = () => { config.highlight = hc.checked; changed({ grid: false }); };
  hl.append(hc, el('span', '', 'Light up a key while I hold it'));
  box.append(hl);
  const bl = st.caps && st.caps.blocks;
  if (bl && bl.buzz) {
    box.append(el('label', '', 'Key buzz'), seg([[0, 'Off'], [1, 'Light'], [2, 'Strong']], config.buzz ?? 1, (v) => { config.buzz = v; changed({ grid: false }); renderInspector(); }));
  }
  if (bl && bl.sensor) {
    const al = el('label', 'inline'), ac = el('input');
    ac.type = 'checkbox';
    ac.checked = config.auto_light !== false;
    ac.onchange = () => { config.auto_light = ac.checked; changed({ grid: false }); };
    al.append(ac, el('span', '', 'Brightness follows the room'));
    box.append(al);
    box.append(el('p', 'hint', 'The light sensor also wakes the screen when a hand comes near. Without the app, the deck dims by itself after the time set above.'));
  }
  if (st.caps && st.caps.room) box.append(el('p', 'hint', `In the room: ${st.caps.room[0].toFixed(1)} °C, ${Math.round(st.caps.room[1])} % humidity`));
  if (st.caps && !st.caps.states) box.append(el('p', 'hint', 'The light needs firmware 0.5 or newer on the deck.'));
  pluginList(box);
  section(box, 'Music');
  box.append(check('Black keys take the color of the album that is playing', !!config.album_colors, (v) => { config.album_colors = v; changed({ grid: false }); }));
  box.append(el('p', 'hint', IS_MAC ? 'With Spotify. The color goes away when the music stops.' : IS_WIN ? 'With every player that Windows knows. The color goes away when the music stops.' : 'With every player that playerctl knows. The color goes away when the music stops.'));
  section(box, 'Calendar');
  const cal = el('input');
  Object.assign(cal, { type: 'password', value: config.calendar || '', placeholder: 'https://… .ics', autocomplete: 'off', spellcheck: false });
  cal.onchange = () => { config.calendar = cal.value.trim(); changed({ grid: false }); };
  field(box, 'Secret address of your calendar (ICS)', cal);
  box.append(el('p', 'hint', 'For keys that show the next meeting and join it. Google Calendar: Settings > your calendar > "Secret address in iCal format". Outlook on the web: Settings > Calendar > Shared calendars > Publish. Anyone with this address can read your calendar; it stays on this computer and is never exported.'));
  section(box, 'OBS Studio');
  box.append(el('p', 'hint', 'In OBS, open Tools > WebSocket Server Settings, tick "Enable WebSocket server", then press "Show Connect Info" and copy the password here.'));
  const pw = el('input');
  pw.type = 'password';
  pw.value = config.obs.password;
  pw.placeholder = 'OBS server password';
  pw.oninput = () => { config.obs.password = pw.value.trim(); changed({ grid: false }); };
  const pt = el('input', 'fixed');
  Object.assign(pt, { type: 'number', min: 1, max: 65535, value: config.obs.port });
  pt.style.width = '80px';
  pt.oninput = () => { config.obs.port = Math.max(1, Math.min(65535, Math.round(+pt.value) || 4455)); changed({ grid: false }); };
  const or = el('div', 'inline');
  or.append(pw, pt);
  field(box, 'Password and port', or);
  const ot = el('button', 'ghost', 'Test connection');
  ot.onclick = async () => {
    await save();
    try { const l = await invoke('obs_lists'); toast(`Connected to OBS: ${l.scenes.length} scenes, ${l.inputs.length} sources`); } catch (e) { toast(String(e), true); }
  };
  const ob = el('div', 'row');
  ob.append(ot);
  box.append(ob);
  section(box, 'Backup and sharing');
  const br = el('div', 'row');
  const bk = (t, f) => { const b = el('button', 'ghost', t); b.onclick = () => f().catch((e) => toast(String(e), true)); br.append(b); };
  bk('Import pages or buttons…', async () => {
    const path = await invoke('pick_file', { images: false, pages: true });
    if (path) await importFile(path);
  });
  bk('Export this page…', async () => { await save(); if (await invoke('export_pages', { page: pageIdx })) toast('Page exported'); });
  bk('Export everything…', async () => { await save(); if (await invoke('export_pages', { page: null })) toast('Backup saved'); });
  box.append(br, el('p', 'hint', 'Importing adds pages and never replaces yours. Files hold your pages, pictures and sounds, not your OBS password. Before a file is imported, you see what its keys can do.'));
  const backs = await invoke('list_backups').catch(() => []);
  if (sel.kind !== 'settings') return;
  if (backs.length) {
    const row = el('div', 'inline');
    const s = el('select');
    for (const b of backs) { const o = el('option', '', b); o.value = b; s.append(o); }
    const go = el('button', 'ghost fixed', 'Restore…');
    go.onclick = async () => {
      if (!confirm(`Replace all pages with the backup "${s.value}"? Undo brings your current pages back.`)) return;
      try {
        await save();
        letGo();
        config.pages = await invoke('read_backup', { name: s.value });
        pageIdx = 0;
        await save();
        renderAll();
        toast('Backup restored');
      } catch (e) { toast(String(e), true); }
    };
    row.append(s, go);
    field(box, 'Automatic backups (the setup as it was at the start of that day)', row);
  }
  section(box, 'App');
  const auto = el('label', 'inline');
  const cb = el('input');
  cb.type = 'checkbox';
  cb.checked = autostart;
  cb.onchange = async () => {
    try { await invoke('set_autostart', { on: cb.checked }); } catch (e) { toast(String(e), true); cb.checked = !cb.checked; }
  };
  auto.append(cb, el('span', '', 'Start with my computer (in the tray, no window)'));
  box.append(auto);
  box.append(el('label', '', 'When I close this window'), seg([[false, 'Keep running in the tray'], [true, 'Quit Mac Deck']], !!config.close_quits, (v) => { config.close_quits = v; changed({ grid: false }); renderInspector(); }));
  box.append(el('p', 'hint', config.close_quits ? 'Closing the window quits Mac Deck. The deck then works on its own: pages, timers and shortcuts, but no live values or plugins until you start Mac Deck again.' : 'Closing this window keeps the deck working: Mac Deck stays in the tray and uses almost no CPU. Use the tray icon to open it again or to quit.'));
  const about = el('p', 'hint', 'Mac Deck by ty8447 and contributors, github.com/ty8447/MacDeck. Free software under the GNU GPL 3, without any warranty: you may share and change it if you keep this notice and publish your changes under the same license.');
  box.append(about);
  window.__TAURI__.app.getVersion().then((v) => { about.textContent = about.textContent.replace('Mac Deck by', `Mac Deck ${v} by`); }).catch(() => {});
}

// ---------------- action editor ----------------
const WINDOW_OPS = [
  ['minimize', 'Minimize'], ['maximize', IS_MAC ? 'Full screen, on / off' : 'Maximize / restore'], ['close', 'Close'],
  ...(IS_WIN ? [['top', 'Keep on top, on / off']] : []), ...(IS_MAC ? [] : [['left', 'Move to the left half'], ['right', 'Move to the right half'], ['monitor', 'Move to the next screen']]),
  ['switch', 'Switch to the last window'], ['overview', 'Show all windows'], ['desktop', 'Show the desktop'], ['screenshot', 'Screenshot of an area'],
  ['lock', 'Computer: lock'], ['sleep', 'Computer: sleep'], ['shutdown', 'Computer: shut down'], ['restart', 'Computer: restart'],
];
const OBS_OPS = [
  ['record', 'Start / stop recording'], ['pause', 'Pause / resume recording'], ['stream', 'Start / stop streaming'],
  ['scene', 'Switch to a scene'], ['mute', 'Mute / unmute a source'], ['virtual_cam', 'Start / stop virtual camera'], ['save_replay', 'Save replay'],
];
const TYPES = [
  ['none', 'Nothing'], ['hotkey', 'Keyboard shortcut'], ['text', 'Type text'], ['media', 'Media and volume'],
  ['open', 'Open an app, file or website'], ['close_app', 'Close an app'], ['obs', 'OBS Studio'], ['midi', 'MIDI (music programs)'], ['osc', 'OSC (lighting, show control)'], ['web', 'Web request (no browser)'], ['command', 'Run a command'],
  ['timer', 'Countdown timer'], ['focus', 'Focus timer with breaks'], ['stopwatch', 'Stopwatch'], ['reset', "Reset this key's timer"], ['join', 'Join the next meeting'],
  ['page', 'Go to a page or profile'], ['deck', 'Deck brightness and sleep'], ['dial_next', "Switch a dial's function"], ['unlock', 'Unlock key (hold it to use locked keys)'],
  ['mic_mute', 'Mute the microphone'], ['sound', 'Play a sound'], ...(IS_MAC ? [] : [['app_volume', "One app's volume"], ['sound_device', 'Switch sound device']]),
  ['window', 'Window and computer'], ...(IS_WIN ? [['click', 'Mouse click'], ['mouse', 'Mouse recording'], ['scroll', 'Scroll']] : []),
  ['multi', 'Multi-action (several steps)'], ['cycle', 'Alternate (next action each press)'], ['random', 'Random action'],
];
const TYPE_GROUPS = [
  ['Keyboard and media', ['hotkey', 'text', 'media']], ['Programs', ['open', 'close_app', 'obs', 'midi', 'osc', 'web', 'command']], ['Time', ['timer', 'focus', 'stopwatch', 'reset', 'join']],
  ['Mac Deck', ['page', 'deck', 'dial_next', 'unlock']], ['Sound', ['mic_mute', 'app_volume', 'sound_device', 'sound']], ['Windows and mouse', ['window', 'click', 'mouse', 'scroll']], ['Several actions', ['multi', 'cycle', 'random']],
];
function defaultAction(type) {
  switch (type) {
    case 'hotkey': return { type, mods: 0, keys: [] };
    case 'media': return { type, usage: 0xCD };
    case 'text': return { type, text: '' };
    case 'open': return { type, target: '', again: false };
    case 'web': return { type, url: '', post: false, body: '' };
    case 'command': return { type, command: '', show: false };
    case 'close_app': return { type, app: '', force: false };
    case 'deck': return { type, op: 'brighter', level: 10 };
    case 'dial_next': return { type, dial: 0 };
    case 'obs': return { type, op: 'record', name: '' };
    case 'app_volume': return { type, app: '', change: 4 };
    case 'scroll': return { type, amount: -1, horizontal: false };
    case 'page': return { type, target: 'next' };
    case 'multi': return { type, steps: [] };
    case 'mic_mute': case 'stopwatch': case 'reset': case 'join': case 'unlock': return { type };
    case 'focus': return { type, work: 25, rest: 5, long: 15 };
    case 'timer': return { type, seconds: 600 };
    case 'midi': return { type, port: '', kind: 'note', channel: 1, number: 60, value: 127, step: 0 };
    case 'osc': return { type, host: '', port: 8000, address: '', args: '', step: 0 };
    case 'cycle': case 'random': return { type, steps: [{ type: 'none' }, { type: 'none' }] };
    case 'mouse': return { type, id: '', times: 1, speed: 100, ms: 0, clicks: 0 };
    case 'click': return { type, button: 'left', double: false };
    case 'window': return { type, op: 'minimize' };
    case 'sound_device': return { type, id: '', name: '', input: false };
    case 'sound': return { type, path: '', volume: 80 };
    default: return { type: 'none' };
  }
}

function actionEditor(obj, prop, opts, onChange) {
  const wrap = el('div');
  const draw = () => {
    wrap.replaceChildren();
    const a = obj[prop];
    const type = el('button', 'ghost picktype');
    type.append(el('span', '', typeName(a)), el('small', '', 'Change…'));
    type.onclick = () => pickAction(a.type === 'plugin' ? `plugin|${a.plugin}|${a.action}` : a.type, opts, (i) => {
      if (i.folder) return guarded(() => makeFolder(opts.at));
      if (i.live) { setField(obj, 'live', i.live); delete obj.live_opt; onChange(); return renderInspector(); }
      obj[prop] = i.make();
      // timers show themselves, and holding the key resets the ones that can be paused
      if (opts.live && KEY_ONLY.includes(obj[prop].type)) {
        delete obj.live; delete obj.live_opt;
        if (obj[prop].type !== 'timer' && !obj.hold) obj.hold = { type: 'reset' };
      }
      onChange();
      if (opts.live) renderInspector(); else draw();
    });
    wrap.append(type);
    if (a.type === 'plugin') wrap.append(pluginSettings(a, opts.at));
    if (a.type === 'hotkey') wrap.append(hotkeyEditor(a, onChange));
    if (a.type === 'media') {
      const s = el('select');
      for (const [u, t] of MEDIA) { const o = el('option', '', t); o.value = u; s.append(o); }
      s.value = a.usage;
      s.onchange = () => { a.usage = +s.value; onChange(); };
      field(wrap, 'Key', s);
    }
    if (a.type === 'text') {
      const t = el('textarea');
      t.value = a.text;
      t.placeholder = 'Text the deck types for you';
      t.oninput = () => { a.text = t.value; onChange(); };
      needs(t, () => !a.text);
      const l = field(wrap, a.paste ? 'Text' : 'Text (US keyboard characters)', t).previousSibling;
      wrap.append(el('label', '', 'How'), seg([[false, 'Type it'], [true, 'Paste it']], !!a.paste, (v) => { if (v) a.paste = true; else delete a.paste; l.textContent = v ? 'Text' : 'Text (US keyboard characters)'; onChange(); }));
      wrap.append(check('Press Enter after it', !!a.enter, (v) => { if (v) a.enter = true; else delete a.enter; onChange(); }));
      wrap.append(el('p', 'hint', 'Pasting is instant and takes any character and emoji. It uses the clipboard for a moment, then puts back the text or picture that was there.'));
    }
    if (a.type === 'open') {
      const row = el('div', 'inline');
      const t = el('input');
      t.value = a.target;
      t.placeholder = IS_MAC ? '/Applications/Safari.app or https://…' : IS_WIN ? 'C:\\Games\\game.exe or https://…' : '/usr/bin/firefox or https://…';
      t.oninput = () => { a.target = t.value; onChange(); };
      const b = el('button', 'ghost fixed', 'Browse…');
      b.onclick = async () => { const p = await invoke('pick_file', { images: false }); if (p) { a.target = t.value = p; if (opts.key) await programIcon(obj, p); onChange(); if (opts.key) renderInspector(); } };
      const dir = el('button', 'ghost fixed', 'Folder…');
      dir.title = 'Choose a folder to open';
      dir.onclick = async () => { const p = await invoke('pick_folder'); if (p) { a.target = t.value = p; onChange(); } };
      row.append(t, b, dir);
      needs(t, () => blankText(a.target));
      field(wrap, 'Program, file, folder or link', row);
      const l = el('label', 'inline');
      const cb = el('input');
      cb.type = 'checkbox';
      cb.className = 'fixed';
      cb.checked = !a.again;
      cb.onchange = () => { a.again = !cb.checked; onChange(); };
      l.append(cb, el('span', '', 'If it is already open, switch to it'));
      wrap.append(l);
    }
    if (a.type === 'midi') wrap.append(midiEditor(a, onChange));
    if (a.type === 'osc') wrap.append(oscEditor(a, onChange));
    if (a.type === 'web') {
      const t = el('input');
      t.value = a.url;
      t.placeholder = 'https://…';
      t.oninput = () => { a.url = t.value.trim(); onChange(); };
      field(wrap, 'Address', needs(t, () => blankText(a.url)));
      const b = el('textarea');
      b.value = a.body;
      b.placeholder = 'Text or JSON to send (may stay empty)';
      b.oninput = () => { a.body = b.value; onChange(); };
      b.hidden = !a.post;
      wrap.append(el('label', '', 'Kind'), seg([[false, 'GET'], [true, 'POST']], a.post, (v) => { a.post = v; b.hidden = !v; onChange(); }), b);
      wrap.append(el('p', 'hint', 'Calls the address in the background, for webhooks and smart home devices. The key flashes green if it worked and red if not.'));
    }
    if (a.type === 'command') {
      const t = el('textarea');
      t.value = a.command;
      t.spellcheck = false;
      t.placeholder = IS_MAC ? 'say hello' : IS_WIN ? 'ipconfig /flushdns' : 'notify-send hello';
      t.oninput = () => { a.command = t.value; onChange(); };
      field(wrap, 'Command', needs(t, () => blankText(a.command)));
      if (IS_WIN) wrap.append(check('Show its window', a.show, (v) => { a.show = v; onChange(); }));
      wrap.append(el('p', 'hint', 'Runs as if you typed it in a command prompt in your user folder. The key flashes green if it worked and red if not.'));
    }
    if (a.type === 'close_app') {
      const row = el('div', 'inline'), t = el('input');
      t.value = a.app;
      t.placeholder = IS_MAC ? 'Empty = the app in front, or e.g. Safari' : 'Empty = the app in front, or e.g. ' + (IS_WIN ? 'game.exe' : 'firefox');
      t.oninput = () => { a.app = t.value.trim(); onChange(); };
      const b = el('button', 'ghost fixed', 'Browse…');
      b.onclick = async () => { const p = await invoke('pick_file', { images: false }); if (p) { a.app = t.value = p.split(/[\\/]/).pop(); onChange(); } };
      row.append(t, b);
      field(wrap, 'App', row);
      wrap.append(check('Force it to quit', a.force, (v) => { a.force = v; onChange(); }));
      wrap.append(el('p', 'hint', 'Normally the app is asked to close, so it can still offer to save your work. Forcing it loses unsaved work.'));
    }
    if (a.type === 'deck') {
      const n = range(1, 100, a.level, (v) => { a.level = v; lab.textContent = text(); onChange(); });
      const text = () => (a.op === 'set' ? `Brightness: ${a.level}%` : `Step: ${a.level}%`);
      const lab = el('label', '', text());
      const s = el('select');
      for (const [v, x] of [['brighter', 'Brighter'], ['dimmer', 'Dimmer'], ['set', 'Set the brightness'], ['sleep', 'Screen off until the deck is touched']]) { const o = el('option', '', x); o.value = v; s.append(o); }
      s.value = a.op;
      const show = () => { lab.hidden = n.hidden = a.op === 'sleep'; lab.textContent = text(); };
      s.onchange = () => { a.op = s.value; show(); onChange(); };
      field(wrap, 'What to do', s);
      wrap.append(lab, n);
      show();
    }
    if (a.type === 'dial_next') {
      wrap.append(el('label', '', 'Dial'), seg([...new Set([...dialList(), a.dial])].map((d) => [d, `Dial ${d + 1}`]), a.dial, (v) => { a.dial = v; onChange(); }), el('p', 'hint', 'Add functions to the dial first: click it and choose "Add a function". To see the current one, set "Text that updates itself" to "What dial 1 does".'));
    }
    if (a.type === 'obs') {
      const s = el('select');
      for (const [v, t] of OBS_OPS) { const o = el('option', '', t); o.value = v; s.append(o); }
      s.value = a.op;
      s.onchange = () => { a.op = s.value; a.name = ''; onChange(); draw(); };
      field(wrap, 'OBS action', s);
      if (a.op === 'scene' || a.op === 'mute') {
        const t = el('input');
        t.value = a.name;
        t.placeholder = a.op === 'scene' ? 'Scene name' : 'For example Mic/Aux';
        const dl = el('datalist');
        dl.id = 'obs' + Math.random().toString(16).slice(2);
        t.setAttribute('list', dl.id);
        invoke('obs_lists').then((l) => l[a.op === 'scene' ? 'scenes' : 'inputs'].forEach((n) => { const o = el('option'); o.value = n; dl.append(o); })).catch(() => {});
        t.oninput = () => { a.name = t.value; onChange(); };
        field(wrap, a.op === 'scene' ? 'Scene' : 'Audio source', needs(t, () => blankText(a.name)));
        wrap.append(dl);
      }
      wrap.append(el('p', 'hint', 'Needs a one-time setup under Deck settings > OBS Studio.'));
    }
    if (a.type === 'app_volume') {
      const t = el('input');
      t.value = a.app;
      t.placeholder = 'Empty = the app in front, or e.g. Discord.exe';
      const dl = el('datalist');
      dl.id = 'apps' + Math.random().toString(16).slice(2);
      t.setAttribute('list', dl.id);
      invoke('audio_apps').then((l) => l.forEach((n) => { const o = el('option'); o.value = n; dl.append(o); })).catch(() => {});
      t.oninput = () => { a.app = t.value.trim(); onChange(); };
      field(wrap, 'App (the list shows apps with sound open now)', t);
      wrap.append(dl);
      const c = el('input');
      Object.assign(c, { type: 'number', min: -100, max: 100, value: a.change });
      c.oninput = () => { a.change = Math.round(Math.max(-100, Math.min(100, +c.value || 0))); onChange(); };
      field(wrap, 'Change in % (negative is quieter, 0 switches mute)', c);
    }
    if (a.type === 'scroll') {
      const s = el('select');
      for (const [v, t] of [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right']]) { const o = el('option', '', t); o.value = v; s.append(o); }
      s.value = a.horizontal ? (a.amount > 0 ? 'right' : 'left') : (a.amount > 0 ? 'up' : 'down');
      const n = el('input');
      Object.assign(n, { type: 'number', min: 1, max: 20, value: Math.abs(a.amount) || 1 });
      const set = () => {
        const k = Math.round(Math.max(1, Math.min(20, +n.value || 1)));
        a.horizontal = s.value === 'left' || s.value === 'right';
        a.amount = s.value === 'up' || s.value === 'right' ? k : -k;
        onChange();
      };
      s.onchange = n.oninput = set;
      field(wrap, 'Direction', s);
      field(wrap, 'Wheel steps', n);
    }
    if (a.type === 'page') {
      const s = el('select');
      for (const [v, t] of [['next', 'Next page'], ['prev', 'Previous page'], ['back', 'Back (last page)'], ['home', 'Home page']]) {
        const o = el('option', '', t); o.value = v; s.append(o);
      }
      for (const p of config.pages) { const o = own(el('option', '', '→ ' + (profiles().length > 1 ? profileName(p.profile) + ': ' : '') + (p.name || tr('Untitled')))); o.value = p.id; s.append(o); }
      const pg = Object.assign(el('optgroup'), { label: 'Profiles' });
      pg.append(option('profile-next', 'Next profile'), option('profile-prev', 'Previous profile'), ...profiles().map((x) => own(option('=' + x, '→ ' + profileName(x)))));
      s.append(pg);
      s.value = a.target;
      s.onchange = () => { a.target = s.value; onChange(); draw(); };
      field(wrap, 'Page or profile', needs(s, () => wants(a).length > 0));
      if (/^(=|profile-)/.test(a.target)) wrap.append(el('p', 'hint', profiles().length > 1 ? 'Opens the first page of that profile. All profiles are on the deck together, up to 64 pages.' : 'A profile is a set of pages. You have one so far: add another in the list above the pages on the left.'));
      const ids = Object.keys(config.decks).filter((id) => id !== 'unknown');
      if (ids.length > 1 || a.deck) {
        const d = el('select');
        d.append(option('', 'The deck with this key'), option('all', 'All decks'), ...ids.map((id) => option(id, deckName({ no: -1, caps: { id, model: 'Mac Deck' } }))));
        d.value = a.deck || '';
        d.onchange = () => { setField(a, 'deck', d.value); onChange(); };
        field(wrap, 'On', d);
      }
    }
    if (a.type === 'cycle' || a.type === 'random') wrap.append(listEditor(a, onChange));
    if (a.type === 'window') {
      const s = el('select');
      for (const [v, t] of WINDOW_OPS) { const o = el('option', '', t); o.value = v; s.append(o); }
      s.value = a.op;
      s.onchange = () => { a.op = s.value; onChange(); };
      field(wrap, 'What to do with the window in front', s);
    }
    if (a.type === 'mouse') {
      const rec = el('button', a.id ? 'ghost' : '', a.id ? 'Record again…' : 'Record…'), row = el('div', 'row');
      rec.onclick = () => recordMouse(a, () => { onChange(); draw(); });
      row.append(rec);
      if (a.id) wrap.append(el('p', 'hint', `The recording takes ${Math.max(1, Math.round(a.ms / 1000))} s and has ${a.clicks} click${a.clicks === 1 ? '' : 's'}.`));
      wrap.append(needs(row, () => !a.id));
      wrap.append(el('label', '', 'Play it'), seg([[true, 'A number of times'], [false, 'Until pressed again']], a.times > 0, (v) => { a.times = v ? 1 : 0; onChange(); draw(); }));
      if (a.times) {
        const n = el('input');
        Object.assign(n, { type: 'number', min: 1, max: 9999, value: a.times });
        n.oninput = () => { a.times = Math.min(9999, Math.max(1, Math.round(+n.value) || 1)); onChange(); };
        field(wrap, 'Times', n);
      }
      wrap.append(el('label', '', 'Speed'), seg([[50, '½×'], [100, '1×'], [200, '2×'], [400, '4×']], a.speed, (v) => { a.speed = v; onChange(); }));
      wrap.append(el('p', 'hint', 'Press the key again, or Esc, to stop it at any time. It clicks at the same places on the screen, so the windows have to be where they were.'));
    }
    if (a.type === 'click') {
      wrap.append(el('label', '', 'Button'), seg([['left', 'Left'], ['right', 'Right'], ['middle', 'Middle'], ['back', 'Back'], ['forward', 'Next']], a.button, (v) => { a.button = v; onChange(); }));
      wrap.append(el('label', '', 'Clicks'), seg([[false, 'Once'], [true, 'Twice']], a.double, (v) => { a.double = v; onChange(); }), el('p', 'hint', 'Clicks where the mouse pointer is.'));
    }
    if (a.type === 'sound_device') {
      wrap.append(el('label', '', 'Kind'), seg([[false, 'Speakers, headphones'], [true, 'Microphone']], a.input, (v) => { a.input = v; a.id = a.name = ''; onChange(); draw(); }));
      const s = el('select');
      const add = (v, t) => { const o = el('option', '', t); o.value = v; s.append(o); };
      add('', 'The next one in the list');
      if (a.id) add(a.id, a.name || 'Not connected now');
      s.value = a.id;
      invoke('sound_devices', { input: a.input }).then((l) => l.forEach(([id, name]) => { if (id !== a.id) add(id, name); })).catch(() => {});
      s.onchange = () => { a.id = s.value; a.name = a.id ? s.selectedOptions[0].textContent : ''; onChange(); };
      field(wrap, 'Switch to', s);
      wrap.append(el('p', 'hint', 'If Windows uses a separate device for calls, that one stays as it is. To switch between two devices, use "Alternate" with one action for each.'));
    }
    if (a.type === 'sound') {
      const row = el('div', 'inline');
      const t = el('input');
      t.value = a.path;
      t.placeholder = 'MP3 or WAV file';
      t.oninput = () => { a.path = t.value; onChange(); };
      const b = el('button', 'ghost fixed', 'Browse…');
      b.onclick = async () => { const p = await invoke('pick_file', { images: false, sounds: true }); if (p) { a.path = t.value = p; onChange(); } };
      row.append(t, b);
      needs(t, () => wants(a).length > 0);
      field(wrap, 'Sound file', row);
      field(wrap, 'Volume', range(0, 100, a.volume, (v) => { a.volume = v; onChange(); }));
      const md = el('select');
      for (const [v, x] of [['', 'Stop it'], ['restart', 'Start it again'], ['overlap', 'Play it on top'], ['loop', 'Stop it (repeats until then)'], ['hold', 'Nothing: it plays while I hold the key'], ['silence', 'This key only stops all sounds']]) { const o = el('option', '', x); o.value = v; md.append(o); }
      md.value = a.mode || '';
      md.onchange = () => { setField(a, 'mode', md.value); onChange(); };
      field(wrap, 'Another press while it plays', md);
      if (!IS_WIN) return;
      const fades = el('div', 'inline');
      for (const [f, x] of [['fade_in', 'in'], ['fade_out', 'out']]) {
        const n = el('input');
        Object.assign(n, { type: 'number', min: 0, max: 60, step: 0.5, value: a[f] || 0 });
        n.oninput = () => { a[f] = Math.max(0, Math.min(60, +n.value || 0)); onChange(); };
        fades.append(el('span', 'fixed', x), n);
      }
      field(wrap, 'Fade (seconds)', fades);
      const ds = el('select');
      const addD = (v, x) => { const o = el('option', '', x); o.value = v; ds.append(o); };
      addD('', 'The normal output');
      if (a.device) addD(a.device, a.device_name || 'Not connected now');
      ds.value = a.device || '';
      invoke('sound_devices', { input: false }).then((l) => l.forEach(([id, name]) => { if (id !== a.device) addD(id, name); })).catch(() => {});
      ds.onchange = () => { setField(a, 'device', ds.value); setField(a, 'device_name', ds.value ? ds.selectedOptions[0].textContent : ''); onChange(); };
      field(wrap, 'Play it on', ds);
    }
    if (a.type === 'mic_mute') wrap.append(el('p', 'hint', `Mutes your microphone in ${IS_MAC ? 'macOS' : IS_WIN ? 'Windows' : 'the system'}, so it works in every game and call app.`));
    if (a.type === 'focus') {
      const row = el('div', 'inline');
      for (const [f, t] of [['work', 'work'], ['rest', 'break'], ['long', 'long break']]) {
        const n = el('input');
        Object.assign(n, { type: 'number', min: 1, max: 600, value: a[f] });
        n.oninput = () => { a[f] = Math.round(Math.max(1, Math.min(600, +n.value || 1))); onChange(); };
        row.append(n, el('span', 'fixed', t));
      }
      field(wrap, 'Minutes', row);
      wrap.append(el('p', 'hint', 'Press to start or pause. Work and breaks follow each other by themselves, with a sound and a flash. Every fourth break is the long one.'));
    }
    if (a.type === 'stopwatch') wrap.append(el('p', 'hint', 'Press to start or stop.'));
    if (a.type === 'unlock') wrap.append(el('p', 'hint', 'While you hold this key, the keys marked "Needs the unlock key" work. They look dimmed until then. It also works on the deck without this app.'));
    if (a.type === 'reset') wrap.append(el('p', 'hint', 'Choose this for holding or double-pressing a key with a timer, focus timer or stopwatch.'));
    if (a.type === 'join') wrap.append(el('p', 'hint', config.calendar ? 'Opens the Zoom, Teams, Meet or Webex link of the next meeting in your calendar.' : 'Add the address of your calendar under Deck settings > Calendar first.'));
    if (a.type === 'timer') {
      const row = el('div', 'inline');
      const num = (v, max) => { const n = el('input'); Object.assign(n, { type: 'number', min: 0, max, value: v }); n.oninput = set; return n; };
      const set = () => { a.seconds = Math.max(1, Math.min(86399, Math.round((+m.value || 0) * 60 + (+s.value || 0)))); onChange(); };
      const m = num(Math.floor(a.seconds / 60), 1439), s = num(a.seconds % 60, 59);
      row.append(m, el('span', 'fixed', 'min'), s, el('span', 'fixed', 's'));
      field(wrap, 'How long', row);
      const quick = el('div', 'row');
      for (const n of [1, 3, 5, 10, 15, 30, 60]) { const b = el('button', 'ghost', `${n} min`); b.onclick = () => { m.value = n; s.value = 0; set(); }; quick.append(b); }
      wrap.append(quick);
      wrap.append(el('p', 'hint', 'Press to start, press again to stop. The key counts down, then flashes and plays a sound.'));
    }
    if (a.type === 'multi') wrap.append(multiEditor(a, onChange));
  };
  draw();
  return wrap;
}

function check(text, on, f) {
  const l = el('label', 'inline'), cb = el('input');
  Object.assign(cb, { type: 'checkbox', className: 'fixed', checked: on });
  cb.onchange = () => f(cb.checked);
  l.append(cb, el('span', '', text));
  return l;
}

function hotkeyEditor(a, onChange) {
  const box = el('div');
  const rec = el('button', 'ghost recorder', comboName(a.mods, a.keys));
  rec.title = 'Click, then press the shortcut';
  let recording = false;
  const stop = () => { recording = false; rec.classList.remove('rec'); rec.textContent = comboName(a.mods, a.keys); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const u = HID[e.code];
    if (!u) { toast('That key is not supported'); return stop(); }
    a.mods = (e.ctrlKey ? 1 : 0) | (e.shiftKey ? 2 : 0) | (e.altKey ? 4 : 0) | (e.metaKey ? 8 : 0);
    a.keys = [u];
    onChange();
    stop();
    drawMods();
  };
  rec.onclick = () => {
    if (recording) return stop();
    recording = true;
    rec.classList.add('rec');
    rec.textContent = 'Press the shortcut…';
    window.addEventListener('keydown', onKey, true);
  };
  field(box, 'Shortcut (click, then press it)', needs(rec, () => wants(a).length > 0));
  const mods = el('div', 'row');
  const drawMods = () => {
    mods.replaceChildren();
    MOD_NAMES.forEach((n, b) => {
      const l = el('label', 'inline');
      l.style.margin = '0';
      const cb = el('input');
      cb.type = 'checkbox';
      cb.checked = !!(a.mods & (1 << b));
      cb.onchange = () => { a.mods ^= 1 << b; onChange(); rec.textContent = comboName(a.mods, a.keys); };
      l.append(cb, el('span', '', n));
      mods.append(l);
    });
  };
  drawMods();
  box.append(el('p', 'hint', `Shortcuts the system grabs first (like ${IS_MAC ? 'Cmd+Tab' : IS_WIN ? 'Win+L' : 'Super+L'}) can be set with the boxes:`), mods);
  return box;
}

// The actions of an Alternate or Random action.
function listEditor(a, onChange) {
  const box = el('div');
  const draw = () => {
    box.replaceChildren(el('p', 'hint', a.type === 'cycle' ? 'The first press runs action 1, the next press action 2, and so on.' : 'Each press runs one of these by chance.'));
    a.steps.forEach((_, i) => {
      const st = el('div', 'step');
      const head = el('div', 'stephead');
      const x = el('button', 'ghost', '✕');
      x.onclick = () => { a.steps.splice(i, 1); onChange(); draw(); };
      head.append(el('span', '', `Action ${i + 1}`), x);
      st.append(head, actionEditor(a.steps, i, { noCycle: true }, onChange));
      box.append(st);
    });
    const add = el('button', 'ghost', '+ Add action');
    add.onclick = () => { a.steps.push({ type: 'none' }); onChange(); draw(); };
    box.append(add);
  };
  draw();
  return box;
}

function multiEditor(a, onChange) {
  const box = el('div');
  const draw = () => {
    box.replaceChildren();
    a.steps.forEach((s, i) => {
      const st = el('div', 'step');
      const head = el('div', 'stephead');
      head.append(el('span', '', `Step ${i + 1}`));
      const btns = el('span');
      const mk = (t, f, dis) => { const b = el('button', 'ghost', t); b.disabled = !!dis; b.onclick = f; btns.append(b); };
      mk('↑', () => { [a.steps[i - 1], a.steps[i]] = [a.steps[i], a.steps[i - 1]]; onChange(); draw(); }, i === 0);
      mk('↓', () => { [a.steps[i + 1], a.steps[i]] = [a.steps[i], a.steps[i + 1]]; onChange(); draw(); }, i === a.steps.length - 1);
      mk('✕', () => { a.steps.splice(i, 1); onChange(); draw(); });
      head.append(btns);
      st.append(head, actionEditor(s, 'action', { noMulti: true }, onChange));
      const d = el('input');
      d.type = 'number';
      d.min = 0;
      d.max = 60000;
      d.value = s.delay_ms;
      d.oninput = () => { s.delay_ms = Math.max(0, Math.min(60000, +d.value || 0)); onChange(); };
      field(st, 'Then wait (milliseconds)', d);
      box.append(st);
    });
    const add = el('button', 'ghost', '+ Add step');
    add.onclick = () => { a.steps.push({ action: { type: 'hotkey', mods: 0, keys: [] }, delay_ms: 50 }); onChange(); draw(); };
    box.append(add);
  };
  draw();
  return box;
}

// ---------------- status ----------------
function renderStatus() {
  const s = $('#status');
  if (status.connected) {
    s.textContent = status.caps && status.caps.needs_board ? 'V4 connected: it needs its board file' : status.info && status.info.safe_mode ? 'Deck connected (safe mode)' : status.wireless ? (status.port.startsWith('ble:') ? 'Deck connected by Bluetooth' : 'Deck connected by Wi-Fi') : 'Deck connected';
    s.className = 'pill ' + (status.info && status.info.safe_mode ? 'bad' : 'ok');
  } else {
    s.textContent = 'Deck not connected';
    s.className = 'pill bad';
  }
  const up = $('#updateDeck');
  const board = !!(status.connected && status.caps && status.caps.needs_board);
  up.hidden = !(status.new_firmware || status.updating || status.repairable || board);
  up.disabled = !!status.updating;
  up.textContent = status.updating ? status.updating + '…' : board ? 'Send the board file' : status.repairable ? 'Repair the deck' : 'Update the deck';
  const sy = $('#sync');
  sy.hidden = !status.syncing;
  if (status.syncing) {
    sy.querySelector('span').style.width = (100 * status.sync_done / Math.max(1, status.sync_total)) + '%';
    sy.querySelector('em').textContent = `Sending to deck ${status.sync_done}/${status.sync_total}`;
  }
  if (status.error && status.error !== renderStatus.lastErr) toast(status.error, true);
  renderStatus.lastErr = status.error;
}

// The keys of another deck, or of this one with other firmware.
function showSize() {
  if ((sel.kind === 'key' && !keyNo(sel.index)) || (sel.kind === 'dial' && sel.index >= size().dials)) sel = { kind: 'key', index: 0 };
  renderAll();
}

function renderAll() {
  const same = JSON.stringify(settled()) === savedPages;
  config.pages.forEach(makeRoom);
  if (same) savedPages = JSON.stringify(settled());   // room for more keys is nothing to undo
  renderDecks();
  renderPages();
  renderGrid();
  renderInspector();
  renderStatus();
}

// ---------------- start ----------------
async function init() {
  const s = await invoke('get_state');
  config = s.config;
  status = s.status;
  await langStart(config.language).catch(() => {});
  s.decks.forEach(keepStatus);
  savedPages = JSON.stringify(config.pages);
  await startPlugins();
  pageIdx = Math.min(status.page || 0, config.pages.length - 1);
  renderAll();

  listen('status', (e) => {
    const before = decks.length;
    keepStatus(e.payload);
    if (before !== decks.length || realDecks().length > 1) renderDecks();
    if (e.payload.no !== status.no) return;
    const was = status;
    const old = JSON.stringify(size());
    status = e.payload;
    renderStatus();
    if (old !== JSON.stringify(size())) showSize();
    if (was.updating && !status.updating && status.connected && !status.error && !status.new_firmware) toast('The deck is up to date');
    if (!status.updating) guideStatus(was);
    if (was.page !== status.page || was.connected !== status.connected) renderPages();
    if (sel.kind === 'settings' && (was.connected !== status.connected || was.syncing !== status.syncing || was.wifi.state !== status.wifi.state || was.caps?.home !== status.caps?.home)) renderInspector();
  });
  listen('deck-selected', (e) => selectDeck(e.payload, true));
  // Closing within the save delay must not lose the last edit.
  window.__TAURI__.window.getCurrentWindow().onCloseRequested(async (e) => {
    if (titleTimer) await titleTimer.flush();
    if (dirty()) {
      e.preventDefault();
      if (await ask()) window.__TAURI__.window.getCurrentWindow().destroy();
      return;
    }
    if (saveTimer) await save();
  });
  listen('brightness', (e) => {
    config.brightness = e.payload;
    if (sel.kind === 'settings') renderInspector();
  });
  listen('deck-key', (e) => {
    const [no, k, down] = e.payload;
    if (no !== status.no) return;
    if (guide.open) return guideKey(k, down);
    if (status.page !== pageIdx) return;
    const cell = document.querySelector(`#grid .key[data-key="${spots()[k]}"]`);
    if (cell) cell.classList.toggle('pressed', down);
  });
  const dialEvent = (name, inGuide, ms) => listen(name, (e) => {
    const [no, d, v] = e.payload;
    if (no !== status.no) return;
    if (guide.open) inGuide(d, v); else flash(`.dial[data-dial="${d}"]`, 'turn', ms);
  });
  dialEvent('deck-dial', guideDial, 150);
  dialEvent('deck-dial-press', guidePush, 250);

  // Pictures dragged in from the file manager land on the key under the pointer.
  listen('tauri://drag-over', (e) => {
    document.querySelectorAll('.key.drop').forEach((k) => k.classList.remove('drop'));
    const p = e.payload.position;
    const t = document.elementFromPoint(p.x / devicePixelRatio, p.y / devicePixelRatio);
    const k = t && t.closest('#grid .key');
    if (k) k.classList.add('drop');
  });
  listen('tauri://drag-leave', () => document.querySelectorAll('.key.drop').forEach((k) => k.classList.remove('drop')));
  listen('tauri://drag-drop', async (e) => {
    document.querySelectorAll('.key.drop').forEach((k) => k.classList.remove('drop'));
    const p = e.payload.position;
    const t = document.elementFromPoint(p.x / devicePixelRatio, p.y / devicePixelRatio);
    const k = t && t.closest('#grid .key');
    if (/\.streamDeckPlugin$/i.test(e.payload.paths[0] || '')) return installPlugin('look_at_plugin', { path: e.payload.paths[0] });
    if (!k || !e.payload.paths.length) return;
    if (/\.(macdeck|macbuttons)$/i.test(e.payload.paths[0])) return importFile(e.payload.paths[0]).catch((x) => toast(String(x), true));
    const i = +k.dataset.key;
    if ((sel.kind !== 'key' || sel.index !== i) && !(await ask())) return;
    if (sel.index !== i) editOn = false;
    sel = { kind: 'key', index: i };
    await setPicture(i, e.payload.paths[0]);
    renderAll();
  });
  maybeOpenGuide();
  // brand new install with no deck yet: wait for it in the guide
  setTimeout(() => { if (!guide.open && !status.connected && !Object.keys(config.decks).length) openGuide(); }, 3000);
}

init().catch((e) => toast(`Failed to start: ${e}`, true));

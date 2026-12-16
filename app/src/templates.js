// Ready-made pages, shown when a page is added. Each is 15 keys and 2 dials in short form.
const TC = IS_MAC ? 8 : 1, ALT = 4, SHIFT = 2;   // Cmd or Ctrl
const hot = (mods, key) => ({ type: 'hotkey', mods, keys: [HID[key]] });
const med = (usage) => ({ type: 'media', usage });
const web = (target) => ({ type: 'open', target, again: false });
const prog = (win, mac) => web(IS_MAC ? mac : win);
const T = (title, icon, action, more) => ({ title, icon, action, ...more });
const L = (live, title, more) => ({ live, title, ...more });        // shows something
const W = (key) => (IS_WIN ? key : null);                           // only on Windows
const turn = (left, right, press) => ({ left, right, press: press || { type: 'none' } });
const MUTE = med(0xE2), PLAY = med(0xCD), NONE = { type: 'none' };
const VOL = turn(med(0xEA), med(0xE9), MUTE), TRACKS = turn(med(0xB6), med(0xB5), PLAY);
const PLAY_KEY = T('', 'play', PLAY, { on: '', onIcon: 'pause', onBg: '#14422c' });
const MIC_KEY = T('Mic', 'mic', { type: 'mic_mute' }, { on: 'Muted' }), MUTE_KEY = T('Sound', 'volume-2', MUTE, { on: 'Muted' });
const FOCUS_KEY = T('', '', { type: 'focus', work: 25, rest: 5, long: 15 }, { hold: { type: 'reset' } });
const obs = (op, name) => ({ type: 'obs', op, name: name || '' });

const TEMPLATES = [
  { name: 'Streaming', about: 'OBS scenes, recording, microphone and loudness', dials: [VOL, TRACKS], keys: [
    T('Go live', 'radio', obs('stream'), { on: 'LIVE' }), T('Record', 'circle-dot', obs('record'), { on: 'REC' }), T('Pause', 'pause', obs('pause')), T('Replay', 'rotate-ccw', obs('save_replay')), T('Camera', 'camera', obs('virtual_cam')),
    T('Scene 1', 'monitor', obs('scene', 'Scene'), { on: 'Scene 1' }), T('Scene 2', 'gamepad-2', obs('scene', 'Scene 2'), { on: 'Scene 2' }), T('Scene 3', 'coffee', obs('scene', 'Scene 3'), { on: 'Scene 3' }), MIC_KEY, MUTE_KEY,
    W(L('lufs')), L('ping'), L('cpu'), L('time24'), T('', '', { type: 'stopwatch' }, { hold: { type: 'reset' } })] },
  { name: 'Music', about: 'What is playing, with its cover, and everything to control it', dials: [VOL, TRACKS], keys: [
    T('', 'skip-back', med(0xB6)), PLAY_KEY, T('', 'skip-forward', med(0xB5)), L('cover', '', { action: PLAY }), L('song'),
    T('', 'volume-1', med(0xEA)), MUTE_KEY, T('', 'volume-2', med(0xE9)), L('volume', 'Volume'), W(L('level')),
    T('Spotify', 'eighth-notes', prog('spotify:', '/Applications/Spotify.app')), T('YouTube', 'circle-play', web('https://music.youtube.com')), null, null, L('time24')] },
  { name: 'Calls and meetings', about: 'Your next meeting, joining it, microphone and camera', dials: [VOL, turn(NONE, NONE)], keys: [
    L('meeting', '', { action: { type: 'join' } }), T('Join', 'video', { type: 'join' }), MIC_KEY, MUTE_KEY, L('time24'),
    T('Teams mute', 'mic-off', hot(TC | SHIFT, 'KeyM')), T('Teams cam', 'video-off', hot(TC | SHIFT, 'KeyO')), T('Zoom mute', 'mic-off', hot(IS_MAC ? 10 : ALT, 'KeyA')), T('Zoom cam', 'video-off', hot(IS_MAC ? 10 : ALT, 'KeyV')), T('Meet mute', 'mic-off', hot(TC, 'KeyD')),
    T('Share', 'screen-share', hot(IS_MAC ? 10 : ALT, 'KeyS')), IS_WIN || IS_MAC ? T('Notes', 'notebook-pen', prog('notepad.exe', '/System/Applications/Notes.app')) : null, T('Be back', 'coffee', { type: 'text', text: 'Be right back', enter: true }), FOCUS_KEY, L('date')] },
  { name: 'Computer monitor', about: 'Processor, memory, network, ping and weather at a glance', dials: [VOL, turn({ type: 'deck', op: 'dimmer', level: 4 }, { type: 'deck', op: 'brighter', level: 4 })], keys: [
    L('cpu'), W(L('gpu')), L('ram'), L('disk'), L('clock'), L('down'), L('up'), L('ping'), W(L('level')), W(L('lufs')),
    L('weather'), L('time24'), L('date'), T('Tasks', 'activity', IS_MAC ? web('/System/Applications/Utilities/Activity Monitor.app') : hot(3, 'Escape')), T('Lock', 'lock', { type: 'window', op: 'lock' })] },
  { name: 'Focus', about: 'Work in sessions with breaks, with your day around it', dials: [VOL, TRACKS], keys: [
    FOCUS_KEY, L('meeting', '', { action: { type: 'join' } }), L('clock'), L('date'), L('weather'),
    T('5 min', '', { type: 'timer', seconds: 300 }), T('10 min', '', { type: 'timer', seconds: 600 }), T('30 min', '', { type: 'timer', seconds: 1800 }), T('', '', { type: 'stopwatch' }, { hold: { type: 'reset' } }), MUTE_KEY,
    PLAY_KEY, T('Calendar', 'calendar', web('https://calendar.google.com')), T('Mail', 'mail', web('https://mail.google.com')), null, null] },
  { name: 'Everyday shortcuts', about: 'Copy, paste, undo, screenshots and windows', dials: [VOL, turn(hot(TC, 'Minus'), hot(TC, 'Equal'), hot(TC, 'Digit0'))], keys: [
    T('Copy', 'copy', hot(TC, 'KeyC')), T('Paste', 'clipboard-paste', hot(TC, 'KeyV')), T('Cut', 'scissors', hot(TC, 'KeyX')), T('Undo', 'undo-2', hot(TC, 'KeyZ')), T('Redo', 'redo-2', IS_MAC ? hot(10, 'KeyZ') : hot(1, 'KeyY')),
    T('Save', 'save', hot(TC, 'KeyS')), T('Find', 'search', hot(TC, 'KeyF')), T('Print', 'printer', hot(TC, 'KeyP')), T('All', 'square-dashed', hot(TC, 'KeyA')), T('New', 'file-plus', hot(TC, 'KeyN')),
    T('Screenshot', 'crop', { type: 'window', op: 'screenshot' }), T('Desktop', 'monitor', { type: 'window', op: 'desktop' }), T('Windows', 'layout-grid', { type: 'window', op: 'overview' }), T('Switch', 'arrow-left-right', { type: 'window', op: 'switch' }), T('Lock', 'lock', { type: 'window', op: 'lock' })] },
  { name: 'Browser', about: 'Tabs, reading and popular sites', dials: [!IS_WIN ? VOL : turn({ type: 'scroll', amount: 1, horizontal: false }, { type: 'scroll', amount: -1, horizontal: false }), turn(hot(1 | SHIFT, 'Tab'), hot(1, 'Tab'))], keys: [
    T('Back', 'arrow-left', IS_MAC ? hot(8, 'BracketLeft') : hot(ALT, 'ArrowLeft')), T('Forward', 'arrow-right', IS_MAC ? hot(8, 'BracketRight') : hot(ALT, 'ArrowRight')), T('Reload', 'refresh-cw', hot(TC, 'KeyR')), T('New tab', 'plus', hot(TC, 'KeyT')), T('Close tab', 'x', hot(TC, 'KeyW')),
    T('Reopen', 'rotate-ccw', hot(TC | SHIFT, 'KeyT')), T('Find', 'search', hot(TC, 'KeyF')), T('Bookmark', 'star', hot(TC, 'KeyD')), T('Bigger', 'zoom-in', hot(TC, 'Equal')), T('Smaller', 'zoom-out', hot(TC, 'Minus')),
    T('YouTube', 'circle-play', web('https://www.youtube.com')), T('Mail', 'mail', web('https://mail.google.com')), T('Maps', 'map', web('https://maps.google.com')), T('Reddit', 'message-circle', web('https://www.reddit.com')), T('Full screen', 'maximize', IS_MAC ? hot(9, 'KeyF') : hot(0, 'F11'))] },
  { name: 'Video editing', about: 'Common shortcuts of Premiere Pro, to change for your program', dials: [turn(hot(0, 'ArrowLeft'), hot(0, 'ArrowRight'), hot(0, 'Space')), turn(hot(0, 'Minus'), hot(0, 'Equal'))], keys: [
    T('Play', 'play', hot(0, 'Space')), T('Cut here', 'scissors', hot(TC, 'KeyK')), T('Mark in', 'log-in', hot(0, 'KeyI')), T('Mark out', 'log-out', hot(0, 'KeyO')), T('Delete', 'trash', hot(0, 'Delete')),
    T('Undo', 'undo-2', hot(TC, 'KeyZ')), T('Redo', 'redo-2', hot(TC | SHIFT, 'KeyZ')), T('Save', 'save', hot(TC, 'KeyS')), T('Export', 'share', hot(TC, 'KeyM')), T('Snap', 'magnet', hot(0, 'KeyS')),
    T('Select', 'mouse-pointer', hot(0, 'KeyV')), T('Marker', 'map-pin', hot(0, 'KeyM')), T('Text', 'type', hot(0, 'KeyT')), L('cpu'), L('ram')] },
  { name: 'Gaming', about: 'Voice, clips, ping and performance while you play', dials: [VOL, IS_MAC ? TRACKS : turn({ type: 'app_volume', app: IS_WIN ? 'Discord.exe' : 'Discord', change: -4 }, { type: 'app_volume', app: IS_WIN ? 'Discord.exe' : 'Discord', change: 4 }, { type: 'app_volume', app: IS_WIN ? 'Discord.exe' : 'Discord', change: 0 })], keys: [
    MIC_KEY, T('Deafen', 'headphones', hot(TC | SHIFT, 'KeyD')), W(T('Clip', 'clapperboard', hot(8 | ALT, 'KeyG'))), T('Screenshot', 'camera', IS_MAC ? hot(10, 'Digit3') : IS_WIN ? hot(8 | ALT, 'PrintScreen') : hot(0, 'PrintScreen')), T('Discord', 'messages-square', prog('discord:', '/Applications/Discord.app')),
    L('ping'), W(L('gpu')), L('cpu'), L('ram'), L('value', 'Rank'),
    T('', 'skip-back', med(0xB6)), PLAY_KEY, T('', 'skip-forward', med(0xB5)), L('song'), L('time24')] },
];

async function keyFrom(t) {
  const key = blankKey();
  if (!t) return key;
  Object.assign(key, { title: tr(t.title || ''), title_size: 26, action: clone(t.action || NONE) });
  if (t.bg) key.bg = t.bg;
  if (t.icon) Object.assign(key, { icon: t.icon, icon_color: t.color || '#ffffff' });
  if (t.live) key.live = t.live;
  if (t.live_opt) key.live_opt = t.live_opt;
  if (t.hold) key.hold = clone(t.hold);
  Object.assign(key, t.more);
  await makeOverlay(key);
  if (t.fx) await animateIcon(key, t.fx);
  if (t.on !== undefined) {
    const r = readyLook(key.action) || [];
    key.on = { ...clone(lookOf(key)), title: t.on, icon: t.onIcon || r[1] || t.icon, bg: t.onBg || (r[2] && r[2] !== '#000000' ? r[2] : '#1f4e8c') };
    delete key.on.design;
    if (key.on.icon) key.on.icon_color = '#ffffff';
    await makeOverlay(key.on);
    if (t.onFx && key.on.icon) await animateIcon(key.on, t.onFx);
  }
  return key;
}
const noDials = () => [volumeDial(), noDial()];
const emptyPage = (name) => ({ id: newId(), name, keys: emptyKeys(), dials: noDials(), apps: [] });

// A little picture of a page.
const TINY = { cpu: 'CPU', gpu: 'GPU', ram: 'RAM', time24: '12:30', time12: '12:30', clock: '◷', song: '♪', cover: '▣', lufs: 'LUFS', level: 'dB', date: 'Date', ping: 'Ping', weather: '☀', meeting: 'Next', disk: 'Disk', down: '↓', up: '↑', volume: 'Vol' };
function templateView(keys) {
  const m = el('div', 'tiny'), all = spots();
  // as they will be on this deck: what does not fit moves to the free places
  const free = all.filter((s) => !keys[s]), shown = all.map((s) => [s, keys[s]]);
  keys.forEach((t, i) => { if (t && !all.includes(i) && free.length) shown.find((x) => x[0] === free[0])[1] = keys[i], free.shift(); });
  m.style.setProperty('--cols', size().cols);
  for (const [, t] of shown) {
    const d = el('div', 'tk' + (t ? '' : ' none'));
    const f = t && t.icon && icons.find((x) => x[0] === t.icon);
    if (f) d.innerHTML = iconSvg(f[2], 'currentColor', 14);   // our own bundled file
    else if (t) d.textContent = (t.title || TINY[t.live] || { focus: '25:00', stopwatch: '0:00' }[(t.action || {}).type] || '').slice(0, 6);
    m.append(d);
  }
  return m;
}

function insertPage(p) {
  setField(p, 'profile', page().profile);
  pullIn(p.keys);
  config.pages.splice(pageIdx + 1, 0, p);
  bringPinned(p);
  pageIdx++;
  editOn = false;
  sel = { kind: 'key', index: 0 };
  changed({ pages: true });
  renderAll();
}

async function newPage() {
  if (config.pages.length >= 64) return toast('The deck holds up to 64 pages', true);
  await loadIcons();
  const [card, close] = dialog();
  const grid = el('div', 'templates');
  const tile = (name, about, view, make, remove) => {
    const b = el('button', 'choice');
    b.append(view, el('b', '', name), el('small', '', about));
    b.onclick = async () => { close(); insertPage(await make()); };
    if (remove) {
      const x = el('span', 'gone', '✕');
      x.title = 'Delete this template';
      x.onclick = (e) => { e.stopPropagation(); if (confirm(`Delete your template "${name}"? Pages made from it stay.`)) { remove(); newPage(); } };
      b.append(x);
    }
    grid.append(b);
  };
  let n = config.pages.length + 1;
  while (config.pages.some((p) => p.name === 'Page ' + n)) n++;
  tile('Empty page', 'Start from nothing', templateView([]), async () => emptyPage('Page ' + n));
  for (const t of config.templates || []) {
    tile(t.name, 'Your own template', templateView(t.keys.map((k) => (isEmpty(k) ? null : { ...k, title: k.title.trim() || (k.live ? '' : summary(k.action)) }))),
      async () => Object.assign(clone(t), { id: newId() }), () => { config.templates = config.templates.filter((x) => x !== t); changed({ grid: false }); });
  }
  for (const t of TEMPLATES) {
    tile(t.name, t.about, templateView(t.keys), async () => ({ ...emptyPage(t.name), keys: await Promise.all(Array.from({ length: 15 }, (_, i) => keyFrom(t.keys[i]))), dials: clone(t.dials) }));
  }
  const foot = el('div', 'foot'), x = el('button', 'ghost', 'Cancel');
  x.onclick = close;
  foot.append(el('p', 'hint', 'You can change everything on a template afterwards. To keep a page as your own template, right-click it in the list.'), el('span', 'spacer'), x);
  card.append(el('h1', '', 'New page: choose a template'), grid, foot);
}

function keepTemplate(p) {
  const t = clone(p);
  delete t.parent;
  delete t.profile;
  t.apps = [];
  config.templates = [...(config.templates || []).filter((x) => x.name !== t.name), t];
  changed({ grid: false });
  toast(`"${t.name || 'This page'}" is now a template. You find it under + Page.`);
}

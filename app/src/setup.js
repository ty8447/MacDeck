// The setup guide: opens the first time a deck is used with this app, or from Deck settings. It checks the
// screen, every key and every dial on the real deck, then helps make a first key. Which steps appear depends
// on what the deck says about itself (status.caps), so older and newer hardware share one guide.
const RGB = { idle: 0x18C6, down: 0x3BDF, ok: 0x2DAC, off: 0 };
const COLUMNS = [['white', 0xFFFF], ['red', 0xF800], ['green', 0x07E0], ['blue', 0x001F], ['yellow', 0xFFE0], ['magenta', 0xF81F], ['cyan', 0x07FF], ['orange', 0xFD20]];
const LINKS = { usb: 'USB cable', wifi: 'Wi-Fi', bluetooth: 'Bluetooth' };

const guide = {
  open: false, step: 0, steps: [], only: null,
  keys: [], failed: [], dials: [], pushes: [], made: null,
};

const deckInfo = () => (status.caps && config.decks[status.caps.id]) || { tested: '', dial_buttons: false };
function setDeckInfo(change) {
  if (!status.caps) return;
  config.decks[status.caps.id] = { ...deckInfo(), ...change };
  changed({ grid: false });
}
const hasPush = () => !!status.caps && (status.caps.dial_buttons === 'yes' || (status.caps.dial_buttons === 'optional' && deckInfo().dial_buttons));
const fill = (keys, color) => invoke('test_fill', { keys, color });
// The guide counts keys like the deck does, from 0 and row by row. Pages count spots, see size.js.
const allKeys = () => [...spots().keys()];
const bothDials = () => (size().dials === 2 ? 'both dials' : size().dials === 1 ? 'the dial' : 'the dials');

const wantsPush = () => !!status.caps && status.caps.dial_buttons !== 'no' && size().dials > 0;
function maybeOpenGuide() {
  if (guide.open || !status.connected || !status.caps || status.syncing || deckInfo().tested) return;
  openGuide();
}

function openGuide(only) {
  Object.assign(guide, { open: true, only: only || null, step: 0, keys: allKeys().map(() => ''), failed: [], dials: dialList().map(() => ({ right: 0, left: 0 })), pushes: dialList().map(() => false), made: null });
  guide.steps = only ? [only] : ['connect', 'screen', 'keys', ...(size().dials ? ['dials'] : []), ...(wantsPush() ? ['push'] : []), 'first', 'done'];
  $('#guide').hidden = false;
  enterStep();
}

function closeGuide(tested) {
  guide.open = false;
  $('#guide').hidden = true;
  invoke('deck_test', { on: false });
  if (tested) setDeckInfo({ tested });
  renderAll();
}

const today = () => new Date().toLocaleDateString('sv');   // 2026-12-15, in local time
const stepName = () => guide.steps[guide.step];

async function enterStep() {
  const s = stepName();
  const testing = ['screen', 'keys', 'dials', 'push'].includes(s);
  await invoke('deck_test', { on: testing });
  if (testing) paintDeck();
  drawGuide();
}

function paintDeck() {
  const s = stepName();
  if (s === 'screen') COLUMNS.slice(0, size().cols).forEach(([, c], i) => fill(allKeys().filter((k) => k % size().cols === i), c));
  else if (s === 'keys') {
    fill(allKeys().filter((k) => guide.keys[k] !== 'ok'), RGB.idle);
    fill(allKeys().filter((k) => guide.keys[k] === 'ok'), RGB.ok);
  } else fill(allKeys(), RGB.off);
}

function nextStep() {
  if (guide.step + 1 >= guide.steps.length) return closeGuide(guide.only ? null : today());
  guide.step++;
  enterStep();
}
function prevStep() { if (guide.step > 0) { guide.step--; enterStep(); } }

// ---------------- what the deck reports ----------------
function guideKey(k, down) {
  const s = stepName();
  if (s === 'keys') {
    if (down) guide.keys[k] = 'down';
    else if (guide.keys[k] === 'down') guide.keys[k] = 'ok';
    guide.failed = guide.failed.filter((x) => x !== k);
    fill([k], down ? RGB.down : RGB.ok);
    drawGuide();
    if (guide.keys.every((x) => x === 'ok')) setTimeout(() => stepName() === 'keys' && guide.keys.every((x) => x === 'ok') && nextStep(), 700);
  }
  if (s === 'first' && guide.made && spots()[k] === guide.made.index && down) { guide.made.pressed = true; drawGuide(); }
}

const dialDone = (d) => d.right >= 2 && d.left >= 2;
function guideDial(i, clicks) {
  if (stepName() !== 'dials') return;
  const now = guide.dials.findIndex((d) => !dialDone(d));
  if (now < 0) return;
  if (i !== now) { guide.hint = `That was dial ${i + 1}. Turn dial ${now + 1} for this step.`; return drawGuide(); }
  guide.hint = '';
  const d = guide.dials[i];
  if (d.right < 2) {
    if (clicks < 0 && d.right === 0) {
      // asked for right, got left: this dial is wired the other way round, so flip it
      flipDial(i);
      invoke('dial_setup', { invert: invertNow(), buttons: hasPush() });
      d.right = 1;
    } else if (clicks > 0) d.right += clicks;
  } else if (clicks < 0) d.left -= clicks;
  drawGuide();
  if (guide.dials.every(dialDone)) setTimeout(() => stepName() === 'dials' && nextStep(), 700);
}

function guidePush(i, down) {
  if (stepName() !== 'push' || down) return;
  guide.pushes[i] = true;
  drawGuide();
  if (guide.pushes.every(Boolean)) setTimeout(() => stepName() === 'push' && nextStep(), 700);
}

function guideStatus(was) {
  if (!guide.open) return maybeOpenGuide();
  if (!was.connected && status.connected) {
    // plugged back in: carry on where we were. The guide may have begun without a deck, or with a smaller one.
    if (guide.keys.length !== allKeys().length || guide.dials.length !== size().dials) {
      Object.assign(guide, { keys: allKeys().map(() => ''), failed: [], dials: dialList().map(() => ({ right: 0, left: 0 })), pushes: dialList().map(() => false) });
    }
    if (!guide.only) {
      const now = stepName();
      guide.steps = guide.steps.filter((s) => s !== 'dials' && s !== 'push');
      guide.steps.splice(guide.steps.indexOf('keys') + 1, 0, ...(size().dials ? ['dials'] : []), ...(wantsPush() ? ['push'] : []));
      guide.step = Math.max(0, guide.steps.indexOf(now));
    }
    return enterStep();
  }
  if (was.connected !== status.connected || JSON.stringify(was.caps) !== JSON.stringify(status.caps)) {
    if (status.connected && stepName() === 'screen') paintDeck();
    drawGuide();
  }
}

// ---------------- drawing ----------------
const TITLES = { connect: 'Connect', screen: 'Screen', keys: 'Keys', dials: 'Dials', push: 'Dial buttons', first: 'First key', done: 'Done' };

function drawGuide() {
  const g = $('#guide');
  g.replaceChildren();
  const card = el('div', 'card');
  if (guide.steps.length > 1) {
    const dots = el('ol', 'steps');
    guide.steps.forEach((s, i) => dots.append(el('li', i < guide.step ? 'past' : i === guide.step ? 'now' : '', TITLES[s])));
    card.append(dots);
  }
  const body = el('div', 'body');
  const foot = el('div', 'foot');
  card.append(body, foot);
  g.append(card);
  const back = guide.step > 0 ? el('button', 'ghost', 'Back') : null;
  if (back) { back.onclick = prevStep; foot.append(back); }
  if (!guide.only && stepName() !== 'done') {
    const skip = el('button', 'link', 'Skip setup');
    skip.onclick = () => closeGuide('skipped');
    foot.append(skip);
  }
  foot.append(el('span', 'spacer'));
  const next = (text, enabled = true) => { const b = el('button', '', text); b.disabled = !enabled; b.onclick = nextStep; foot.append(b); return b; };
  if (!status.connected && stepName() !== 'connect' && stepName() !== 'done') {
    body.append(el('h1', '', 'The deck was unplugged'), el('p', '', 'Plug it back in and the guide carries on from here.'));
    return;
  }
  DRAW[stepName()](body, foot, next);
}

// The deck, small.
function miniGrid() {
  const m = el('div', 'mini'), { cols, rows } = size();
  m.style.setProperty('--cols', cols);
  m.style.setProperty('--mini', Math.min(54, Math.floor(240 / rows) - 8) + 'px');
  return m;
}
function miniDeck(cls) {
  const m = miniGrid();
  for (const k of allKeys()) m.append(el('div', 'mk ' + cls(k), String(k + 1)));
  return m;
}

const DRAW = {
  connect(b, foot, next) {
    b.append(el('h1', '', 'Welcome to Mac Deck'));
    if (!status.connected) {
      b.append(el('p', '', 'Plug your deck into this computer with its USB cable. It is found by itself, no driver needed.'), el('div', 'wait', 'Looking for your deck…'));
      return next('Continue', false);
    }
    b.append(el('p', '', `Your deck is connected. The next steps take about two minutes: they check the screen, every key${size().dials ? ' and ' + bothDials() : ''}, then help you make your first key.`));
    const c = status.caps || {};
    const t = el('dl', 'facts');
    const row = (k, v) => t.append(el('dt', '', k), el('dd', '', v));
    row('Deck', c.model || 'Mac Deck');
    row('Connected by', LINKS.usb);
    row('Firmware', status.info.firmware);
    row('Keys', `${size().cols} x ${size().rows}`);
    if (size().dials) row('Dials', `${size().dials}` + (c.dial_buttons === 'yes' ? ', with push buttons' : c.dial_buttons === 'optional' ? ', push buttons if fitted' : ''));
    row('Storage', (status.info.storage_total / 1048576).toFixed(0) + ' MB for pictures');
    if ((c.links || []).length > 1) row('Can also use', c.links.slice(1).map((l) => LINKS[l] || l).join(', '));
    b.append(t);
    next('Start');
  },

  screen(b, foot, next) {
    b.append(el('h1', '', 'Check the screen'));
    b.append(el('p', '', 'Look at your deck. Each column has one colour, from left to right, and each square should fill its key with no dark edge.'));
    const row = miniGrid();
    for (const k of allKeys()) { const d = el('div', 'mk'); d.style.background = COLUMNS[k % size().cols][0]; row.append(d); }
    b.append(row);
    const l = status.caps && status.caps.layout;
    if (l && l[4]) {
      const box = el('details', 'align');
      box.open = guide.only === 'screen' || guide.aligning;
      box.ontoggle = () => (guide.aligning = box.open);
      box.append(el('summary', '', 'The squares are not lined up with the keys'));
      const grid = el('div', 'nudges');
      const set = (f) => { const v = [...status.caps.layout]; f(v); invoke('set_layout', { layout: v }); };
      const nudge = (label, less, more, f) => {
        const r = el('div', 'nudge');
        const bt = (t, d) => { const x = el('button', 'ghost', t); x.onclick = (e) => set((v) => f(v, d * (e.shiftKey ? 10 : 1))); return x; };
        r.append(el('span', '', label), bt(less, -1), bt(more, 1));
        grid.append(r);
      };
      nudge('Left / right', '←', '→', (v, d) => (v[0] += d));
      nudge('Up / down', '↑', '↓', (v, d) => (v[1] += d));
      nudge('Width of the grid', '−', '+', (v, d) => (v[2] += d));
      nudge('Height of the grid', '−', '+', (v, d) => (v[3] += d));
      nudge('Size of a square', '−', '+', (v, d) => { v[4] += d; v[5] += d; });
      box.append(el('p', 'hint', 'First move key 1 into place, then set the width and height so the far keys match, then the size. Hold Shift for larger steps. The deck remembers it.'), grid);
      b.append(box);
    }
    next(guide.only ? 'Done' : 'It looks right');
  },

  keys(b, foot, next) {
    const ok = guide.keys.filter((k) => k === 'ok').length;
    b.append(el('h1', '', 'Press every key once'));
    b.append(el('p', '', 'A key turns green on your deck and here when both its press and its release arrive. Nothing else happens while you test.'));
    b.append(miniDeck((k) => guide.keys[k]), el('p', 'count', `${ok} of ${allKeys().length}`));
    if (ok === allKeys().length) return next('Continue');
    const x = el('button', ok ? 'ghost' : 'link', ok ? 'The other keys do nothing' : 'No key responds');
    x.onclick = () => { guide.failed = allKeys().filter((k) => guide.keys[k] !== 'ok'); nextStep(); };
    foot.append(x);
  },

  dials(b, foot, next) {
    const i = guide.dials.findIndex((d) => !dialDone(d));
    b.append(el('h1', '', i < 0 ? `${bothDials().replace(/^./, (x) => x.toUpperCase())} work${size().dials === 1 ? 's' : ''}` : `Turn dial ${i + 1} to the ${guide.dials[i].right < 2 ? 'right' : 'left'}`));
    b.append(el('p', '', 'A few clicks are enough. If a dial counts the wrong way round, it is corrected here.'));
    const row = el('div', 'bigdials');
    guide.dials.forEach((d, n) => {
      const c = el('div', 'bigdial' + (dialDone(d) ? ' ok' : n === i ? ' now' : ''));
      c.append(el('b', '', `Dial ${n + 1}`), el('small', '', dialDone(d) ? 'Works' : n === i ? (d.right < 2 ? '→' : '←') : ''));
      row.append(c);
    });
    b.append(row);
    if (guide.hint) b.append(el('p', 'count', guide.hint));
    if (i < 0) return next('Continue');
    const x = el('button', 'link', `Dial ${i + 1} does nothing`);
    x.onclick = () => { guide.dials[i] = { right: 2, left: 2, failed: true }; if (guide.dials.every(dialDone)) nextStep(); else drawGuide(); };
    foot.append(x);
  },

  push(b, foot, next) {
    const choice = status.caps && status.caps.dial_buttons === 'optional';
    if (choice && !deckInfo().dial_buttons) {
      b.append(el('h1', '', 'Do your dials click when you push them down?'));
      b.append(el('p', '', 'Some decks are built with dials that only turn, others with dials that are also buttons. Both work. You can change this later in Deck settings.'));
      const r = el('div', 'choices');
      const opt = (t, d, f) => { const x = el('button', 'choice'); x.append(el('b', '', t), el('small', '', d)); x.onclick = f; r.append(x); };
      opt('They only turn', 'The dials have no button', nextStep);
      opt('Yes, they push', 'Test the buttons next', () => { setDeckInfo({ dial_buttons: true }); invoke('dial_setup', { invert: invertNow(), buttons: true }); drawGuide(); });
      b.append(r);
      return;
    }
    b.append(el('h1', '', 'Push each dial down once'));
    const row = el('div', 'bigdials');
    guide.pushes.forEach((p, n) => { const c = el('div', 'bigdial' + (p ? ' ok' : ' now')); c.append(el('b', '', `Dial ${n + 1}`), el('small', '', p ? 'Works' : 'Push')); row.append(c); });
    b.append(row);
    if (guide.pushes.every(Boolean)) return next('Continue');
    const x = el('button', 'link', choice ? 'Nothing happens: my dials only turn' : 'A dial button does nothing');
    x.onclick = () => { if (choice) { setDeckInfo({ dial_buttons: false }); invoke('dial_setup', { invert: invertNow(), buttons: false }); } else guide.pushFailed = true; nextStep(); };
    foot.append(x);
  },

  first(b, foot, next) {
    b.append(el('h1', '', 'Make your first key'));
    if (guide.made) {
      const m = guide.made;
      const p = el('div', 'preview');
      p.append(keyView(config.pages[0].keys[m.index], 160));
      b.append(p, el('p', 'count', m.pressed ? 'It works. That is all there is to it.' : `Now press key ${keyNo(m.index)} on your deck.`));
      return next(m.pressed ? 'Continue' : 'Skip this');
    }
    b.append(el('p', '', 'Pick something for it to do. You can change the picture, text and action at any time by clicking a key in the editor.'));
    const r = el('div', 'choices');
    const at = spots().find((s) => isEmpty(makeRoom(config.pages[0]).keys[s])), free = at === undefined ? -1 : at;
    for (const [t, d, bg, action] of [
      ['Play / pause', 'Music or video', '#1d6b45', { type: 'media', usage: 0xCD }],
      ['Mute', 'Sound on or off', '#7a2f4f', { type: 'media', usage: 0xE2 }],
      ['Web page', 'Opens your browser', '#234f9c', { type: 'open', target: 'https://www.google.com', again: false }],
      ['Copy', IS_MAC ? 'Cmd + C' : 'Ctrl + C', '#6a4b1c', { type: 'hotkey', mods: IS_MAC ? 8 : 1, keys: [6] }],
    ]) {
      const x = el('button', 'choice');
      x.append(el('b', '', t), el('small', '', d));
      x.disabled = free < 0;
      x.onclick = async () => {
        const key = Object.assign(blankKey(), { bg, title: t, title_pos: 'middle', action });
        await makeOverlay(key);
        letGo();
        config.pages[0].keys[free] = key;
        guide.made = { index: free, pressed: false };
        await save();
        invoke('show_page', { index: 0 });
        drawGuide();
      };
      r.append(x);
    }
    b.append(r);
    if (free < 0) b.append(el('p', 'hint', 'Your first page is already full, so you clearly know how this works.'));
    next('Skip this');
  },

  done(b, foot, next) {
    const bad = guide.dials.map((d, i) => (d.failed ? `dial ${i + 1}` : '')).concat(guide.failed.map((k) => `key ${k + 1}`), guide.pushFailed ? 'a dial button' : '').filter(Boolean);
    b.append(el('h1', '', bad.length ? 'Set up, with something to look at' : 'Your deck is ready'));
    b.append(el('p', '', bad.length ? `These did not respond: ${bad.join(', ')}. Check their solder joints and the cable between the boards, then run the test again from Deck settings.` : 'Everything you tested works.'));
    const auto = el('label', 'inline');
    const cb = el('input');
    cb.type = 'checkbox';
    invoke('get_autostart').then((v) => (cb.checked = v)).catch(() => {});
    cb.onchange = () => invoke('set_autostart', { on: cb.checked }).catch((e) => toast(String(e), true));
    auto.append(cb, el('span', '', 'Start Mac Deck with my computer (in the tray, no window)'));
    const st = el('label', 'inline');
    const sb = el('input');
    sb.type = 'checkbox';
    st.append(sb, el('span', '', 'Add a starter page with animated music, mute and browser keys'));
    b.append(auto, st);
    const tips = el('ul', 'tips');
    for (const t of ['Click a key or dial in the editor to change it. Drag a picture or GIF onto a key to use it.', 'Add pages on the left, then give a key the action "Go to a page".', 'Closing the window keeps the deck working. Mac Deck waits in the tray.']) tips.append(el('li', '', t));
    b.append(tips);
    const n = next('Open the editor');
    n.onclick = async () => {
      if (sb.checked) { try { await save(); config = await invoke('add_starter'); } catch (e) { toast(String(e), true); } }
      nextStep();
    };
  },
};

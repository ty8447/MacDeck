// What is changed on a key or dial waits here until it is saved. The page in the window already shows it, but
// saving, undo and the deck get the version from before: see settled().
let held = null;          // { page, kind, index, before }: the key or dial in the inspector, as it was last saved

const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort((a, b) => (a[0] < b[0] ? -1 : 1))) : x));
const listOf = (p, kind) => (kind === 'dial' ? p.dials : p.keys);
const heldItem = () => { const p = held && config.pages.find((x) => x.id === held.page); return p && listOf(p, held.kind)[held.index]; };
function dirty() {
  const now = heldItem();
  return !!now && canon(now) !== canon(held.before);
}
// All pages, without what is not saved yet.
function settled() {
  if (!dirty()) return config.pages;
  return config.pages.map((p) => (p.id !== held.page ? p : { ...p, [held.kind === 'dial' ? 'dials' : 'keys']: listOf(p, held.kind).map((x, i) => (i === held.index ? held.before : x)) }));
}
// Called whenever the inspector is drawn.
function hold() {
  if (sel.kind === 'settings') return;
  if (held && held.page === page().id && held.kind === sel.kind && held.index === sel.index) return;
  held = { page: page().id, kind: sel.kind, index: sel.index, before: clone(listOf(page(), sel.kind)[sel.index]) };
}
// For what takes effect at once, such as moving a key: the key as it is now counts as saved.
const letGo = () => { held = null; };

async function commit() {
  if (titleTimer) await titleTimer.flush();
  if (!dirty()) return;
  letGo();
  changed({ pages: true });
  renderInspector();
  await save();
}
function cancelEdit() {
  if (titleTimer) { clearTimeout(titleTimer.id); titleTimer = null; }
  if (!dirty()) return;
  const p = config.pages.find((x) => x.id === held.page);
  listOf(p, held.kind)[held.index] = clone(held.before);
  letGo();
  editOn = false;
  renderAll();
}

// Asks what to do with unsaved changes. True if there are none any more.
let asking = null;
function ask() {
  if (!dirty()) return Promise.resolve(true);
  if (asking) return asking;
  asking = new Promise((done) => {
    const [card, close] = dialog('ask', () => end(false));
    const end = (v) => { if (!asking) return; asking = null; close(); done(v); };
    const b = (cls, text, f) => { const x = el('button', cls, text); x.onclick = f; return x; };
    const foot = el('div', 'foot');
    const go = b('', 'Save', async () => { await commit(); end(true); });
    foot.append(b('ghost', 'Keep editing', () => end(false)), el('span', 'spacer'), b('ghost danger', "Don't save", () => { cancelEdit(); end(true); }), go);
    card.append(el('h1', '', `Save the changes to ${held.kind === 'dial' ? `dial ${held.index + 1}` : keyName(held.index)}?`), el('p', 'hint', 'They are not on the deck yet.'), foot);
    go.focus();
  });
  return asking;
}
const guarded = async (f) => { if (await ask()) return f(); };

// Everything that leads away from the key asks first, and then goes on.
const AWAY = '#grid .key:not(.sel), .dial:not(.sel), #pageList li, #pageTools button, #pageTools select, #found button, #pagePicture, header button, header select';
for (const kind of ['pointerdown', 'mousedown']) document.addEventListener(kind, (e) => {
  if (!e.target.closest(AWAY) || !dirty()) return;
  e.preventDefault();
  e.stopPropagation();
}, true);
document.addEventListener('click', (e) => {
  const t = e.target.closest(AWAY);
  if (!t || !dirty()) return;
  e.preventDefault();
  e.stopPropagation();
  ask().then((ok) => { if (ok) { if (t.tagName === 'SELECT') t.focus(); else t.click(); } });
}, true);
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest('#grid .key, #pageList li') || !dirty()) return;
  e.preventDefault();
  e.stopPropagation();
  ask();
}, true);
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's' || e.defaultPrevented || guide.open) return;
  e.preventDefault();
  commit();
});

// ---------------- the bar with Save and Cancel ----------------
function saveBar(box) {
  const bar = el('div', 'savebar'), note = el('p'), no = el('button', 'ghost cancel', 'Cancel'), yes = el('button', 'save', 'Save');
  no.title = 'Takes back what you changed since the last save';
  yes.title = 'Saves this and sends it to the deck (Ctrl+S)';
  no.onclick = cancelEdit;
  yes.onclick = commit;
  bar.append(note, no, yes);
  box.append(bar);
  drawSaveBar();
}
function drawSaveBar() {
  const bar = $('#inspector .savebar');
  if (!bar) return;
  const on = dirty(), miss = sel.kind === 'key' ? missing(page().keys[sel.index]) : sel.kind === 'dial' ? missingDial(page().dials[sel.index]) : [];
  bar.classList.toggle('on', on);
  bar.querySelector('.save').disabled = !on;
  bar.querySelector('.cancel').hidden = !on;
  const p = bar.querySelector('p');
  p.className = miss.length ? 'miss' : 'hint';
  p.textContent = miss.length ? `Still needed: ${miss.join(', ')}` : on ? 'Not saved yet' : 'No changes';
  const name = $('#inspector .preset span');
  if (name) name.textContent = presetName(page().keys[sel.index]);
  markNeeds();
}

// ---------------- what a key still needs ----------------
const blankText = (v) => !String(v || '').trim();
function wants(a) {
  if (!a) return [];
  switch (a.type) {
    case 'open': return blankText(a.target) ? ['program, file or link'] : [];
    case 'web': return blankText(a.url) ? ['web address'] : [];
    case 'osc': return blankText(a.address) ? ['OSC address'] : [];
    case 'text': return a.text ? [] : ['text'];
    case 'hotkey': return a.keys.length || a.mods ? [] : ['shortcut'];
    case 'command': return blankText(a.command) ? ['command'] : [];
    case 'mouse': return a.id ? [] : ['mouse recording'];
    case 'sound': return blankText(a.path) && a.mode !== 'silence' ? ['sound file'] : [];
    case 'obs': return ['scene', 'mute'].includes(a.op) && blankText(a.name) ? [a.op === 'scene' ? 'OBS scene' : 'OBS audio source'] : [];
    case 'page': return ['next', 'prev', 'back', 'home', 'profile-next', 'profile-prev'].includes(a.target) || (a.target[0] === '=' && profiles().includes(a.target.slice(1))) || config.pages.some((p) => p.id === a.target) ? [] : ['page'];
    case 'join': return config.calendar ? [] : ['calendar address (Deck settings)'];
    case 'plugin': return plugins.length && !pluginOf(a) ? ['plugin that is not installed'] : [];
    case 'multi': return a.steps.length ? a.steps.flatMap((s) => wants(s.action)) : ['at least one step'];
    case 'cycle': case 'random': return a.steps.some((s) => s.type !== 'none') ? a.steps.flatMap(wants) : ['at least one action'];
    default: return [];
  }
}
function missing(key) {
  const live = key.live === 'weather' ? (blankText(placeOf(key.live_opt).place) ? ['place for the weather'] : [])
    : key.live === 'value' ? (blankText(key.live_opt) ? ['web address'] : []) : key.live === 'meeting' && !config.calendar ? ['calendar address (Deck settings)'] : [];
  const wait = key.wait && (key.action || {}).type === 'none' ? ['what it does'] : [];
  return [...new Set([...live, ...wait, ...wants(key.action), ...wants(key.hold), ...wants(key.double), ...wants(key.triple)])];
}
const missingDial = (d) => [...new Set([d, ...(d.more || [])].flatMap((f) => [f.left, f.right, f.press, f.push_left, f.push_right]).flatMap(wants))];
// A field that has to be filled in shows it with a red outline while it is not.
function needs(input, test) { input.dataset.needs = ''; input.stillNeeds = test; return input; }
function markNeeds() { document.querySelectorAll('[data-needs]').forEach((i) => i.classList.toggle('need', i.stillNeeds())); }

// Keys of all pages that still need something, at the top of the page list.
function renderMissing() {
  const b = $('#missing'), all = [];
  settled().forEach((p, pi) => p.keys.forEach((k, i) => { if (keyNo(i) && missing(k).length) all.push([pi, i]); }));
  b.hidden = !all.length;
  b.textContent = `${all.length} key${all.length === 1 ? ' still needs' : 's still need'} something`;
  b.onclick = () => {
    // the next one after the one that is open
    const at = all.findIndex(([p, i]) => p === pageIdx && sel.kind === 'key' && i === sel.index), [p, i] = all[(at + 1) % all.length];
    pageIdx = p; editOn = false; sel = { kind: 'key', index: i };
    renderAll();
    const f = $('#inspector .need');
    if (f) { f.scrollIntoView({ block: 'center' }); f.focus(); }
  };
}

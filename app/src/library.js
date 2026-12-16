// Editor helpers that stand on their own: undo, the icon library, dragging keys, search and profiles.

// ---------------- undo: whole page lists, because they are small ----------------
const past = [], future = [];
let savedPages = '';      // the pages as last recorded
function record() {
  const now = JSON.stringify(config.pages);
  if (now === savedPages) return;
  past.push(savedPages);
  if (past.length > 100) past.shift();
  future.length = 0;
  savedPages = now;
  renderUndo();
}
async function travel(from, to) {
  if (titleTimer) await titleTimer.flush();
  if (saveTimer) await save();
  if (!from.length) return;
  const here = page().id;
  to.push(savedPages);
  savedPages = from.pop();
  config.pages = JSON.parse(savedPages);
  pageIdx = Math.max(0, config.pages.findIndex((p) => p.id === here));
  await save();
  renderUndo();
  renderAll();
}
const undo = () => travel(past, future);
const redo = () => travel(future, past);
function renderUndo() {
  $('#undo').disabled = !past.length;
  $('#redo').disabled = !future.length;
}
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || guide.open || e.defaultPrevented) return;
  const k = e.key.toLowerCase();
  if (k === 'f') { e.preventDefault(); $('#find').focus(); $('#find').select(); return; }
  // text fields have their own undo
  if (/^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName) && !/^(checkbox|range|color)$/.test(document.activeElement.type)) return;
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
});

// ---------------- icons ----------------
let icons = null;         // [name, search words, svg content], loaded when first needed
async function loadIcons() {
  if (!icons) icons = await (await fetch('icons.json')).json();
  return icons;
}
const iconSvg = (inner, color, size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

// Draws the look's icon as its picture, leaving room for a title at the top or bottom.
async function makeIcon(look) {
  const found = (await loadIcons()).find((i) => i[0] === look.icon);
  if (!found) return;
  const titled = !!look.title.trim() && look.title_pos !== 'middle';
  const size = titled ? 84 : 104, y = !titled ? 28 : look.title_pos === 'top' ? 60 : 16;
  const img = new Image();
  img.src = 'data:image/svg+xml,' + encodeURIComponent(iconSvg(found[2], look.icon_color || '#ffffff', size));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  c.getContext('2d').drawImage(img, (160 - size) / 2, y);
  const url = c.toDataURL('image/png');
  const id = await invoke('save_overlay', { pngBase64: url });
  urls.set(id, url);
  Object.assign(look, { image: id, fit: 'contain', padding: 0 });
}

async function pickIcon(look, done) {
  const all = await loadIcons();
  const box = $('#picker');
  box.replaceChildren();
  const card = el('div', 'card');
  const find = el('input');
  find.placeholder = 'Search icons, for example music, camera, game';
  const grid = el('div', 'icons');
  const note = el('p', 'hint');
  const close = () => { box.hidden = true; window.removeEventListener('keydown', esc, true); };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const draw = () => {
    const hits = (find.value.trim() ? search(find.value, all, (i) => [i[0], i[1]]) : all).map((i) => [i]);
    grid.replaceChildren();
    for (const [i] of hits.slice(0, 240)) {
      const b = el('button', 'ghost' + (i[0] === look.icon ? ' on' : ''));
      b.title = i[0].replace(/-/g, ' ');
      b.innerHTML = iconSvg(i[2], 'currentColor', 28);   // our own bundled file, never user text
      b.onclick = async () => { look.icon = i[0]; look.icon_color = look.icon_color || '#ffffff'; await makeIcon(look); close(); done(); };
      grid.append(b);
    }
    note.textContent = hits.length > 240 ? `${hits.length} icons. Type to narrow them down.` : hits.length ? `${hits.length} icons` : 'Nothing found. Try another word.';
  };
  find.oninput = draw;
  const foot = el('div', 'foot');
  const x = el('button', 'ghost', 'Cancel');
  x.onclick = close;
  foot.append(note, el('span', 'spacer'), x);
  card.append(find, grid, foot);
  box.append(card);
  box.onclick = (e) => { if (e.target === box) close(); };
  box.hidden = false;
  window.addEventListener('keydown', esc, true);
  draw();
  find.focus();
}

// ---------------- dragging keys: swap, or copy with Ctrl, also onto other pages ----------------
// Pointer events, because the window hands real drag and drop to the program for pictures from outside.
let drag = null;
document.addEventListener('pointerdown', (e) => {
  const cell = e.button === 0 && e.target.closest('#grid .key');
  if (cell) drag = { page: page().id, index: +cell.dataset.key, x: e.clientX, y: e.clientY, ghost: null };
});
const pageById = (id) => config.pages.find((p) => p.id === id);
function endDrag() {
  if (!drag) return;
  clearTimeout(drag.hover);
  if (drag.ghost) drag.ghost.remove();
  document.querySelectorAll('.key.drop, #pageList .drop').forEach((k) => k.classList.remove('drop'));
  drag = null;
}
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (!(e.buttons & 1)) return endDrag();
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
    const key = pageById(drag.page).keys[drag.index];
    drag.ghost = keyView(key, 84, liveSample(key), `${drag.page}.${drag.index}`);
    drag.ghost.classList.add('ghost-key');
    document.body.append(drag.ghost);
  }
  drag.ghost.style.left = e.clientX - 42 + 'px';
  drag.ghost.style.top = e.clientY - 42 + 'px';
  const over = document.elementFromPoint(e.clientX, e.clientY);
  const cell = over && over.closest('#grid .key'), li = over && over.closest('#pageList li[data-page]');
  document.querySelectorAll('.key.drop, #pageList .drop').forEach((k) => k.classList.remove('drop'));
  if (cell) cell.classList.add('drop');
  if (li) li.classList.add('drop');
  const id = li ? li.dataset.page : null;
  if (id !== drag.overPage) {
    // resting on a page opens it, so the key can go there
    clearTimeout(drag.hover);
    drag.overPage = id;
    if (id && id !== page().id) drag.hover = setTimeout(() => { if (drag) { pageIdx = config.pages.findIndex((p) => p.id === id); renderAll(); } }, 450);
  }
});
document.addEventListener('pointerup', (e) => {
  if (!drag || !drag.ghost) { drag = null; return; }
  const over = document.elementFromPoint(e.clientX, e.clientY);
  const cell = over && over.closest('#grid .key');
  const from = pageById(drag.page), i = drag.index;
  endDrag();
  // the click that follows must not select the key where the drag began
  const stop = (c) => c.stopPropagation();
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, true), 0);
  if (!cell || !from) return;
  const to = page(), j = +cell.dataset.key;
  if (to === from && i === j) return;
  if (e.ctrlKey || e.metaKey) to.keys[j] = clone(from.keys[i]);
  else if (from.keys[i].pinned || to.keys[j].pinned) return toast('A key that shows on every page stays in its place. Right-click it to change that', true);
  else [from.keys[i], to.keys[j]] = [to.keys[j], from.keys[i]];
  if (e.ctrlKey || e.metaKey) delete to.keys[j].pinned;
  editOn = false;
  sel = { kind: 'key', index: j };
  changed();
  renderAll();
});
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') endDrag(); });

// ---------------- search ----------------
function searchKeys(text) {
  const out = [];
  const add = (hit, words) => out.push({ ...hit, words });
  config.pages.forEach((p, pi) => {
    add({ page: pi, name: p.name || 'Untitled', about: 'Page' }, '');
    p.keys.forEach((k, i) => {
      const acts = [k.action, k.hold, k.double].filter(Boolean).map(summary).filter(Boolean).join(', ');
      const title = k.title.replace(/\n/g, ' ').trim();
      const shows = (LIVE.find((l) => l[0] === k.live) || [])[1] || '';
      if (title || acts || shows) add({ page: pi, sel: { kind: 'key', index: i }, name: title || acts || shows, about: `${p.name}, ${keyName(i)}` }, [acts, shows, k.icon || ''].join(' '));
    });
    p.dials.forEach((d, i) => {
      const acts = [d, ...(d.more || [])].flatMap((f) => [f.left, f.right, f.press]).filter(Boolean).map(summary).filter(Boolean).join(', ');
      if (acts) add({ page: pi, sel: { kind: 'dial', index: i }, name: acts, about: `${p.name}, dial ${i + 1}` }, 'dial');
    });
  });
  return search(text, out, (h) => [h.name, h.words]);
}
function renderSearch() {
  const text = $('#find').value.trim(), box = $('#found');
  box.hidden = !text;
  $('#pageTools').hidden = !!text;
  if (!text) return;
  box.replaceChildren();
  const hits = searchKeys(text);
  for (const h of hits.slice(0, 40)) {
    const b = el('button', 'ghost');
    b.append(el('b', '', h.name), el('small', '', h.about));
    b.onclick = () => { pageIdx = h.page; editOn = false; sel = h.sel || { kind: 'key', index: 0 }; $('#find').value = ''; renderSearch(); renderAll(); };
    box.append(b);
  }
  if (!hits.length) box.append(el('p', 'hint', 'No key, dial or page matches.'));
}

// ---------------- profiles and folders ----------------
const profileName = (p) => p || 'Main';
const profiles = () => [...new Set(config.pages.map((p) => p.profile || ''))];
function setField(o, f, v) { if (v) o[f] = v; else delete o[f]; }
// This page and all folders inside it.
function family(p) {
  const all = [p];
  for (let i = 0; i < all.length; i++) all.push(...config.pages.filter((x) => x.parent === all[i].id && !all.includes(x)));
  return all;
}
const depth = (p) => { let n = 0; for (let x = p; x.parent && (x = pageById(x.parent)) && n < 5;) n++; return n; };
// The order of the list: each page, then its folders.
function listed(profile) {
  const inIt = config.pages.filter((p) => (p.profile || '') === profile);
  const top = inIt.filter((p) => !p.parent || !inIt.some((x) => x.id === p.parent));
  return [...new Set(top.flatMap(family))];
}

// ---------------- keys on every page ----------------
const isEmpty = (k) => k.action.type === 'none' && !k.image && !k.title.trim() && !k.live && !k.on && k.bg.toLowerCase() === '#000000';
const sameProfile = (p) => config.pages.filter((x) => (x.profile || '') === (p.profile || ''));
function pin(i) {
  const key = page().keys[i];
  key.pinned = true;
  let kept = 0;
  for (const p of sameProfile(page())) if (p !== page()) { if (isEmpty(p.keys[i])) p.keys[i] = clone(key); else kept++; }
  changed(); renderInspector();
  toast(kept ? `Shown on every page where this place was free. ${kept} page${kept > 1 ? 's keep their' : ' keeps its'} own key there.` : 'This key is now on every page of the profile');
}
function unpin(i) {
  const key = page().keys[i];
  for (const p of sameProfile(page())) if (p !== page() && p.keys[i].pinned) p.keys[i] = blankKey();
  delete key.pinned;
  changed(); renderInspector();
}
// An edit of such a key counts for all pages.
function syncPinned() {
  page().keys.forEach((key, i) => {
    if (key.pinned) for (const p of sameProfile(page())) if (p !== page() && p.keys[i].pinned) p.keys[i] = clone(key);
  });
}
function bringPinned(to) {
  for (const p of sameProfile(to)) if (p !== to) p.keys.forEach((key, i) => { if (key.pinned && isEmpty(to.keys[i])) to.keys[i] = clone(key); });
}

// ---------------- one picture behind all keys ----------------
const partOf = (i) => (page().parts || [])[i];
async function choosePagePicture() {
  const path = await invoke('pick_file', { images: true });
  if (path) await setPagePicture(path);
}
async function setPagePicture(path) {
  const p = page();
  try {
    const [whole, parts] = await invoke('split_picture', { path });
    for (const a of [whole, ...parts]) urls.set(a.id, a.url);
    p.picture = whole.id;
    p.parts = [];
    spots().forEach((s, n) => (p.parts[s] = parts[n].id));
    p.parts = Array.from(p.parts, (x) => x || '');   // places this deck does not have
    changed({ pages: true }); renderInspector();
    toast('The picture shows behind every key that has no background colour of its own');
  } catch (e) { toast(String(e), true); }
}
function pictureMenu(e) {
  const m = $('#menu');
  m.replaceChildren();
  const item = (t, f) => { const b = el('button', '', t); b.onclick = () => { m.hidden = true; f(); }; m.append(b); };
  item('Choose another picture…', choosePagePicture);
  item('Remove the page picture', () => { delete page().picture; delete page().parts; changed({ pages: true }); renderInspector(); });
  m.style.left = e.clientX - 120 + 'px';
  m.style.top = e.clientY + 8 + 'px';
  m.hidden = false;
}

const FONTS = IS_MAC ? ['Helvetica Neue', 'Avenir Next', 'Futura', 'Georgia', 'Menlo', 'Impact', 'Marker Felt', 'Times New Roman', 'Courier New'] : ['Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Comic Sans MS', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Ink Free', 'Segoe Print', 'Segoe Script', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];
const functionName = (d, n) => d.name || dialSummary({ ...d, more: undefined, plugin: undefined }) || `Function ${n + 1}`;

// A key that opens a program and has no look yet gets the program's icon.
async function programIcon(key, path) {
  if (!/\.(exe|lnk)$/i.test(path) || key.image || key.title.trim()) return;
  const a = await invoke('program_icon', { path }).catch(() => null);
  if (!a) return;
  urls.set(a.id, a.url);
  Object.assign(key, { image: a.id, fit: 'contain', padding: 22 });
}

async function makeFolder(i) {
  if (config.pages.length >= 64) return toast('The deck holds up to 64 pages', true);
  const here = page(), key = here.keys[i], blank = !key.image && !key.title.trim() && key.bg.toLowerCase() === '#000000';
  if (blank) Object.assign(key, { title: 'Folder', icon: 'folder', icon_color: '#ffc95c', title_size: 26 });
  const back = Object.assign(blankKey(), { icon: 'arrow-left', title: 'Back', title_size: 26, action: { type: 'page', target: 'back' } });
  if (blank) await makeOverlay(key);
  await makeOverlay(back);
  const f = { id: newId(), name: key.title.replace(/\n/g, ' ').trim() || 'Folder', keys: [back, ...emptyKeys().slice(1)], dials: clone(here.dials), apps: [], parent: here.id };
  setField(f, 'profile', here.profile);
  key.action = { type: 'page', target: f.id };
  config.pages.push(f);
  bringPinned(f);
  pageIdx = config.pages.length - 1;
  editOn = false;
  sel = { kind: 'key', index: 1 };
  changed({ pages: true });
  renderAll();
  toast(`Folder "${f.name}" is ready. Fill it here.`);
}

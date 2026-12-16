// What is behind all keys of a page: one or two colours, a picture, a watermark. Drawn here as one picture and cut
// into a part for each key. The choices stay with the page, so they can be changed again.

// The area from the first to the last key on the deck's screen, in its pixels, and where the keys are in it.
function deckArea() {
  const { cols, rows } = size(), l = status.caps && status.caps.layout;
  const [sx, sy, w, h] = l && l[4] > 0 ? l.slice(2) : [cols > 1 ? 609 : 0, rows > 1 ? 296 : 0, 100, 100];
  const at = (n, all, span) => Math.floor((n * span) / Math.max(1, all - 1));
  return { w: sx + w, h: sy + h, keys: spots().map((_, n) => [at(n % cols, cols, sx), at(Math.floor(n / cols), rows, sy), w, h]) };
}
const newBackground = (image) => ({ v: 1, color: '#14233f', color2: '', way: 'down', image: image || '', dim: image ? 0 : 20, mark: { kind: '', text: '', icon: 'star', image: '', color: '#ffffff', alpha: 20, size: 60, tile: false } });
const MARK_FONT = '"Segoe UI", -apple-system, system-ui, sans-serif';

async function drawBackground(b, area) {
  const c = canvas(area.w, area.h), g = c.getContext('2d'), { w, h } = area;
  g.fillStyle = b.color;
  if (b.color2) {
    const [x, y] = { down: [0, h], right: [w, 0], slant: [w, h] }[b.way] || [0, h], k = g.createLinearGradient(0, 0, x, y);
    k.addColorStop(0, b.color);
    k.addColorStop(1, b.color2);
    g.fillStyle = k;
  }
  g.fillRect(0, 0, w, h);
  const pic = b.image && (await loadPicture(b.image));
  if (pic) {
    const k = Math.max(w / pic.width, h / pic.height);
    g.drawImage(pic, (w - pic.width * k) / 2, (h - pic.height * k) / 2, pic.width * k, pic.height * k);
    g.fillStyle = `rgba(0,0,0,${b.dim / 100})`;
    g.fillRect(0, 0, w, h);
  }
  const m = b.mark;
  if (!m.kind || (m.kind === 'text' && !m.text.trim())) return c;
  let art = null;
  if (m.kind === 'image') art = m.image && (await loadPicture(m.image));
  if (m.kind === 'icon') {
    art = canvas(320);
    const q = art.getContext('2d');
    q.drawImage(await sprite({ kind: 'icon', icon: m.icon }), 0, 0);
    q.globalCompositeOperation = 'source-in';
    q.fillStyle = m.color;
    q.fillRect(0, 0, 320, 320);
  }
  if (m.kind !== 'text' && !art) return c;
  g.globalAlpha = m.alpha / 100;
  g.fillStyle = m.color;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const wide = (s) => { if (art) return (art.width * s) / art.height; g.font = `800 ${s}px ${MARK_FONT}`; return g.measureText(m.text).width; };
  const one = (x, y, s) => { const k = wide(s); if (art) g.drawImage(art, x - k / 2, y - s / 2, k, s); else g.fillText(m.text, x, y); };
  if (!m.tile) {
    const s = (h * m.size) / 100;
    one(w / 2, h / 2, s * Math.min(1, (w * 0.96) / wide(s)));
  } else {
    const s = Math.max(16, (h * m.size) / 400), step = wide(s) + s, far = w + h;
    g.translate(w / 2, h / 2);
    g.rotate(-0.35);
    for (let y = -far / 2, n = 0; y < far / 2; y += s * 2, n++) for (let x = -far / 2 + (n % 2) * (step / 2); x < far / 2; x += step) one(x, y, s);
  }
  return c;
}

async function editBackground() {
  await loadIcons();
  const p = page(), b = p.design ? clone(p.design) : newBackground(p.picture), area = deckArea();
  const [card, close] = dialog('studio'), view = canvas(area.w, area.h), props = el('div', 'props');
  let turn = 0;
  const show = async () => {
    const me = ++turn, c = await drawBackground(b, area);
    if (me !== turn) return;
    const g = view.getContext('2d');
    g.clearRect(0, 0, area.w, area.h);
    g.globalAlpha = 0.2;   // nothing can be seen between the keys
    g.drawImage(c, 0, 0);
    g.globalAlpha = 1;
    for (const [x, y, w, h] of area.keys) { g.save(); g.beginPath(); g.roundRect(x, y, w, h, 12); g.clip(); g.drawImage(c, 0, 0); g.restore(); }
  };
  const color = (f, o = b) => { const i = el('input'); i.type = 'color'; i.value = o[f]; i.oninput = () => { o[f] = i.value; show(); }; return i; };
  const picture = async (o) => {
    const path = await invoke('pick_file', { images: true });
    if (!path) return;
    try { const a = await invoke('import_image', { path }); urls.set(a.id, a.url); o.image = a.id; draw(); } catch (e) { toast(String(e), true); }
  };
  const button = (text, f, cls = 'ghost') => { const x = el('button', cls, text); x.onclick = f; return x; };
  const draw = () => {
    props.replaceChildren();
    const m = b.mark, cr = el('div', 'row'), pr = el('div', 'row');
    cr.append(color('color'));
    if (b.color2) cr.append(color('color2'), button('One colour', () => { b.color2 = ''; draw(); }));
    else cr.append(button('Fade to a second colour', () => { b.color2 = '#4f2b6b'; draw(); }));
    field(props, 'Colour', cr);
    if (b.color2) props.append(el('label', '', 'Direction'), seg([['down', 'Down'], ['right', 'Right'], ['slant', 'Slanted']], b.way, (v) => { b.way = v; show(); }));
    pr.append(button(b.image ? 'Change picture…' : 'Choose picture…', () => picture(b)));
    if (b.image) pr.append(button('Remove', () => { b.image = ''; draw(); }, 'ghost danger'));
    field(props, 'Picture', pr);
    if (b.image) field(props, 'Darker, so the keys are easier to read', range(0, 90, b.dim, (v) => { b.dim = v; show(); }));
    props.append(el('label', '', 'Watermark'), seg([['', 'None'], ['text', 'Text'], ['icon', 'Icon'], ['image', 'Picture']], m.kind, (v) => { m.kind = v; draw(); }));
    if (m.kind === 'text') { const i = el('input'); i.value = m.text; i.maxLength = 40; i.placeholder = 'For example your name'; i.oninput = () => { m.text = i.value; show(); }; field(props, 'Text', i); }
    if (m.kind === 'icon') {
      const i = el('input'), list = el('div', 'icons few'), hits = () => list.replaceChildren(...(i.value.trim() ? search(i.value, icons, (n) => [n[0], n[1]]) : icons).slice(0, 24).map((n) => {
        const x = button('', () => { m.icon = n[0]; hits(); show(); }, 'ghost' + (n[0] === m.icon ? ' on' : ''));
        x.title = n[0].replace(/-/g, ' ');
        x.innerHTML = iconSvg(n[2], 'currentColor', 22);
        return x;
      }));
      i.placeholder = 'Search icons';
      i.oninput = hits;
      hits();
      props.append(i, list);
    }
    if (m.kind === 'image') props.append(button(m.image ? 'Change watermark…' : 'Choose watermark…', () => picture(m)));
    if (m.kind) {
      if (m.kind !== 'image') field(props, 'Colour of the watermark', color('color', m));
      field(props, 'How strong', range(5, 100, m.alpha, (v) => { m.alpha = v; show(); }));
      field(props, 'Size', range(10, 100, m.size, (v) => { m.size = v; show(); }));
      props.append(el('label', '', 'Place'), seg([[false, 'Once, in the middle'], [true, 'Repeated']], m.tile, (v) => { m.tile = v; show(); }));
    }
    show();
  };
  const use = async (pages) => {
    try {
      const [whole, parts] = await invoke('split_picture', { pngBase64: (await drawBackground(b, area)).toDataURL('image/png') });
      for (const a of [whole, ...parts]) urls.set(a.id, a.url);
      const cut = [];
      spots().forEach((s, n) => (cut[s] = parts[n].id));
      for (const x of pages) Object.assign(x, { picture: whole.id, parts: Array.from(cut, (v) => v || ''), design: clone(b) });   // '' for places this deck does not have
      close();
      changed({ pages: true });
      renderInspector();
    } catch (e) { toast(String(e), true); }
  };
  const foot = el('div', 'foot'), many = sameProfile(p);
  if (p.picture) foot.append(button('Remove background', () => { delete p.picture; delete p.parts; delete p.design; close(); changed({ pages: true }); renderInspector(); }, 'ghost danger'));
  foot.append(el('span', 'spacer'), button('Cancel', close));
  if (many.length > 1) foot.append(button(`Use on all ${many.length} pages`, () => { if (confirm(`Use this background on all ${many.length} pages of this profile? Undo brings back the ones they have.`)) use(many); }));
  foot.append(button('Use on this page', () => use([p]), ''));
  const cols = el('div', 'cols two'), stage = el('div', 'stage');
  stage.append(view, el('p', 'hint', 'It shows behind every key whose own background is black.'));
  cols.append(stage, props);
  card.append(el('h1', '', 'Page background'), cols, foot);
  draw();
}

// Icons that are made of layers and may move. A design is a small list of layers with effects or key frames; from it
// the editor draws the picture the deck shows. The design stays with the key, so it can be changed again later.
// Measures are in pixels of a 160 x 160 key, turns in degrees, times as parts of the whole loop.

const EFFECTS = [
  ['', 'None'], ['spin', 'Rotate'], ['back', 'Rotate backwards'], ['pulse', 'Grow and shrink'], ['beat', 'Heartbeat'], ['bounce', 'Bounce'],
  ['side', 'Move left and right'], ['updown', 'Move up and down'], ['across', 'Move through, left to right'], ['rise', 'Move through, upwards'],
  ['swing', 'Swing'], ['shake', 'Shake'], ['flip', 'Turn around'], ['orbit', 'Move in a circle'], ['blink', 'Blink'], ['fade', 'Fade in and out'],
  ['ripple', 'Grow and fade away'], ['rainbow', 'Change colors'], ['keys', 'My own, with key frames'],
];
const SHAPES = [['disc', 'Circle'], ['ring', 'Ring'], ['arc', 'Open ring'], ['box', 'Rounded square'], ['frame', 'Rounded frame'], ['bar', 'Bar'], ['bars', 'Sound bars (they move)'], ['dots', 'Three dots (they move)'], ...Object.entries(SCENES).map(([v, s]) => [v, `${s[0]} (moves)`])];
// The movements of a layer, one on top of the other. Designs from before 1.3 had one, in `fx`.
const movesOf = (l) => (l.fx ? [{ fx: l.fx, times: l.times, power: l.power, shift: l.shift }] : l.moves || []);
const hasFrames = (l) => movesOf(l).some((m) => m.fx === 'keys');
const POSE = ['x', 'y', 'size', 'turn', 'alpha'];
const newLayer = (kind, more) => ({ kind, color: '#ffffff', x: 80, y: 80, size: 104, turn: 0, alpha: 1, moves: [], ...more });
const newDesign = (layers, more) => ({ v: 1, ms: 2000, fps: 12, layers, ...more });
const movesAlone = (l) => l.kind === 'shape' && (['bars', 'dots'].includes(l.shape) || !!SCENES[l.shape]);
const isMoving = (d) => d.layers.some((l) => !l.off && (movesAlone(l) || movesOf(l).some((m) => m.fx !== 'keys' || (l.keys || []).length > 1)));
// One icon with at most one ready-made effect: the inspector itself can change that.
const simpleDesign = (d) => !!d && d.layers.length === 1 && d.layers[0].kind === 'icon' && movesOf(d.layers[0]).length < 2 && !hasFrames(d.layers[0]);

// Between key frames: gently from one to the next, and from the last one back to the first.
function poseAt(layer, t) {
  const base = Object.fromEntries(POSE.map((f) => [f, layer[f]])), keys = hasFrames(layer) ? [...(layer.keys || [])].sort((a, b) => a.at - b.at) : [];
  if (!keys.length) return base;
  let b = keys.findIndex((k) => k.at > t), a = (b < 0 ? keys.length : b) - 1;
  if (b < 0) b = 0;
  if (a < 0) a = keys.length - 1;
  const from = keys[a], to = keys[b], gap = (to.at - from.at + 1) % 1 || 1, u = Math.min(1, ((t - from.at + 1) % 1) / gap), e = u * u * (3 - 2 * u);
  return Object.fromEntries(POSE.map((f) => [f, from[f] + (to[f] - from[f]) * e]));
}
function moved(layer, t) {
  const p = { ...poseAt(layer, t), flip: 1, lift: 0, hue: null };
  for (const m of movesOf(layer)) move(p, m, t);
  return p;
}
function move(p, m, t) {
  const k = (m.power ?? 50) / 50, u = (((t + (m.shift || 0)) * (m.times || 1)) % 1 + 1) % 1, w = 2 * Math.PI * u, hump = (c, s) => Math.exp(-(((u - c) / s) ** 2));
  switch (m.fx) {
    case 'spin': p.turn += 360 * u; break;
    case 'back': p.turn -= 360 * u; break;
    case 'pulse': p.size *= 1 + 0.14 * k * Math.sin(w); break;
    case 'beat': p.size *= 1 + 0.2 * k * (hump(0.15, 0.06) + 0.7 * hump(0.36, 0.07)); break;
    case 'bounce': p.y -= 26 * k * Math.abs(Math.sin(w / 2)); break;
    case 'side': p.x += 22 * k * Math.sin(w); break;
    case 'updown': p.y += 18 * k * Math.sin(w); break;
    case 'across': p.x += (u - 0.5) * (160 + p.size); break;
    case 'rise': p.y -= (u - 0.5) * (160 + p.size); break;
    case 'swing': p.turn += 18 * k * Math.sin(w); p.lift = p.size / 2; break;
    case 'shake': p.turn += u < 0.5 ? 14 * k * Math.sin(16 * Math.PI * u) * Math.sin(2 * Math.PI * u) : 0; break;
    case 'flip': p.flip *= Math.cos(w); break;
    case 'orbit': p.x += 24 * k * Math.cos(w); p.y += 24 * k * Math.sin(w); break;
    case 'blink': p.alpha *= u < 0.5 ? 1 : Math.max(0, 1 - k); break;
    case 'fade': p.alpha *= 1 - Math.min(1, 0.85 * k) * (0.5 - 0.5 * Math.cos(w)); break;
    case 'ripple': p.size *= 0.35 + 0.85 * u; p.alpha *= 1 - u; break;
    case 'rainbow': p.hue = 360 * u; break;
  }
}

// ---------------- drawing ----------------
const sprites = new Map();   // what a layer looks like before it is colored and moved, 320 x 320
const spriteName = (l) => [l.kind, l.icon, l.image, l.text, l.font].join('|');
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h || w; return c; }
async function sprite(l) {
  const name = spriteName(l);
  if (sprites.has(name)) return sprites.get(name);
  const c = canvas(320), g = c.getContext('2d');
  if (l.kind === 'icon') {
    const found = (await loadIcons()).find((i) => i[0] === l.icon);
    if (found) { const i = new Image(); i.src = 'data:image/svg+xml,' + encodeURIComponent(iconSvg(found[2], '#ffffff', 320)); await i.decode(); g.drawImage(i, 0, 0, 320, 320); }
  } else if (l.kind === 'image') {
    const i = await loadPicture(l.image);
    if (i) { const k = 320 / Math.max(i.width, i.height); g.drawImage(i, 160 - (i.width * k) / 2, 160 - (i.height * k) / 2, i.width * k, i.height * k); }
  } else if (l.kind === 'text') {
    const lines = (l.text || ' ').split('\n').slice(0, 3), font = (n) => `700 ${n}px ${l.font ? `"${l.font}", ` : ''}"Segoe UI", -apple-system, system-ui, sans-serif`;
    let n = 300 / lines.length;
    g.font = font(n);
    n = Math.min(n, (n * 310) / Math.max(...lines.map((x) => g.measureText(x).width), 1));
    g.font = font(n); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    lines.forEach((x, i) => g.fillText(x, 160, 160 + (i - (lines.length - 1) / 2) * n * 1.1));
  }
  if (sprites.size > 300) sprites.clear();
  sprites.set(name, c);
  return c;
}
const loadDesign = (d) => Promise.all(d.layers.filter((l) => l.kind !== 'shape').map(sprite));
async function loadPicture(id) {
  const url = await assetUrl(id);
  if (!url) return null;
  const i = new Image();
  i.src = url;
  await i.decode().catch(() => {});
  return i.width ? i : null;
}

function drawShape(g, shape, t, color) {   // in a square from -160 to 160
  const round = (x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
  g.fillStyle = g.strokeStyle = color;
  g.lineWidth = 26; g.lineCap = 'round';
  if (SCENES[shape]) { g.save(); g.scale(3.2, 3.2); SCENES[shape][3](g, t, color); g.restore(); return; }
  if (shape === 'disc') { g.beginPath(); g.arc(0, 0, 155, 0, 7); g.fill(); }
  if (shape === 'ring') { g.beginPath(); g.arc(0, 0, 145, 0, 7); g.stroke(); }
  if (shape === 'arc') { g.beginPath(); g.arc(0, 0, 145, 0, 4.6); g.stroke(); }
  if (shape === 'box') { round(-155, -155, 310, 310, 60); g.fill(); }
  if (shape === 'frame') { round(-145, -145, 290, 290, 60); g.stroke(); }
  if (shape === 'bar') { round(-155, -28, 310, 56, 28); g.fill(); }
  if (shape === 'bars') [1, 2, 3, 1, 2].forEach((n, i) => { const h = 70 + 110 * (1 + Math.sin(2 * Math.PI * (n * t + i * 0.27))); round(-150 + i * 64, 150 - h, 44, h, 12); g.fill(); });
  if (shape === 'dots') [0, 1, 2].forEach((i) => { g.beginPath(); g.arc((i - 1) * 108, -70 * Math.max(0, Math.sin(2 * Math.PI * (2 * t - i * 0.14))), 36, 0, 7); g.fill(); });
}
const tinted = canvas(320);
// `room` is where a title needs its place: 'top', 'bottom' or ''. All sprites have to be loaded.
function drawDesign(g, d, t, room) {
  const px = g.canvas.width / 160;
  g.save();
  g.scale(px, px);
  if (room) { g.translate(80, room === 'top' ? 102 : 58); g.scale(0.8, 0.8); g.translate(-80, -80); }
  for (const l of d.layers) {
    if (l.off) continue;
    const p = moved(l, t), color = p.hue === null ? l.color : `hsl(${p.hue} 90% 62%)`;
    g.save();
    g.globalAlpha = Math.max(0, Math.min(1, p.alpha));
    g.translate(p.x, p.y - p.lift);
    g.rotate((p.turn * Math.PI) / 180);
    g.translate(0, p.lift);
    g.scale((Math.max(0, p.size) / 320) * p.flip, Math.max(0, p.size) / 320);
    if (l.kind === 'shape') drawShape(g, l.shape, t, color);
    else {
      let s = sprites.get(spriteName(l));
      if (s && l.kind !== 'image') {
        const c = tinted.getContext('2d');
        c.globalCompositeOperation = 'copy'; c.drawImage(s, 0, 0);
        c.globalCompositeOperation = 'source-in'; c.fillStyle = color; c.fillRect(0, 0, 320, 320);
        s = tinted;
      }
      if (s) g.drawImage(s, -160, -160);
    }
    g.restore();
  }
  g.restore();
}

// ---------------- making the picture ----------------
const MOST_FRAMES = 100;
const framesOf = (d) => (isMoving(d) ? Math.max(2, Math.min(MOST_FRAMES, Math.round((d.ms / 1000) * d.fps))) : 1);
const roomFor = (look) => (look.title.trim() && look.title_pos !== 'middle' ? look.title_pos : '');
async function bake(look) {
  const d = look.design, n = framesOf(d), room = roomFor(look), c = canvas(160), g = c.getContext('2d');
  await loadDesign(d);
  const frames = [];
  for (let i = 0; i < n; i++) {
    g.clearRect(0, 0, 160, 160);
    drawDesign(g, d, i / n, room);
    frames.push(c.toDataURL('image/png'));
  }
  let id;
  if (n === 1) { id = await invoke('save_overlay', { pngBase64: frames[0] }); urls.set(id, frames[0]); }
  else { const a = await invoke('save_animation', { frames, delayMs: Math.round(d.ms / n) }); id = a.id; urls.set(id, a.url); }
  d.room = room;
  delete look.icon; delete look.icon_color;
  Object.assign(look, { image: id, fit: 'contain', padding: 0 });
}
// A title came, went or moved: the design gives way.
const fitDesign = (look) => (look.design.room === roomFor(look) ? Promise.resolve() : bake(look));

// Gives one icon a ready-made effect, or stops it.
async function animateIcon(look, fx) {
  const old = look.design ? look.design.layers[0] : null, icon = old ? old.icon : look.icon, color = old ? old.color : look.icon_color || '#ffffff';
  if (!fx && (!old || (old.size === 104 && !old.turn))) {
    delete look.design;
    Object.assign(look, { icon, icon_color: color });
    return makeIcon(look);
  }
  look.design = { ...(look.design ? clone(look.design) : newDesign([])), layers: [{ ...(old ? clone(old) : newLayer('icon', { icon, color })), fx: undefined, moves: fx ? [{ fx }] : [] }] };
  await bake(look);
}

// What an animation takes on the deck: like render.rs, each frame only holds the rectangle that changed.
function deckBytes(d, look) {
  const [w, h] = (status.info && status.info.tile) || [100, 100], c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }), big = canvas(160), b = big.getContext('2d'), n = framesOf(d);
  let last = null, first = null, sum = 0;
  const step = (now) => {
    if (!last) sum += w * h * 2;
    else {
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let i = 0; i < now.length; i++) if (now[i] !== last[i]) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      if (x1 >= 0) sum += (x1 - x0 + 1) * (y1 - y0 + 1) * 2 + 10;
    }
    last = now;
  };
  for (let i = 0; i < n; i++) {
    b.clearRect(0, 0, 160, 160);
    drawDesign(b, d, i / n, roomFor(look));
    g.fillStyle = look.bg; g.fillRect(0, 0, w, h);
    g.drawImage(big, 0, 0, w, h);
    const p = g.getImageData(0, 0, w, h).data, now = new Uint16Array(w * h);
    for (let k = 0; k < now.length; k++) now[k] = ((p[k * 4] >> 3) << 11) | ((p[k * 4 + 1] >> 2) << 5) | (p[k * 4 + 2] >> 3);
    first = first || now;
    step(now);
  }
  if (n > 1) step(first);
  return sum;
}

// ---------------- ready-made moving icons ----------------
// `fx`: one movement, or several with a space between them. The first takes `times`, `power` and `shift`.
const mv = (fx, { times, power, shift, ...more } = {}) => ({ moves: (fx || '').split(' ').filter(Boolean).map((f, i) => ({ fx: f, ...(i ? {} : { ...(times && { times }), ...(power && { power }), ...(shift && { shift }) }) })), ...more });
const ic = (icon, color, fx, more) => newLayer('icon', { icon, color, ...mv(fx, more) });
const sh = (shape, color, fx, more) => newLayer('shape', { shape, color, ...mv(fx, more) });
const ANIMATED = (() => {
  const R = '#ff4d4d', G = '#3ddc84', B = '#4f9dff', Y = '#ffc93d', P = '#b98cff', O = '#ff9340', C = '#38d6e0', K = '#ff6fb1', V = '#ffffff';
  return [
    ['Recording', 'record obs live red dot', [sh('ring', R, 'ripple', { size: 120 }), sh('disc', R, 'pulse', { size: 52 })]],
    ['On air', 'live stream broadcast radio', [ic('radio', R, 'pulse')]],
    ['Live signal', 'stream wifi', [sh('ring', R, 'ripple', { size: 130 }), sh('ring', R, 'ripple', { size: 130, shift: 0.5 }), ic('radio-tower', V, '', { size: 60 })]],
    ['Sound bars', 'music equalizer audio spectrum', [sh('bars', G, '', { size: 96 })]],
    ['Sound bars, purple', 'music equalizer audio', [sh('bars', P, '', { size: 96 })]],
    ['Music', 'note song', [ic('eighth-notes', K, 'swing')]],
    ['Spinning record', 'vinyl disc song', [ic('disc-3', V, 'spin')]],
    ['Headphones', 'listen audio', [ic('headphones', C, 'beat')]],
    ['Speaker', 'volume loud', [ic('volume-2', B, 'pulse', { times: 2 })]],
    ['Muted', 'silent volume off', [ic('volume-x', R, 'shake')]],
    ['Microphone', 'talk voice', [ic('mic', G, 'pulse')]],
    ['Microphone off', 'muted voice', [ic('mic-off', R, 'blink', { power: 35 })]],
    ['Talking', 'voice chat dots', [ic('message-circle', B), sh('dots', V, '', { size: 46, y: 80 })]],
    ['Typing', 'dots wait chat', [sh('dots', V, '', { size: 90 })]],
    ['Loading', 'wait busy spinner', [ic('loader-circle', V, 'spin', { times: 2 })]],
    ['Working', 'wait ring progress', [sh('arc', B, 'spin', { size: 92, times: 2 }), sh('arc', C, 'back', { size: 58, times: 2 })]],
    ['Settings', 'gear cog options', [ic('settings', '#b8c0cc', 'spin')]],
    ['Two gears', 'cog machine automation', [ic('cog', O, 'spin', { x: 58, y: 62, size: 76 }), ic('cog', Y, 'back', { x: 108, y: 106, size: 60 })]],
    ['Refresh', 'sync reload update', [ic('refresh-cw', G, 'spin')]],
    ['Bell', 'alarm notification ring', [ic('bell', Y, 'swing', { times: 2 })]],
    ['Alarm', 'clock wake timer', [ic('alarm-clock', R, 'shake', { times: 2 })]],
    ['Phone', 'call ring', [ic('phone', G, 'shake', { times: 2 })]],
    ['Hang up', 'call end', [ic('phone-off', R, 'pulse')]],
    ['Hourglass', 'time wait timer', [ic('hourglass', Y, 'flip')]],
    ['Heart', 'like love health', [ic('heart', K, 'beat', { times: 2 })]],
    ['Star', 'favorite', [ic('star', Y, 'spin')]],
    ['Sparkles', 'magic new', [ic('sparkles', P, 'pulse', { times: 2 })]],
    ['Rainbow star', 'color party', [ic('star', V, 'rainbow')]],
    ['Fire', 'hot flame trending', [ic('flame', O, 'pulse', { times: 3, power: 60 })]],
    ['Lightning', 'power energy fast bolt', [ic('zap', Y, 'blink', { times: 2, power: 40 })]],
    ['Rocket', 'launch start boost', [ic('rocket', B, 'updown', { times: 2 })]],
    ['Rocket launch', 'fly start', [ic('rocket', O, 'rise', { turn: -45, size: 84 })]],
    ['Trophy', 'win game prize', [ic('trophy', Y, 'bounce', { times: 2 })]],
    ['Gamepad', 'game controller play', [ic('gamepad-2', P, 'swing')]],
    ['Dice', 'random game chance', [ic('dice-5', V, 'spin')]],
    ['Crosshair', 'aim target shoot game', [ic('crosshair', R, 'pulse', { times: 2 })]],
    ['Skull', 'dead game over', [ic('skull', V, 'updown')]],
    ['Ghost', 'game halloween', [ic('ghost', P, 'updown')]],
    ['Swords', 'fight battle game', [ic('swords', '#cdd5e0', 'shake')]],
    ['Coffee', 'break pause drink', [ic('coffee', O, 'swing', { power: 25 })]],
    ['Sun', 'weather day bright', [ic('sun', Y, 'spin')]],
    ['Moon', 'night sleep dark', [ic('moon', '#c9d4ff', 'swing')]],
    ['Rain', 'weather cloud', [ic('cloud-rain', B, 'updown', { power: 30 })]],
    ['Snow', 'weather cold winter', [ic('snowflake', C, 'spin')]],
    ['Wind', 'weather air', [ic('wind', C, 'side')]],
    ['Fan', 'air cool cooling', [ic('fan', C, 'spin', { times: 3 })]],
    ['Arrow right', 'next forward', [ic('arrow-right', V, 'side', { times: 2, power: 35 })]],
    ['Arrow left', 'back previous', [ic('arrow-left', V, 'side', { times: 2, power: 35 })]],
    ['Arrow passing', 'next forward through', [ic('chevrons-right', G, 'across')]],
    ['Download', 'save get', [ic('download', B, 'bounce', { times: 2, power: 35 })]],
    ['Upload', 'send share', [ic('upload', G, 'bounce', { times: 2 })]],
    ['Send', 'message paper plane mail', [ic('send', B, 'across', { size: 80 })]],
    ['Mail', 'message email', [ic('mail', V, 'shake')]],
    ['Camera', 'photo picture', [ic('camera', V, 'pulse')]],
    ['Film', 'video movie clip', [ic('clapperboard', Y, 'swing')]],
    ['Scan', 'screenshot capture', [ic('scan', C), sh('bar', C, 'updown', { size: 70, power: 70 })]],
    ['Eye', 'watch view look', [ic('eye', V, 'blink', { power: 45 })]],
    ['Warning', 'alert attention', [ic('triangle-exclamation-point', Y, 'blink', { times: 2, power: 40 })]],
    ['Siren', 'emergency alert police', [ic('siren', R, 'shake', { times: 2 })]],
    ['Done', 'check ok yes', [sh('disc', '#1f8a56', 'pulse', { size: 110 }), ic('check', V, '', { size: 70 })]],
    ['Lock', 'secure password', [ic('lock', Y, 'shake')]],
    ['Power', 'off shut down', [ic('power', R, 'fade', { power: 40 })]],
    ['Globe', 'web internet world', [ic('globe', B, 'flip')]],
    ['Wi-Fi', 'network internet', [ic('wifi', G, 'fade', { power: 45 })]],
    ['Activity', 'cpu load heartbeat', [ic('activity', G, 'fade', { power: 45 })]],
    ['Robot', 'bot assistant', [ic('bot', C, 'bounce', { times: 2, power: 30 })]],
    ['Coin', 'money pay', [ic('circle-dollar-sign', Y, 'flip')]],
    ['Gift', 'present bonus', [ic('gift', K, 'shake')]],
    ['Party', 'celebrate confetti', [ic('party-popper', K, 'swing', { times: 2 })]],
    ['Cat', 'animal pet', [ic('cat', O, 'swing')]],
    ['Dog', 'animal pet', [ic('dog', O, 'bounce', { times: 2, power: 30 })]],
    ['Planet', 'space orbit moon', [sh('disc', B, '', { size: 64 }), sh('disc', '#d7dde8', 'orbit', { size: 22, power: 100 })]],
    ['Comet', 'space star fly', [ic('star', Y, 'orbit spin pulse', { size: 70, power: 90 })]],
    ['Disco star', 'party colors', [ic('star', V, 'rainbow spin beat')]],
    ['Floating heart', 'love like', [ic('heart', K, 'updown swing beat')]],
    ['Tumbling dice', 'random game chance', [ic('dice-5', V, 'bounce spin', { times: 2 })]],
    ['Wobbling ghost', 'game halloween', [ic('ghost', P, 'side updown swing')]],
    ...Object.entries(SCENES).map(([shape, [name, words, color]]) => [name, words + ' demo', [sh(shape, color, '', { size: shape === 'plasma' ? 160 : 124 })], shape === 'filming' ? { fps: 8, ms: 1200 } : shape === 'plasma' ? { fps: 12, ms: 1400 } : { ms: ['globe', 'playing', 'shutter'].includes(shape) ? 1000 : 1400 }]),
  ].map(([name, words, layers, more]) => ({ name, words, design: newDesign(layers, more) }));
})();

// ---------------- choosing an icon ----------------
// Keeps the small canvases in a list moving while they can be seen.
function playAll(root) {
  const tick = (now) => {
    if (!root.isConnected) return;
    const box = root.getBoundingClientRect();
    for (const c of root.querySelectorAll('canvas')) {
      const r = c.getBoundingClientRect();
      if (!c.design || r.bottom < box.top || r.top > box.bottom) continue;
      const g = c.getContext('2d');
      g.clearRect(0, 0, c.width, c.height);
      drawDesign(g, c.design, (now % c.design.ms) / c.design.ms, '');
    }
    setTimeout(() => requestAnimationFrame(tick), 40);
  };
  requestAnimationFrame(tick);
}
let iconTab = 'still';
async function pickIcon(look, done) {
  const all = await loadIcons(), [card, close] = dialog();
  const find = el('input'), grid = el('div', 'icons'), note = el('p', 'hint'), foot = el('div', 'foot'), x = el('button', 'ghost', 'Cancel');
  find.placeholder = 'Search icons, for example music, camera, game';
  const draw = () => {
    grid.replaceChildren();
    grid.classList.toggle('moving', iconTab === 'moving');
    const text = find.value.trim();
    if (iconTab === 'moving') {
      const hits = text ? search(text, ANIMATED, (i) => [tr(i.name), `${i.name} ${i.words}`]) : ANIMATED;
      for (const a of hits) {
        const b = el('button', 'ghost'), c = canvas(96);
        b.title = a.name;
        c.design = a.design;
        loadDesign(a.design);
        b.append(c);
        b.onclick = async () => { look.design = clone(a.design); delete look.icon; delete look.icon_color; await bake(look); close(); done(); };
        grid.append(b);
      }
      note.textContent = hits.length ? `${hits.length} moving icons. Every still icon can move too: choose it, then its movement.` : 'Nothing found. Choose a still icon, then its movement.';
      return;
    }
    const hits = text ? search(text, all, (i) => [i[0], i[1]]) : all;
    for (const i of hits.slice(0, 240)) {
      const b = el('button', 'ghost' + (i[0] === look.icon ? ' on' : ''));
      b.title = i[0].replace(/-/g, ' ');
      b.innerHTML = iconSvg(i[2], 'currentColor', 28);   // our own bundled file, never user text
      b.onclick = async () => { delete look.design; look.icon = i[0]; look.icon_color = look.icon_color || '#ffffff'; await makeIcon(look); close(); done(); };
      grid.append(b);
    }
    note.textContent = hits.length > 240 ? `${hits.length} icons. Type to narrow them down.` : hits.length ? `${hits.length} icons` : 'Nothing found. Try another word.';
  };
  find.oninput = draw;
  x.onclick = close;
  foot.append(note, el('span', 'spacer'), x);
  card.append(seg([['still', 'Still icons'], ['moving', 'Moving icons']], iconTab, (v) => { iconTab = v; draw(); find.focus(); }), find, grid, foot);
  draw();
  playAll(grid);
  find.focus();
}

// ---------------- the icon editor ----------------
async function editIcon(look, done) {
  await loadIcons();
  const d = look.design ? clone(look.design) : newDesign([look.icon ? newLayer('icon', { icon: look.icon, color: look.icon_color || '#ffffff' })
    : look.image ? newLayer('image', { image: look.image, size: 160 }) : newLayer('icon', { icon: 'star', color: '#ffc93d' })]);
  const started = JSON.stringify(d), [card, close] = dialog('studio'), room = roomFor(look);
  let at = d.layers.length - 1, t = 0, playing = true, sized = null, grab = null;
  const now = () => d.layers[at];
  const left = el('div', 'layers'), mid = el('div', 'stage'), right = el('div', 'props');
  const view = canvas(320), g = view.getContext('2d'), marks = el('div', 'marks'), size = el('p', 'hint'), playBtn = el('button', 'ghost fixed', 'Pause');
  const time = range(0, 999, 0, (v) => { t = v / 1000; play(false); drawProps(); drawMarks(); });
  const play = (on) => { playing = on; playBtn.textContent = on ? 'Pause' : 'Play'; };
  playBtn.onclick = () => { play(!playing); drawProps(); drawMarks(); };
  const fresh = () => {
    loadDesign(d);
    clearTimeout(sized);
    sized = setTimeout(async () => {
      await loadDesign(d);
      if (!card.isConnected) return;
      const n = framesOf(d), kb = Math.round(deckBytes(d, look) / 1024);
      size.textContent = `${n === 1 ? 'A still picture' : `${n} pictures`}, about ${kb} KB on the deck.${kb > 600 ? ' That is a lot for one key: a shorter round, fewer pictures or a smaller movement takes less.' : ''}`;
    }, 300);
  };
  const keyAt = (make) => {
    const l = now();
    l.keys = l.keys || [];
    let k = l.keys.find((x) => Math.abs(x.at - t) < 0.02);
    if (!k && make) { k = { at: Math.round(t * 1000) / 1000, ...poseAt(l, t) }; l.keys.push(k); l.keys.sort((a, b) => a.at - b.at); drawMarks(); const rm = right.querySelector('.step .danger'); if (rm) rm.disabled = l.keys.length < 2; }
    return k;
  };
  const firstFrame = () => {
    const l = now();
    if (!(l.keys || []).length) l.keys = [{ at: 0, ...Object.fromEntries(POSE.map((f) => [f, l[f]])) }];
    t = 0.5; time.value = 500; play(false);
  };
  // the place where a change goes: a key frame at this time, or the layer itself
  const target = () => (hasFrames(now()) ? keyAt(true) : now());
  const drawMarks = () => {
    marks.replaceChildren();
    if (!now() || !hasFrames(now())) return;
    for (const k of now().keys || []) {
      const m = el('button', 'mark' + (!playing && Math.abs(k.at - t) < 0.02 ? ' on' : ''));
      m.style.left = k.at * 100 + '%';
      m.title = `Key frame at ${Math.round((k.at * d.ms) / 10) / 100} s`;
      m.onclick = () => { t = k.at; time.value = t * 1000; play(false); drawProps(); drawMarks(); };
      marks.append(m);
    }
  };
  const nameOf = (l) => ({ icon: (l.icon || '').replace(/-/g, ' '), image: 'Picture', text: `"${(l.text || '').split('\n')[0]}"`, shape: (SHAPES.find((s) => s[0] === l.shape) || ['', 'Shape'])[1].replace(/ \(.*/, '') }[l.kind]);
  // a list of icons in place of the properties, so the editor stays open
  const pickOne = () => new Promise((ok) => {
    const find = el('input'), grid = el('div', 'icons few'), x = el('button', 'ghost', 'Back');
    const draw = () => grid.replaceChildren(...(find.value.trim() ? search(find.value, icons, (n) => [n[0], n[1]]) : icons).slice(0, 120).map((i) => {
      const b = el('button', 'ghost');
      b.title = i[0].replace(/-/g, ' ');
      b.innerHTML = iconSvg(i[2], 'currentColor', 24);
      b.onclick = () => ok(i[0]);
      return b;
    }));
    find.placeholder = 'Search icons';
    find.oninput = draw;
    x.onclick = () => ok(null);
    right.replaceChildren(find, grid, x);
    draw();
    find.focus();
  });
  const drawLayers = () => {
    left.replaceChildren(el('h3', '', 'Layers, front to back'));
    d.layers.map((l, i) => [l, i]).reverse().forEach(([l, i]) => {
      const b = el('div', 'layer' + (i === at ? ' on' : '') + (l.off ? ' off' : '')), tools = el('span');
      const mk = (text, tip, f, off) => { const x = el('button', 'ghost', text); x.title = tip; x.disabled = !!off; x.onclick = (e) => { e.stopPropagation(); f(); all(); }; tools.append(x); };
      mk(l.off ? '◌' : '●', l.off ? 'Show' : 'Hide', () => { if (l.off) delete l.off; else l.off = true; });
      mk('↑', 'Further to the front', () => { [d.layers[i], d.layers[i + 1]] = [d.layers[i + 1], d.layers[i]]; at = i + 1; }, i === d.layers.length - 1);
      mk('✕', 'Remove', () => { d.layers.splice(i, 1); at = Math.max(0, at > i ? at - 1 : Math.min(at, d.layers.length - 1)); });
      b.append(el('b', '', nameOf(l)), tools);
      b.onclick = () => { at = i; all(); };
      left.append(b);
    });
    const add = el('div', 'row'), mk = (text, f) => {
      const b = el('button', 'ghost', text);
      b.disabled = d.layers.length >= 8;
      b.onclick = async () => { const l = await f(); if (l) { d.layers.push(l); at = d.layers.length - 1; } all(); };
      add.append(b);
    };
    mk('+ Icon', async () => { const i = await pickOne(); return i && newLayer('icon', { icon: i, size: 80 }); });
    mk('+ Picture', async () => {
      const path = await invoke('pick_file', { images: true });
      if (!path) return null;
      try { const a = await invoke('import_image', { path }); urls.set(a.id, a.url); return newLayer('image', { image: a.id }); } catch (e) { toast(String(e), true); return null; }
    });
    mk('+ Shape', () => newLayer('shape', { shape: 'disc', color: '#4f9dff' }));
    mk('+ Text', () => newLayer('text', { text: 'Text' }));
    if (now()) mk('Copy layer', () => ({ ...clone(now()), x: Math.min(150, now().x + 12) }));
    left.append(add);
  };
  const drawProps = () => {
    right.replaceChildren();
    const l = now();
    if (!l) return right.append(el('p', 'hint', 'Add a layer to begin.'));
    const p = hasFrames(l) ? poseAt(l, t) : l;
    if (l.kind === 'icon') { const b = el('button', 'ghost', 'Change icon…'); b.onclick = async () => { const i = await pickOne(); if (i) l.icon = i; all(); }; right.append(b); }
    if (l.kind === 'shape') { const s = el('select'); s.append(...SHAPES.map(([v, x]) => option(v, x))); s.value = l.shape; s.onchange = () => { l.shape = s.value; drawLayers(); fresh(); }; field(right, 'Shape', s); }
    if (l.kind === 'text') {
      const x = el('textarea'); x.value = l.text; x.oninput = () => { l.text = x.value; drawLayers(); fresh(); }; field(right, 'Text', x);
      const f = el('select'); f.append(option('', 'Standard font'), ...FONTS.map((n) => option(n, n))); f.value = l.font || ''; f.onchange = () => { if (f.value) l.font = f.value; else delete l.font; fresh(); }; field(right, 'Font', f);
    }
    if (l.kind !== 'image') { const c = el('input'); c.type = 'color'; c.value = l.color; c.oninput = () => { l.color = c.value; fresh(); }; field(right, 'Color', c); }
    const slide = (text, f, min, max, scale) => field(right, text, range(min, max, p[f] * scale, (v) => { if (hasFrames(l)) play(false); target()[f] = v / scale; fresh(); }));
    slide('Size', 'size', 8, 320, 1);
    slide('Turn', 'turn', -360, 360, 1);
    slide('Visibility', 'alpha', 0, 100, 100);
    right.append(el('p', 'hint', 'Drag in the picture to move the layer.'));
    const list = movesOf(l);
    delete l.fx; delete l.times; delete l.power; delete l.shift;
    l.moves = list;
    right.append(el('h3', '', 'Movements'));
    list.forEach((m, i) => {
      const st = el('div', 'step'), head = el('div', 'inline'), fx = el('select'), rm = el('button', 'ghost fixed', '✕');
      fx.append(...EFFECTS.filter(([v]) => v && (v !== 'keys' || m.fx === 'keys' || !hasFrames(l))).map(([v, x]) => option(v, x)));
      fx.value = m.fx;
      fx.onchange = () => { list[i] = { fx: fx.value }; if (fx.value === 'keys') firstFrame(); else play(true); all(); };
      rm.title = 'Remove this movement';
      rm.onclick = () => { list.splice(i, 1); all(); };
      head.append(fx, rm);
      st.append(head);
      right.append(st);
      if (m.fx === 'keys') {
        st.append(el('p', 'hint', 'Drag the slider under the picture to a moment, then move, turn or size the layer: that makes a key frame there. The layer moves smoothly from one to the next, and back to the first.'));
        const r = el('div', 'row'), add = el('button', 'ghost', 'Key frame here'), del = el('button', 'ghost danger', 'Remove key frame');
        add.onclick = () => { play(false); keyAt(true); all(); };
        del.disabled = playing || !keyAt(false) || l.keys.length < 2;
        del.onclick = () => { l.keys = l.keys.filter((k) => k !== keyAt(false)); all(); };
        r.append(add, del);
        st.append(r);
        return;
      }
      field(st, 'How often in one round', range(1, 8, m.times || 1, (v) => { m.times = v; fresh(); }));
      if (!['spin', 'back', 'across', 'rise', 'flip', 'ripple', 'rainbow'].includes(m.fx)) field(st, 'How strong', range(10, 100, m.power ?? 50, (v) => { m.power = v; fresh(); }));
      if (d.layers.length > 1 || list.length > 1) field(st, 'Start later than the others', range(0, 95, (m.shift || 0) * 100, (v) => { m.shift = v / 100; fresh(); }));
    });
    if (list.length < 6) {
      const add = el('select');
      add.append(option('', list.length ? '+ Add another movement' : '+ Add a movement'), ...EFFECTS.filter(([v]) => v && (v !== 'keys' || !hasFrames(l))).map(([v, x]) => option(v, x)));
      add.onchange = () => { list.push({ fx: add.value }); if (add.value === 'keys') firstFrame(); else play(true); all(); };
      right.append(add);
    }
  };
  const all = () => { drawLayers(); drawProps(); drawMarks(); fresh(); };

  // dragging a layer in the picture
  view.onpointerdown = (e) => {
    const l = now();
    if (!l) return;
    if (hasFrames(l)) play(false);
    const p = hasFrames(l) ? poseAt(l, t) : l;
    grab = { x: e.clientX, y: e.clientY, px: p.x, py: p.y };
    view.setPointerCapture(e.pointerId);
  };
  view.onpointermove = (e) => {
    if (!grab) return;
    const k = 160 / view.clientWidth / (room ? 0.8 : 1), to = target(), near = (v) => (Math.abs(v - 80) < 3 ? 80 : Math.round(Math.max(-40, Math.min(200, v))));
    to.x = near(grab.px + (e.clientX - grab.x) * k);
    to.y = near(grab.py + (e.clientY - grab.y) * k);
  };
  view.onpointerup = view.onpointercancel = () => { if (grab) { grab = null; all(); } };

  const round = () => `Length of one round: ${d.ms / 1000} s`, lab = el('label', '', round());
  const length = range(5, 60, d.ms / 100, (v) => { d.ms = v * 100; lab.textContent = round(); drawMarks(); fresh(); });
  const line = el('div', 'timeline'), bar = el('div', 'inline');
  line.append(time, marks);
  bar.append(playBtn, line);
  mid.append(view, bar, lab, length, el('label', '', 'Pictures per second'), seg([[8, '8, smallest'], [12, '12'], [20, '20, smoothest']], d.fps, (v) => { d.fps = v; fresh(); }), size);
  const foot = el('div', 'foot'), x = el('button', 'ghost', 'Cancel'), ok = el('button', '', 'Use this icon');
  x.onclick = () => { if (JSON.stringify(d) === started || confirm('Throw away your changes to this icon?')) close(); };
  ok.onclick = async () => {
    if (!d.layers.length) return toast('Add a layer first', true);
    ok.disabled = true;
    try { look.design = d; await bake(look); close(); done(); } catch (e) { toast(String(e), true); ok.disabled = false; }
  };
  foot.append(el('p', 'hint', 'The layers stay with the key, so you can open it here again.'), el('span', 'spacer'), x, ok);
  const cols = el('div', 'cols');
  cols.append(left, mid, right);
  card.append(el('h1', '', 'Icon editor'), cols, foot);
  all();
  let last = performance.now();
  const tick = (n) => {
    if (!view.isConnected) return;
    if (playing) { t = (t + (n - last) / d.ms) % 1; time.value = t * 1000; }
    last = n;
    g.fillStyle = look.bg;
    g.fillRect(0, 0, 320, 320);
    drawDesign(g, d, t, room);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// The two boards and the screen between them, to turn around and pull apart, drawn with WebGL and nothing else.
// Millimeters: x to the right, y up, z to the viewer; the front of the button board is at 1.6, its back at 0.
// view3d(canvas, {onBoard, FP, outline, holes, groups, apart}, onHover, onPick) returns {show, textures, look, mark, layer, layers, trace, frame, solo, spread, focus, SCREEN, RIBBON}.
'use strict';
function view3d(canvas, T, onHover, onPick) {
  const set = { antialias: true, alpha: true }, gl2 = canvas.getContext('webgl2', set), gl = gl2 || canvas.getContext('webgl', set); if (!gl) return null;
  const THICK = 1.6, make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const program = (v, f) => { const p = gl.createProgram(); gl.attachShader(p, make(gl.VERTEX_SHADER, v)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, f)); gl.linkProgram(p); return p; };
  const solid = program(`attribute vec3 p,n,c;attribute vec2 g;uniform mat4 m;uniform mat3 r;uniform vec2 sel;uniform float z;varying vec3 col;varying float hot;void main(){hot=sel.y>=0.&&abs(g.y-sel.y)<.5?1.:0.;gl_Position=m*vec4(p.xy,p.z+z,1.);vec3 q=r*n;float l=.42+.5*max(0.,dot(q,normalize(vec3(-.35,.55,.8))))+.16*max(0.,dot(q,normalize(vec3(.8,-.2,.3))));col=c*l;if(sel.y>=0.&&abs(g.y-sel.y)<.5)col=mix(col,vec3(.25,.6,1.),.45);if(sel.x>=0.&&abs(g.x-sel.x)<.5)col=mix(col,vec3(.45,.8,1.),.6);}`, 'precision mediump float;varying vec3 col;varying float hot;uniform float only;uniform vec3 tint;void main(){if(only>0.&&hot<.5)discard;gl_FragColor=only>0.?vec4(tint,1.)*only:vec4(col,1.);}');
  const pic = program('attribute vec3 p;attribute vec2 t;uniform mat4 m;uniform float z;varying vec2 u;void main(){gl_Position=m*vec4(p.xy,p.z+z,1.);u=t;}', 'precision mediump float;varying vec2 u;uniform sampler2D s;uniform float l;void main(){vec4 c=texture2D(s,u);if(c.a<.5)discard;gl_FragColor=vec4(c.rgb/c.a*l,1.);}');
  const buf = gl.createBuffer(), face = gl.createBuffer(), ties = gl.createBuffer(), path = gl.createBuffer(), tex = [0, 1, 2, 3].map(() => gl.createTexture()), ready = [false, false, false, false];
  let d = null, ranges = [], tied = 0, SCREEN = 900, RIBBON = 901, WAY = 902, wide = 0.5, boxes = [], rot = [0.35, -0.4], dist = 1, pan = [0, 0], sel = [-1, -1], through = false, hide = false, flight = 0, vis = [true, true, true], cords = [], ways = [], before = null, size = 200, queued = false;

  // ---------------------------------------------------------------- shapes
  const RGB = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), K = { black: RGB('#3b3f48'), steel: RGB('#c9ced6'), gold: RGB('#e0b95c'), tan: RGB('#a08060'), white: RGB('#ece9df'), dark: RGB('#555a64'), brown: RGB('#5d4330'), blue: RGB('#2d62b8'), mask: RGB('#15171b') };
  /** Boxes and round pieces of a part, as its data sheet draws it: y down, z up from the board. [x, y, z, w, h, d, color] or with 'z' as a cylinder */
  function pieces(p) {
    const f = T.FP[p.fp], [bw, bh, cx = 0, cy = 0] = f.body, h = f.h, box = (c, z = 0, t = h) => [cx, cy, z, bw, bh, t, c], ends = (c) => [[0, 0, 0.02, bw * 0.6, bh, h, c], [-bw * 0.4, 0, 0, bw * 0.2, bh + 0.02, h + 0.02, K.steel], [bw * 0.4, 0, 0, bw * 0.2, bh + 0.02, h + 0.02, K.steel]];
    const legs = () => f.pads.filter((q) => q[1] * q[1] + q[2] * q[2] > 1).map(([, x, y, w, l]) => [x * 0.93, y * 0.93, 0, w * 0.8, l * 0.8, 0.25, K.steel]), dot = () => { const q = f.pads[0]; return [Math.sign(q[1]) * (bw / 2 - 0.5), Math.sign(q[2]) * (bh / 2 - 0.5), h, 0.4, 0.4, 0.02, K.white, 'z']; };
    switch (p.fp) {
      case 'R0603': return ends(K.black);
      case 'C0603': case 'C0805': return ends(K.tan);
      case 'L4x4': return [box(K.dark)];
      case 'SOD-123': return [...legs(), box(K.black, 0.1), [-0.9, 0, h + 0.1, 0.4, bh, 0.01, K.steel]];
      case 'TS-1088': return [[0, 0, 0, 3.9, 3, 1.45, K.steel], [-2.2, 0, 0, 0.7, 1.4, 0.15, K.steel], [2.2, 0, 0, 0.7, 1.4, 0.15, K.steel], [0, 0, 1.45, 1.9, 1.9, 0.55, K.black, 'z']];
      case 'ESP32-S3-WROOM': return [[0, 0, 0, 18, 25.5, 0.8, K.black], [0, 2.4, 0.8, 16, 18, 2.3, K.steel], [-7.1, -5.6, 3.1, 0.8, 0.8, 0.02, K.dark, 'z'], ...[0, 1, 2, 3].map((i) => [-5 + i * 3.4, -9.7, 0.8, 0.5, 4, 0.05, K.gold])];
      case 'FH12-8S-0.5SH': return [[0, 0.6, 0, bw, 3.6, 1.6, K.white], [0, 3.2, 0.3, bw, 1.8, 1.7, K.brown]];
      case 'TE-2492111-40': case 'TE-2492111-50': return [[0, 0.75, 0, bw - 1.3, 2.8, 1.9, K.white], [0, 2.95, 0.4, bw, 1.6, 1.6, K.brown]];
      case 'USB4145': return [[0, 0, 0, 5.8, 3.16, 7.46, K.steel], [-2.9, 0, 0, 3.16, 3.16, 7.46, K.steel, 'z'], [2.9, 0, 0, 3.16, 3.16, 7.46, K.steel, 'z'], [0, 0, 7.46, 5.8, 2.5, 0.03, K.black], [-2.9, 0, 7.46, 2.5, 2.5, 0.03, K.black, 'z'], [2.9, 0, 7.46, 2.5, 2.5, 0.03, K.black, 'z'], [0, 0, 7.49, 6.2, 0.7, 0.02, K.dark]];
      case 'S2B-PH-SM4-TB': return [box(K.white), [0, 4.42, 1.2, 5.6, 0.05, 3.2, K.dark]];
      case 'PTS645V': return [[2.25, 1, 0, 7, 5.6, 7, K.dark], [2.25, -1.85, 0.4, 6.6, 0.3, 6.4, K.steel], [2.25, -3.9, 2.4, 3.4, 4, 3.4, RGB('#c63d32')]];
      case 'PIN-2': return [[-1.27, 0, 0, 0.7, 0.7, 8, K.gold], [1.27, 0, 0, 0.7, 0.7, 8, K.gold], [0, 0, 0, 5, 2.5, 2.5, K.black]];
      case 'PEC11R': return [[0, 0, 0, 12.5, 13.4, 6.5, K.steel], [0, 0, 6.5, 7, 7, 6, K.steel, 'z'], [0, 0, 12.5, 6, 6, 9, RGB('#aab0ba'), 'z']];
      case 'TC33X': return [box(K.white, 0, 1), [0, 0, 1, 2.4, 2.4, 0.4, K.steel, 'z']];
      default: return [...legs(), box(K.black, 0.1), dot()];
    }
  }
  // how far behind its place in the button board's own measures each layer is: button board, screen, main board
  const ROOM = 46, depth = () => [0, -wide * ROOM * 0.45, -wide * ROOM], mainAt = () => -T.apart(d) - THICK;
  function shapes(v) {
    const push = (a, n, c, g) => v.push(...a, ...n, ...c, ...g);
    const quad = (a, b, c, e, n, col, g) => { for (const q of [a, b, c, a, c, e]) push(q, n, col, g); };
    const brick = (x0, y0, z0, x1, y1, z1, c, g) => { const P = (i) => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]; for (const [a, b, e, f, n] of [[0, 1, 3, 2, [0, 0, -1]], [4, 5, 7, 6, [0, 0, 1]], [0, 1, 5, 4, [0, -1, 0]], [2, 3, 7, 6, [0, 1, 0]], [0, 2, 6, 4, [-1, 0, 0]], [1, 3, 7, 5, [1, 0, 0]]]) quad(P(a), P(b), P(e), P(f), n, c, g); };
    const tube = (x, y, z0, z1, r, c, g) => { const n = 24, at = (i) => [Math.cos(i * 2 * Math.PI / n), Math.sin(i * 2 * Math.PI / n)]; for (let i = 0; i < n; i++) { const [a, b] = at(i), [e, f] = at(i + 1), A = [x + a * r, y + b * r], B = [x + e * r, y + f * r]; quad([...A, z0], [...B, z0], [...B, z1], [...A, z1], [(a + e) / 2, (b + f) / 2, 0], c, g); for (const [z, s] of [[z0, -1], [z1, 1]]) for (const q of [[x, y, z], [...A, z], [...B, z]]) push(q, [0, 0, s], c, g); } };
    return { push, quad, brick, tube };
  }
  function build() {
    const v = [], { quad, brick, tube } = shapes(v), NONE = [-1, -1], at = () => v.length / 11; boxes = []; ranges = [];
    const kinds = new Map(T.groups(d).map((g, i) => [g.value + '|' + g.fp, i])); let first = 0;
    d.boards.forEach((b, n) => {
      const start = at(), low = n ? mainAt() : 0, high = low + THICK;
      const wall = (ring, out) => ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-6) return; quad([...p, low], [...q, low], [...q, high], [...p, high], [out * (q[1] - p[1]) / l, -out * (q[0] - p[0]) / l, 0], RGB('#4b4636'), NONE); });
      wall(T.outline(b), 1); for (const k of T.holes(b)) wall(k, -1);
      b.parts.forEach((p, k) => {
        if (p.fp === 'HOLE' || p.skip) return;
        const i = first + k, g = [i, kinds.get(p.value + '|' + p.fp)], e = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], t = ((p.rot % 180) + 180) % 180 === 90, up = p.side === 'T';
        for (const [x, y, z, w, h, t2, c, round] of pieces(p)) {
          const [X, Y] = T.onBoard(p, x, y), a = (t ? h : w) / 2, f = (t ? w : h) / 2, z0 = up ? high + z : low - z - t2, z1 = up ? high + z + t2 : low - z;
          if (round) tube(X, Y, z0, z1, w / 2, c, g); else brick(X - a, Y - f, z0, X + a, Y + f, z1, c, g);
          [X - a, Y - f, z0].forEach((q, j) => { e[j] = Math.min(e[j], q); }); [X + a, Y + f, z1].forEach((q, j) => { e[j + 3] = Math.max(e[j + 3], q); });
        }
        // a little larger than the part, so that small ones are easy to hit
        boxes.push({ p, i, kind: kinds.get(p.value + '|' + p.fp), layer: n ? 2 : 0, b: [e[0] - 0.25, e[1] - 0.25, e[2], e[3] + 0.25, e[4] + 0.25, e[5]] });
      });
      first += b.parts.length; ranges.push({ layer: n ? 2 : 0, from: start, to: at() });
    });
    const s = d.panel, back = -0.15, a = s.active, start = at(); brick(s.x, s.y, back - s.t, s.x + s.w, s.y + s.h, back, RGB('#7c828c'), [-1, SCREEN]); brick(a[0], a[1], back, a[0] + a[2], a[1] + a[3], back + 0.02, RGB('#0b0d12'), NONE);
    const hue = ['#ef5350', '#ffa726', '#66bb6a', '#42a5f5', '#ab47bc', '#26c6da']; d.keys.forEach((k, i) => { const r = d.size / 2 + 0.2; brick(k.x - r, k.y - r, back, k.x + r, k.y + r, back + 0.05, RGB(hue[i % 6]).map((c) => c * 1.15), NONE); });
    // the panels for information: a title and a few lines
    for (const k of d.panels) { const c = 0.8, x0 = k.x - k.w / 2, y1 = k.y + k.h / 2; brick(x0 - 0.2, k.y - k.h / 2 - 0.2, back, x0 + k.w + 0.2, y1 + 0.2, back + 0.05, RGB('#16233c'), NONE); for (let y = y1 - 2.6, i = 0; y > k.y - k.h / 2 + 1.6; y -= 3, i++) brick(x0 + 1.6, y - 0.5, back, x0 + 1.6 + (k.w - 3.2) * [0.95, 0.6, c, 0.45][i % 4], y + (i ? 0.2 : 0.7), back + 0.07, RGB(i ? '#8fa6cc' : '#ffffff'), NONE); }
    ranges.push({ layer: 1, from: start, to: at() });
    gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    const m = 4, F = []; for (const [n, b] of d.boards.entries()) for (const [z, flip] of [[THICK, 0], [0, 1]]) { const q = b.board, w = z + (n ? mainAt() : 0), P = [[q.x0 - m, q.y0 - m, flip, 1], [q.x1 + m, q.y0 - m, 1 - flip, 1], [q.x1 + m, q.y1 + m, 1 - flip, 0], [q.x0 - m, q.y1 + m, flip, 0]]; for (const i of [0, 1, 2, 0, 2, 3]) F.push(P[i][0], P[i][1], w, P[i][2], P[i][3]); }
    gl.bindBuffer(gl.ARRAY_BUFFER, face); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(F), gl.STATIC_DRAW);
    tie();
  }
  /** The screen's cable and the ribbon, which bend around the lower edge. They follow when the layers move apart. */
  function tie() {
    const v = [], { quad } = shapes(v), s = d.panel, t = d.main.tail, z = depth(), low = mainAt() + z[2];
    const strip = (pts, span, col, kind) => { for (let i = 1; i < pts.length; i++) { const [y0, z0] = pts[i - 1], [y1, z1] = pts[i], l = Math.hypot(y1 - y0, z1 - z0) || 1, n = [0, (z1 - z0) / l, -(y1 - y0) / l], [a, b] = span(y1, i); for (const k of [0.12, -0.12]) quad([a, y0 + n[1] * k, z0 + n[2] * k], [b, y0 + n[1] * k, z0 + n[2] * k], [b, y1 + n[1] * k, z1 + n[2] * k], [a, y1 + n[1] * k, z1 + n[2] * k], n.map((q) => q * Math.sign(k)), col, [-1, kind]); } };
    const bend = (y0, z0, y1, z1, deep) => Array.from({ length: 25 }, (_, i) => { const u = i / 24, w = u * Math.PI; return [y0 + (y1 - y0) * u - deep * Math.sin(w), (z0 + z1) / 2 + (z0 - z1) / 2 * Math.cos(w)]; });
    const zs = -0.15 - s.t * 0.6 + z[1], end = t[1][3] + 1.5, turn = t[0][3];
    strip([...bend(s.y, zs, t[0][1] + 0.5, low - 0.35, 3.2), [turn, low - 0.35], [turn + 0.01, low - 0.35], [end, low - 0.6]], (y, i) => i > 25 ? [t[1][0], t[1][2]] : [t[0][0], t[0][2]], RGB('#c9822f'), SCREEN); const half = v.length / 11;
    const j = d.button.parts.find((p) => p.ref === 'J6'), k = d.main.parts.find((p) => p.ref === 'J5');
    strip([[j.y - 4, -0.7], ...bend(j.y - 4.4, -0.7, k.y - 5.4, low - 0.7, 2.6), [k.y - 4, low - 0.7]], () => [j.x - 2.25, j.x + 2.25], RGB('#e9edf3'), RIBBON);
    tied = v.length / 11; cords = [{ from: 0, to: half, ends: [1, 2] }, { from: half, to: tied, ends: [0, 2] }]; gl.bindBuffer(gl.ARRAY_BUFFER, ties); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
  }
  /** The way of a net, from trace.js: one entry for each board, or null. Straight lines that stand for a wire are broken. */
  function lay(list) {
    const v = [], { push, brick, tube } = shapes(v), red = RGB('#ff3030'), g = [-1, WAY]; ways = [];
    (list || []).forEach((t, n) => {
      if (!t) return; const from = v.length / 11, low = n ? mainAt() : 0, high = low + THICK, face = (l) => l === 'T' ? [high + 0.06, 1] : [low - 0.06, -1];
      const line = (x1, y1, x2, y2, w, l) => { const [z, s] = face(l), k = Math.hypot(x2 - x1, y2 - y1) || 1, a = (x2 - x1) / k * w / 2, b = (y2 - y1) / k * w / 2, P = [[x1 - a - b, y1 - b + a, z], [x1 - a + b, y1 - b - a, z], [x2 + a + b, y2 + b - a, z], [x2 + a - b, y2 + b + a, z]]; for (const i of [0, 1, 2, 0, 2, 3]) push(P[i], [0, 0, s], red, g); };
      for (const q of t.lines) if (t.real) line(q.x1, q.y1, q.x2, q.y2, Math.max(0.34, q.w), q.layer); else { const k = Math.hypot(q.x2 - q.x1, q.y2 - q.y1), m = Math.max(1, Math.round(k / 2)); for (let i = 0; i < m; i++) { const a = i / m, b = (i + 0.55) / m; line(q.x1 + (q.x2 - q.x1) * a, q.y1 + (q.y2 - q.y1) * a, q.x1 + (q.x2 - q.x1) * b, q.y1 + (q.y2 - q.y1) * b, 0.4, q.layer); } }
      for (const q of t.vias) tube(q.x, q.y, low - 0.08, high + 0.08, 0.36, red, g);
      for (const q of t.pads) for (const l of q.layer) { const [z, s] = face(l); brick(q.x - q.w / 2, q.y - q.h / 2, Math.min(z, z + s * 0.12), q.x + q.w / 2, q.y + q.h / 2, Math.max(z, z + s * 0.12), red, g); }
      ways.push({ layer: n ? 2 : 0, from, to: v.length / 11 });
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, path); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); paint();
  }

  // ---------------------------------------------------------------- camera
  const FOV = 0.36, spin = () => { const [a, b] = rot, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); return [ca, 0, -sa, sa * sb, cb, ca * sb, sa * cb, -sb, ca * cb]; };   // rows: right, up, to the viewer
  const all = () => { const a = d.button.board, b = d.main.board; return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }; };
  const eye = () => { const w = canvas.width / canvas.height, b = all(), s = Math.max((b.x1 - b.x0) / w, b.y1 - b.y0) * 1.35; return s / 2 / Math.tan(FOV / 2) * dist + 20; };
  const mid = () => { const b = all(); return [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (THICK + mainAt() + depth()[2]) / 2]; };
  function matrix() {
    const r = spin(), c = mid(), D = eye(), f = 1 / Math.tan(FOV / 2), w = canvas.width / canvas.height, n = D * 0.05, far = D * 4 + 500, t = [0, 1, 2].map((i) => -(r[3 * i] * c[0] + r[3 * i + 1] * c[1] + r[3 * i + 2] * c[2])); t[0] += pan[0]; t[1] += pan[1]; t[2] -= D;
    const A = (far + n) / (n - far), B = 2 * far * n / (n - far), o = []; for (let k = 0; k < 4; k++) { const e = k < 3 ? [r[k], r[3 + k], r[6 + k]] : t; o.push(e[0] * f / w, e[1] * f, e[2] * A + (k === 3 ? B : 0), -e[2]); } return o;
  }
  // layers: 0 the button board, 1 the screen, 2 the main board. A cable shows when both of its ends do
  const shown = (layer) => vis[layer] && !(hide && layer), strung = () => cords.filter((q) => q.ends.every(shown));
  function draw() {
    queued = false; if (!d) return;
    const px = Math.min(2, devicePixelRatio || 1), w = Math.round(canvas.clientWidth * px), h = Math.round(canvas.clientHeight * px); if (!w || !h) return; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const m = matrix(), r = spin(), at = (p, n, k, o, s) => { const l = gl.getAttribLocation(p, n); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, s * 4, o * 4); return l; };
    gl.useProgram(solid); gl.bindBuffer(gl.ARRAY_BUFFER, buf); const on = [at(solid, 'p', 3, 0, 11), at(solid, 'n', 3, 3, 11), at(solid, 'c', 3, 6, 11), at(solid, 'g', 2, 9, 11)];
    gl.uniformMatrix4fv(gl.getUniformLocation(solid, 'm'), false, m); gl.uniformMatrix3fv(gl.getUniformLocation(solid, 'r'), false, [r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]]); gl.uniform2f(gl.getUniformLocation(solid, 'sel'), sel[0], sel[1]);
    const zu = gl.getUniformLocation(solid, 'z'), only = gl.getUniformLocation(solid, 'only'), z = depth(); gl.uniform1f(only, 0); for (const q of ranges) if (shown(q.layer)) { gl.uniform1f(zu, z[q.layer]); gl.drawArrays(gl.TRIANGLES, q.from, q.to - q.from); }
    gl.bindBuffer(gl.ARRAY_BUFFER, ties); ['p', 'n', 'c', 'g'].forEach((n, i) => at(solid, n, i < 3 ? 3 : 2, 3 * i, 11)); gl.uniform1f(zu, 0); for (const q of strung()) gl.drawArrays(gl.TRIANGLES, q.from, q.to - q.from); on.forEach((l) => gl.disableVertexAttribArray(l));
    gl.useProgram(pic); gl.bindBuffer(gl.ARRAY_BUFFER, face); at(pic, 'p', 3, 0, 5); at(pic, 't', 2, 3, 5); gl.uniformMatrix4fv(gl.getUniformLocation(pic, 'm'), false, m);
    for (const i of [0, 1, 2, 3]) if (ready[i] && shown(i > 1 ? 2 : 0)) { gl.uniform1f(gl.getUniformLocation(pic, 'z'), z[i > 1 ? 2 : 0]); gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.uniform1f(gl.getUniformLocation(pic, 'l'), 1); gl.drawArrays(gl.TRIANGLES, 6 * i, 6); }
    // the parts that were picked in the list also shine through whatever is in front of them
    if (through && sel[1] >= 0) {
      gl.useProgram(solid); gl.uniform1f(only, 0.38); gl.uniform3f(gl.getUniformLocation(solid, 'tint'), 0.1, 0.5, 1); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      for (const [b, list] of [[buf, ranges.filter((q) => shown(q.layer))], [ties, strung()]]) { gl.bindBuffer(gl.ARRAY_BUFFER, b); ['p', 'n', 'c', 'g'].forEach((n, i) => at(solid, n, i < 3 ? 3 : 2, 3 * i, 11)); for (const q of list) { gl.uniform1f(zu, z[q.layer] || 0); gl.drawArrays(gl.TRIANGLES, q.from, q.to - q.from); } }
      gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    }
    // the way of a net: once as it lies there, once faintly through everything
    if (ways.length) {
      gl.useProgram(solid); gl.bindBuffer(gl.ARRAY_BUFFER, path); ['p', 'n', 'c', 'g'].forEach((n, i) => at(solid, n, i < 3 ? 3 : 2, 3 * i, 11));
      const pass = () => { for (const q of ways) if (shown(q.layer)) { gl.uniform1f(zu, z[q.layer]); gl.drawArrays(gl.TRIANGLES, q.from, q.to - q.from); } }, pick = gl.getUniformLocation(solid, 'sel');
      gl.uniform1f(only, 0); gl.uniform2f(pick, -1, -1); pass();
      gl.uniform1f(only, 0.5); gl.uniform2f(pick, -1, WAY); gl.uniform3f(gl.getUniformLocation(solid, 'tint'), 1, 0.16, 0.16); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); pass(); gl.disable(gl.BLEND);
    }
  }
  const paint = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };

  // ---------------------------------------------------------------- what is under the pointer
  function hit(x, y) {
    if (!d) return null; const b = canvas.getBoundingClientRect(), r = spin(), c = mid(), D = eye(), k = Math.tan(FOV / 2), w = b.width / b.height, u = ((x - b.left) / b.width * 2 - 1) * k * w, v = (1 - (y - b.top) / b.height * 2) * k;
    const back = (p) => [0, 1, 2].map((i) => r[i] * p[0] + r[3 + i] * p[1] + r[6 + i] * p[2]), o = back([-pan[0], -pan[1], D]).map((q, i) => q + c[i]), e = back([u, v, -1]);
    const slab = (q, lo, hi) => { let a = 0, z = 1e9; for (let i = 0; i < 3; i++) { if (Math.abs(e[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return null; continue; } let s = (lo[i] - o[i]) / e[i], t = (hi[i] - o[i]) / e[i]; if (s > t) [s, t] = [t, s]; a = Math.max(a, s); z = Math.min(z, t); } return a <= z ? a : null; };
    let best = null, near = 1e9; const z = depth(), move = (q, l) => q.map((k, i) => i === 2 ? k + z[l] : k);
    for (const q of boxes) if (shown(q.layer)) { const t = slab(q, move(q.b.slice(0, 3), q.layer), move(q.b.slice(3), q.layer)); if (t !== null && t < near) { near = t; best = q; } }
    if (shown(1)) { const s = d.panel, t = slab(null, move([s.x, s.y, -0.15 - s.t], 1), move([s.x + s.w, s.y + s.h, -0.15], 1)); if (t !== null && t < near) { near = t; best = { screen: true }; } }
    // what is behind a board cannot be seen
    if (best) for (const [n, b] of d.boards.entries()) if (shown(n ? 2 : 0)) for (const side of [0, THICK]) { const t = (side + (n ? mainAt() + z[2] : 0) - o[2]) / e[2]; if (t > 0 && t < near - 0.01) { const X = o[0] + t * e[0], Y = o[1] + t * e[1], q = b.board; if (X > q.x0 && X < q.x1 && Y > q.y0 && Y < q.y1 && !b.windows.some((a) => Math.abs(X - a.x) < a.w / 2 && Math.abs(Y - a.y) < a.h / 2)) return null; } }
    return best;
  }

  // ---------------------------------------------------------------- mouse and fingers
  const down = new Map(); let spread = 0, moved = 0;
  const hover = (e) => { const q = hit(e.clientX, e.clientY), i = q && q.p ? q.i : -1; canvas.style.cursor = q ? 'pointer' : ''; if (i !== sel[0]) { sel[0] = i; paint(); } onHover(q && q.p || null, e.clientX, e.clientY); };
  /** A click: on a part, on the screen, or beside everything. */
  const reach = () => { const [a, b] = [...down.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
  canvas.addEventListener('pointerdown', (e) => { flight++; canvas.setPointerCapture(e.pointerId); down.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (down.size === 2) spread = reach(); });
  canvas.addEventListener('pointermove', (e) => {
    if (!down.has(e.pointerId)) { hover(e); return; }
    const p = down.get(e.pointerId), dx = e.clientX - p[0], dy = e.clientY - p[1]; down.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(dx) + Math.abs(dy); if (moved > 4) onHover(null);
    const mm = eye() * 2 * Math.tan(FOV / 2) / canvas.clientHeight;
    if (down.size === 2) { const s = reach(); if (spread) zoom(spread / s); spread = s; pan[0] += dx * mm / 2; pan[1] -= dy * mm / 2; } else if (e.buttons & 6 || e.shiftKey) { pan[0] += dx * mm; pan[1] -= dy * mm; } else { rot[0] -= dx * 0.008; rot[1] = Math.max(-1.5, Math.min(1.5, rot[1] - dy * 0.008)); }
    paint();
  });
  const up = (e) => { const tap = down.size === 1 && moved < 5; down.delete(e.pointerId); spread = 0; if (tap && e.type === 'pointerup' && e.button === 0) { hover(e); const q = hit(e.clientX, e.clientY); onPick(q, e.clientX, e.clientY); } };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('pointerleave', () => { if (!down.size) { onHover(null); if (sel[0] >= 0) { sel[0] = -1; paint(); } } }); canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  /** Flies to the first part of a kind and gets close to it, from the side that most of them are on. */
  function focus(kind) {
    const all = boxes.filter((q) => q.kind === kind); if (!all.length) return;
    const front = all.filter((q) => q.p.side === 'T').length * 2 > all.length, num = (q) => +q.p.ref.replace(/\D/g, ''), first = all.filter((q) => (q.p.side === 'T') === front).sort((a, b) => num(a) - num(b))[0], b = first.b;
    vis[first.layer] = true; hide = !front && first.layer === 0;                                            // the screen and the main board are in the way there
    fly(b, first.layer, front, Math.max(42, 4 * Math.max(b[3] - b[0], b[4] - b[1])));
  }
  /** Moves the camera to a box [x0, y0, z0, x1, y1, z1] on a layer, so that the picture shows about this many mm of height. */
  function fly(b, layer, front, high) {
    const goal = front ? [0.35, -0.4] : [Math.PI - 0.35, -0.4], from = { rot: [goal[0] + Math.atan2(Math.sin(rot[0] - goal[0]), Math.cos(rot[0] - goal[0])), rot[1]], dist, pan: [...pan] };
    // where the camera has to be, for the depth of that layer now
    rot = goal; dist = 1; const r = spin(), c = mid(), one = eye() - 20, q = [0, 1, 2].map((i) => (b[i] + b[i + 3]) / 2 + (i === 2 ? depth()[layer] : 0) - c[i]), at = [0, 1, 2].map((i) => r[3 * i] * q[0] + r[3 * i + 1] * q[1] + r[3 * i + 2] * q[2]);
    const to = { dist: Math.max(0.02, (at[2] + high / 2 / Math.tan(FOV / 2) - 20) / one), pan: [-at[0], -at[1]] };
    const my = ++flight, start = performance.now(), long = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 900;
    const step = (now) => { if (my !== flight) return; const t = Math.min(1, Math.max(0, (now - start) / long)), e = t * t * (3 - 2 * t), mix = (a, z) => a + (z - a) * e; rot = [0, 1].map((i) => mix(from.rot[i], goal[i])); pan = [0, 1].map((i) => mix(from.pan[i], to.pan[i])); dist = Math.exp(mix(Math.log(from.dist), Math.log(to.dist))); paint(); if (t < 1) requestAnimationFrame(step); };
    rot = from.rot; pan = from.pan; dist = from.dist; requestAnimationFrame(step);
  }
  const zoom = (k) => { dist = Math.max(0.02, Math.min(3, dist * k)); paint(); };
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); flight++; zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.003)); onHover(null); }, { passive: false });
  canvas.addEventListener('keydown', (e) => { const s = { ArrowLeft: [0.12, 0], ArrowRight: [-0.12, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] }[e.key]; if (s) { rot[0] += s[0]; rot[1] = Math.max(-1.5, Math.min(1.5, rot[1] + s[1])); } else if (e.key === '+' || e.key === '=') zoom(0.85); else if (e.key === '-') zoom(1.18); else return; e.preventDefault(); paint(); });
  new ResizeObserver(paint).observe(canvas);

  return {
    show(next) { flight++; hide = false; if (before) { vis = before; before = null; } ways = []; d = next; sel = [-1, -1]; build(); paint(); },
    /** The sides as SVG text: button board front and back, main board front and back. */
    textures(svgs) {
      const mine = d; svgs.forEach((s, i) => {
        const [, W, H] = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(s).map(Number), most = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)), w = most, h = Math.round(most * H / W), img = new Image(), url = URL.createObjectURL(new Blob([s.replace('<svg ', `<svg width="${w}" height="${h}" `)], { type: 'image/svg+xml' }));
        img.onload = () => { URL.revokeObjectURL(url); if (mine !== d) return; const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h); gl.bindTexture(gl.TEXTURE_2D, tex[i]); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl2 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); if (gl2) { gl.generateMipmap(gl.TEXTURE_2D); const a = gl.getExtension('EXT_texture_filter_anisotropic'); if (a) gl.texParameterf(gl.TEXTURE_2D, a.TEXTURE_MAX_ANISOTROPY_EXT, 8); } ready[i] = true; paint(); };
        img.src = url;
      });
    },
    look(side) { flight++; hide = false; rot = side === 'back' ? [Math.PI - 0.35, -0.4] : side === 'front' ? [0.35, -0.4] : [0, 0]; dist = 1; pan = [0, 0]; paint(); },
    /** Lights up all parts of a kind, -1 for none. SCREEN and RIBBON are kinds too. shine: also through the boards. */
    mark(kind, shine = false) { sel[1] = kind; through = shine; paint(); },
    focus, SCREEN, RIBBON,
    /** Shows the way of a net in red, from trace.js, or nothing. */
    trace: lay,
    /** Goes to the way of a net on one board, to the side where most of it is. */
    frame(t, n) {
      const long = (l) => t.lines.filter((q) => q.layer === l).reduce((s, q) => s + Math.hypot(q.x2 - q.x1, q.y2 - q.y1), 0) + t.pads.filter((q) => q.layer === l).length * 0.1, [x0, y0, x1, y1] = t.box, low = n ? mainAt() : 0;
      fly([x0, y0, low, x1, y1, low + THICK], n ? 2 : 0, long('T') > long('B'), Math.max(26, 1.5 * Math.max(y1 - y0, (x1 - x0) * canvas.clientHeight / (canvas.clientWidth || 1))));
    },
    /** Only one layer, and back to what was there before without a number. */
    solo(n) { if (n === undefined) { if (before) vis = before; before = null; } else { if (!before) before = [0, 1, 2].map(shown); vis = [0, 1, 2].map((i) => i === n); } hide = false; paint(); },
    /** Which layers show: button board, screen, main board. */
    layers: () => [0, 1, 2].map(shown),
    layer(n, on) { vis = [0, 1, 2].map(shown); hide = false; vis[n] = on; paint(); },
    /** Pulls the layers apart: 0 is put together, 1 the farthest. */
    spread(k) { wide = k; if (d) tie(); paint(); },
    hit,
  };
}

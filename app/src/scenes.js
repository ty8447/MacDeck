// The moving pictures of the demo page, for the icon editor: each is a kind of shape. They are drawn in a square of
// 100 x 100 around the middle, `t` runs from 0 to 1 and `c` is the color of the layer.
const SCENES = (() => {
  const { PI, sin, cos, abs, max } = Math, TAU = 2 * PI, wave = (t) => (1 - cos(TAU * t)) / 2;
  const mix = (a, b, t) => `color-mix(in srgb, ${b} ${Math.round(max(0, Math.min(1, t)) * 100)}%, ${a})`, dim = (c, t) => mix('#0c0e14', c, t);
  const dot = (g, x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  const ring = (g, x, y, r, w, c, a = 0, b = TAU) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'butt'; g.beginPath(); g.arc(x, y, r, a, b); g.stroke(); };
  const box = (g, x0, y0, x1, y1, c, r = 0) => { g.fillStyle = c; g.beginPath(); g.roundRect(x0, y0, x1 - x0, y1 - y0, r); g.fill(); };
  const poly = (g, p, c) => { g.fillStyle = c; g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
  const line = (g, p, c, w) => { g.strokeStyle = c; g.lineWidth = w; g.lineJoin = g.lineCap = 'round'; g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const chevrons = (s) => (g, t, c) => {
    for (let i = 0; i < 3; i++) { const p = (i + t) / 3, x = s * (p * 80 - 40); line(g, [[x - s * 10, -23], [x + s * 10, 0], [x - s * 10, 23]], dim(c, sin(PI * p)), 8); }
  };
  return {
    shutter: ['Camera shutter', 'obs photo lens', '#ebebf5', (g, t, c) => {
      dot(g, 0, 0, 44, c);
      for (let i = 0; i < 6; i++) { const a = TAU * (i + t) / 6; line(g, [[44 * cos(a), 44 * sin(a)], [18 * cos(a + 1.1), 18 * sin(a + 1.1)]], '#282a3c', 5); }
      dot(g, 0, 0, 18, '#282a3c');
    }],
    rec: ['Record with a wave', 'recording red dot live', '#ff3c3c', (g, t, c) => { ring(g, 0, 0, 27 + 18 * t, 4, dim(c, 1 - t)); dot(g, 0, 0, 22 + 4 * wave(t), c); }],
    pausing: ['Pause with a ring', 'wait break', '#ffbe3c', (g, t, c) => { ring(g, 0, 0, 42, 6, dim(c, 0.28)); ring(g, 0, 0, 42, 6, c, -PI / 2, -PI / 2 + TAU * t + 0.02); box(g, -16, -17, -6, 17, mix(c, '#ffffff', 0.5), 3); box(g, 6, -17, 16, 17, mix(c, '#ffffff', 0.5), 3); }],
    talking: ['Microphone with sound', 'mic voice talk', '#96e6ff', (g, t, c) => {
      box(g, -10, -38, 10, 4, c, 10); ring(g, 0, -6, 22, 4, c, 0, PI); line(g, [[0, 17], [0, 28]], c, 4);
      for (const s of [-1, 1]) for (let i = 0; i < 2; i++) { const h = 5 + 14 * abs(sin(TAU * (t + i * 0.21 + (s > 0 ? 0.37 : 0)))), x = s * (33 + i * 11); line(g, [[x, -6 - h], [x, -6 + h]], mix(c, '#28a0d2', 0.6), 5); }
    }],
    filming: ['Video camera', 'film record webcam', '#bea0ff', (g, t, c) => { box(g, -42, -23, 16, 23, c, 8); poly(g, [[20, -6], [43, -19], [43, 19], [20, 6]], c); dot(g, -13, 0, 13, '#321e5a'); if (t < 0.5) dot(g, -31, -13, 4.5, '#ff465a'); }],
    equalizer: ['Equalizer', 'music bars sound spectrum', '#3cf078', (g, t, c) => { for (let i = 0; i < 7; i++) { const h = 14 + 64 * abs(sin(TAU * (t * (1 + i % 2) + i * 0.17))); box(g, -45 + i * 13, 40 - h, -35 + i * 13, 40, dim(c, 0.4 + h / 130), 3); } }],
    goleft: ['Arrows to the left', 'back previous', '#6eb4ff', chevrons(-1)],
    goright: ['Arrows to the right', 'next forward', '#6eb4ff', chevrons(1)],
    vinyl: ['Vinyl record', 'music play disc', '#f0783c', (g, t, c) => {
      dot(g, 0, 0, 46, '#17171b');
      for (const r of [40, 33, 25]) ring(g, 0, 0, r, 1.5, '#3c3c44');
      for (const k of [0, PI]) ring(g, 0, 0, 31, 24, '#5a5a6880', TAU * t + k, TAU * t + k + 0.5);
      dot(g, 0, 0, 16, c); poly(g, [[-5, -9], [-5, 9], [9, 0]], '#ffffff');
    }],
    loud: ['Speaker with waves', 'sound volume music', '#ff78dc', (g, t, c) => { poly(g, [[-42, -11], [-28, -11], [-8, -29], [-8, 29], [-28, 11], [-42, 11]], '#f0f0fa'); for (let i = 0; i < 3; i++) ring(g, -8, 0, 19 + i * 13, 6, dim(c, max(0.15, sin(TAU * (t - i * 0.18)))), -PI / 4, PI / 4); }],
    globe: ['Turning globe', 'web internet browser world', '#96d2ff', (g, t, c) => {
      dot(g, 0, 0, 44, mix(c, '#0a3c82', 0.75));
      for (let i = 0; i < 4; i++) { g.strokeStyle = c; g.lineWidth = 3; g.beginPath(); g.ellipse(0, 0, abs(44 * cos(PI * (i + t) / 4)), 44, 0, 0, TAU); g.stroke(); }
      for (const y of [-22, 0, 22]) { const x = Math.sqrt(44 * 44 - y * y); line(g, [[-x, y], [x, y]], c, 3); }
    }],
    chatting: ['Speech bubble', 'chat discord message typing', '#6e78fa', (g, t, c) => { box(g, -45, -34, 45, 24, c, 17); poly(g, [[-25, 20], [-25, 43], [0, 20]], c); for (let i = 0; i < 3; i++) dot(g, -21 + i * 21, -4 - 9 * max(0, sin(TAU * (t - i * 0.15))), 6, '#ffffff'); }],
    playing: ['Gamepad with lights', 'game steam controller', '#59657e', (g, t, c) => {
      box(g, -46, -22, 46, 22, c, 20); box(g, -33, -4, -9, 4, '#dce1eb', 1); box(g, -25, -12, -17, 12, '#dce1eb', 1);
      [[20, -12], [31, 0], [20, 12], [9, 0]].forEach(([x, y], i) => dot(g, x, y, 5, `hsl(${i * 90} 80% ${Math.floor(t * 4) === i ? 60 : 24}%)`));
    }],
    flying: ['Rocket in space', 'launch start stars', '#f0f0fa', (g, t, c) => {
      for (let i = 0; i < 16; i++) { const x = (i * 37) % 92 - 46, v = 1 + (i % 2); dot(g, x, ((i * 0.23 + t * v) % 1) * 96 - 48, v * 0.9, '#96a0c8'); }
      const f = 12 + 12 * abs(sin(TAU * t * 3));
      poly(g, [[-10, 18], [10, 18], [0, 20 + f]], '#ffaa32'); poly(g, [[-21, 21], [-10, -4], [-10, 18]], '#e64650'); poly(g, [[21, 21], [10, -4], [10, 18]], '#e64650');
      poly(g, [[-12, 18], [-12, -20], [0, -45], [12, -20], [12, 18]], c); dot(g, 0, -15, 6, '#3c8cdc');
    }],
    plasma: ['Flowing colors', 'plasma rainbow background', '#3c78ff', (g, t, c) => {
      const p = TAU * t, n = 25, hue = parseInt(c.slice(1, 3), 16) * 1.4 + parseInt(c.slice(3, 5), 16) * 0.7;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = i / n * TAU, y = j / n * TAU, v = (sin(x + p) + sin(2 * y - p) + sin((x + y) / 2 + p) + sin(Math.hypot(x - 3, y - 3) * 2 - p)) / 8 + 0.5;
        g.fillStyle = `hsl(${hue + 150 + v * 130} 85% ${25 + v * 35}%)`;
        g.fillRect(-50 + i * 4, -50 + j * 4, 4.3, 4.3);
      }
    }],
  };
})();

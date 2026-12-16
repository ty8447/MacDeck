// A search that understands what is meant: other forms of a word (plays, playing), words that mean the same,
// the beginning of a word, and typing mistakes.
const SAME = [
  'play resume unpause song track music tune spotify player media', 'pause hold', 'stop end halt',
  'next skip forward', 'previous back last before prev', 'mute silence silent quiet unmute',
  'microphone mic voice', 'volume loud loudness sound audio louder quieter softer noise speaker level',
  'open launch start run execute app application program game exe', 'website web url link browser internet site http',
  'close quit exit kill terminate', 'stream live broadcast twitch youtube streaming', 'record recording capture clip video obs',
  'screenshot snip snipping print capture', 'screen display monitor', 'brightness bright dim dimmer light',
  'sleep standby suspend off', 'restart reboot', 'shutdown shut power off', 'lock secure',
  'timer countdown alarm clock', 'focus pomodoro work concentrate break session', 'time clock hour watch',
  'weather temperature rain sun forecast', 'ping latency lag connection network', 'cpu processor', 'ram memory',
  'gpu graphics card video', 'network internet speed download upload bandwidth', 'disk drive storage space ssd',
  'keyboard shortcut hotkey key keys combo keybind binding macro', 'text type write paste snippet phrase emoji message password',
  'page folder profile tab', 'several multi multiple sequence steps macro chain combo', 'random dice chance shuffle',
  'alternate toggle switch cycle swap flip', 'window windows', 'minimize minimise hide', 'maximize maximise fullscreen full big',
  'mouse click pointer cursor', 'scroll wheel', 'device output headphones headset speakers input', 'meeting call calendar zoom teams meet appointment',
  'join enter attend', 'command terminal cmd powershell shell script', 'webhook request api http smart home hue home assistant',
  'number value rank score stat stats', 'cover album art artwork picture', 'dial knob encoder', 'copy clipboard', 'stopwatch lap', 'reset clear zero',
].map((g) => g.split(' '));
const SKIP = new Set('a an the my to of on in for with and or is it this that i me some do does how make'.split(' '));

const plainText = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const wordsOf = (s) => plainText(s).split(/[^a-z0-9]+/).filter(Boolean);
// The stem: plays, played, playing and player all become play.
function stem(w) {
  if (w.length < 4) return w;
  let s = w.replace(/(ings?|ers?|ed|es|s)$/, '');
  if (s.length < 3) s = w;
  if (/([bdgklmnprt])\1$/.test(s)) s = s.slice(0, -1);   // skipping -> skip
  return s.replace(/e$/, '');
}
const SAME_STEMS = SAME.map((g) => new Set(g.map(stem)));

// How many letters have to change, up to `max`. Two swapped letters count as one.
function typos(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let pp = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], pp[j - 2] + 1);
    }
    [pp, p] = [p, c];
  }
  return p[b.length];
}

// 0 to 1: how well a typed word fits a word.
function fits(q, w) {
  if (q === w) return 1;
  const a = stem(q), b = stem(w);
  if (a === b) return 0.95;
  if (q.length >= 2 && w.startsWith(q)) return 0.85;
  if (a.length >= 3 && b.startsWith(a)) return 0.8;
  if (SAME_STEMS.some((g) => g.has(a) && g.has(b))) return 0.6;
  if (q.length >= 3 && w.includes(q)) return 0.5;
  const max = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0;
  if (max && typos(q, w, max) <= max) return 0.45;
  // a word that is not finished yet, with a mistake in it
  if (max && w.length > q.length && typos(q, w.slice(0, q.length), 1) <= 1) return 0.35;
  return 0;
}

// The items that fit, best first. `parts(item)` gives its name and other words that describe it.
function search(text, items, parts) {
  const all = wordsOf(text), query = all.filter((w) => !SKIP.has(w));
  const q = query.length ? query : all;
  if (!q.length) return [...items];
  const scored = items.map((item, i) => {
    const [name, more] = parts(item).map((t) => wordsOf(t || ''));
    const joined = name.join('');   // homeassistant is Home Assistant
    const each = q.map((w) => Math.max(w.length >= 5 && joined.includes(w) ? 0.9 : 0, ...name.map((n) => fits(w, n)), ...(more || []).map((n) => fits(w, n) * 0.7)));
    // among equals, the shorter name is the closer one
    return { item, i, hits: each.filter((x) => x > 0).length, score: each.reduce((a, b) => a + b, 0) - name.length * 0.01 };
  });
  const most = Math.max(0, ...scored.map((s) => s.hits));
  // if nothing has all the words, show what has the most of them
  return most ? scored.filter((s) => s.hits === most).sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.item) : [];
}
if (typeof module !== 'undefined') module.exports = { search, fits, stem, typos };

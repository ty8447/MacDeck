// Finds the texts of the app that people read, for the translations in src/lang.
//   node tools/strings.js          the texts that a language does not have yet, or that no longer exist
//   node tools/strings.js --all    all texts, as JSON
// In a text, {} stands for a part that changes.
const fs = require('fs'), path = require('path');
const SRC = path.join(__dirname, '..', 'src'), RUST = path.join(__dirname, '..', 'src-tauri', 'src');

/** Every string of a script: [text, offset]. Template parts become {}, and strings inside them are found too. */
function literals(s) {
  const out = [];
  let last = '';
  const unesc = (t) => t.replace(/\\(u\{([0-9a-f]+)\}|u([0-9a-f]{4})|x([0-9a-f]{2})|\r?\n|[^])/gi, (m, c, a, b, d) => (a || b || d ? String.fromCodePoint(parseInt(a || b || d, 16)) : c === 'n' ? '\n' : c === 't' ? '\t' : c));
  const code = (i, end) => {
    let depth = 0;
    while (i < s.length) {
      const c = s[i];
      if (c === '/' && s[i + 1] === '/') { i = s.indexOf('\n', i); if (i < 0) return s.length; continue; }
      if (c === '/' && s[i + 1] === '*') { i = s.indexOf('*/', i) + 2; continue; }
      if (c === '/' && (last === '' || '(,=:[!&|?{};>\n'.includes(last))) {
        let set = false;
        for (i++; s[i] !== '/' || set; i++) { if (s[i] === '\\') i++; else if (s[i] === '[') set = true; else if (s[i] === ']') set = false; }
        i++; last = 'r'; continue;
      }
      if (c === "'" || c === '"') {
        const from = i;
        for (i++; s[i] !== c; i++) if (s[i] === '\\') i++;
        out.push([unesc(s.slice(from + 1, i)), from]);
        i++; last = 's'; continue;
      }
      if (c === '`') {
        const from = i; let t = '';
        for (i++; s[i] !== '`';) {
          if (s[i] === '\\') { t += s.slice(i, i + 2); i += 2; } else if (s[i] === '$' && s[i + 1] === '{') { last = ''; i = code(i + 2, '}') + 1; t += '{}'; } else t += s[i++];
        }
        out.push([unesc(t), from]);
        i++; last = 's'; continue;
      }
      if (c === '{') depth++;
      if (c === '}') { if (end && !depth) return i; depth--; }
      if (!/\s/.test(c)) last = c;
      i++;
    }
    return i;
  };
  code(0);
  return out;
}

// Names and paths that are the same everywhere.
const NAMES = new RegExp('^(' + ['[A-Z~/].*\\.(app|lnk)', '[A-Z]:.*', '~/.*', 'shell:.*', '"(Go|Off).*"', '"Segoe UI".*', '/.*', 'calc\\(.*', 'linux\\|.*', 'macos\\|.*', '.*devices\\?.*', 'soundboard .*', 'ipconfig.*',
  'Helvetica Neue', 'Avenir Next', 'Futura', 'Georgia', 'Menlo', 'Impact', 'Marker Felt', 'Times New Roman', 'Courier New', 'Arial.*', 'Bahnschrift', 'Calibri', 'Comic Sans MS', 'Consolas', 'Ink Free', 'Segoe .*', 'Tahoma', 'Trebuchet MS', 'Verdana',
  'Digit', 'Num', 'Bracket(Left|Right)', 'Backslash', 'Semicolon', 'Quote', 'Backquote', 'Comma', 'Period', 'Slash', 'Minus', 'Equal', 'PrintScreen', 'Escape', 'Enter', 'Alt', 'Meta', 'Cmd.*', 'Win.*\\+.*', 'Super.*', 'Ctrl.*C', 'Type "', 'Media 0x',
  'Mac Deck', 'Discord', 'Spotify', 'Steam', 'YouTube( Music| Studio)?', 'Twitch', 'Gmail', 'Outlook', 'Google (Calendar|Drive|Docs|Maps)', 'GitHub', 'Reddit', 'Netflix', 'Wikipedia', 'Amazon', 'Claude', 'WhatsApp', 'OBS Studio', 'Visual Studio Code', 'Bluetooth', 'Paint', 'Finder', 'Game Bar', 'Adobe', 'Node\\.js',
  'Firmware', 'Webhook', 'Emoji', 'Celsius', 'Fahrenheit', 'Ping', 'GPU .*', 'CPU .*', 'RAM .*', '-14 LUFS', 'OBS: \\{\\}', 'Windows', 'MIDI note \\{\\}\\{\\}', '.* Europe.* Standard Time', '(Photoshop|Premiere|After Effects|Illustrator|Lightroom|Audition|Eos|QLab|grandMA3|Resolume|REAPER): [^]*', 'Wed 16', 'Code', 'Docs', 'Display', 'App [+-]', 'Desk [+-]', 'Minus', 'English', 'Español', 'Français', 'Deutsch', 'Português', 'linux.*', 'macos.*', '\\{\\}devices.*', 'For example data.0.rank', 'Wi-Fi', 'MIDI', 'OSC'].join('|') + ')$');

const MORE = ['what it does', 'mouse recording', 'the recording is playing', 'that profile is showing', 'Open Mac Deck', 'Quit Mac Deck', 'Muted', 'Free', 'Now', 'press to join', 'Meeting', 'Meetings', 'active app', 'the app in front is muted', '{} is muted', 'a cue', 'a macro', 'a command', 'next cue', 'previous cue', 'start a cue', 'a column',
  'brush', 'eraser', 'pick a color', 'brush bigger', 'brush smaller', 'free transform', 'new layer', 'deselect', 'invert', 'cut here', 'mark in', 'mark out', 'ripple delete', 'preview', 'position', 'scale', 'rotation', 'opacity', 'easy ease', 'pen', 'library', 'pick', 'reject', 'develop', 'Ease', 'key frames', '{} mute', '{} vol {}%', '{} steps',
  '{} key{} something', '{} (MIDI)', '{} (moves)', '{} folder', 'the sound is muted', 'something is playing', 'the microphone is muted', 'the countdown runs', 'it runs', 'a meeting is about to start', '{} is running', 'the dial does not have its first function', 'the last press switched it on', 'the music program says it is on', 'the plugin shows its second state', 'the next press will not run the first action', 'the sound is playing', 'that device', '{} is in use', 'that page is showing', 'the recording is paused', 'the virtual camera is on', 'the scene', 'the source', 'missing page', '{} (other deck)', '{} copy', 'the network', 'the system', 'say hello', 'long break', 'work', 'live', '{} min', '{} to choose from', 'web address', 'sound file', 'plugin that is not installed', 'at least one step', 'at least one action', 'place for the weather', 'now {}', '{} icons', '{} pictures', '{} of {}', '{} plugin{}', 'both dials', 'the dial', 'the dials', 'a dial button', 'a key this deck does not have', 'Empty = the app in front, or e.g. {}', '{} or https://…', 'Previous 8', 'Next 8', 'it keeps stopping', 'left', 'right'];

const flat = (t) => t.replace(/\s+/g, ' ').trim();
/** Is this written for people? */
const readable = (t) => {
  const words = t.replace(/\{\}/g, ' ');
  return /[A-Za-z]{3}/.test(words) && (/^[^a-z]*[A-Z“"(+…]/.test(t) || / /.test(t.trim())) && !/^[.#<[]|[;{}]\s*$|=>|^https?:|^[A-Z][a-zA-Z]+\d*$(?<![a-z])|^(Key|Digit|Arrow|Numpad|Control|Meta|Shift|Alt)[A-Z0-9]|^[a-z-]+( [a-z-]+)*$|px |^\w+\/|rgb|hsl|color-mix|\.exe$|var\(/.test(t.replace(/\{\}/g, 'x'));
};

function all() {
  const found = new Map(), add = (t, where) => { t = flat(t); if (t && readable(t) && !NAMES.test(t) && !found.has(t)) found.set(t, where); };
  const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8').replace(/<(script|title)[^]*?<\/\1>/g, '');
  for (const m of html.matchAll(/>([^<]+)</g)) if (/[A-Za-z]{2}/.test(m[1]) && m[1] !== 'Mac Deck') found.set(flat(m[1]), 'index.html');
  for (const m of html.matchAll(/ (?:title|placeholder|aria-label)="([^"]+)"/g)) found.set(flat(m[1]), 'index.html');
  for (const f of fs.readdirSync(SRC).filter((f) => f.endsWith('.js'))) for (const [t] of literals(fs.readFileSync(path.join(SRC, f), 'utf8'))) add(t, f);
  for (const f of fs.readdirSync(RUST).filter((f) => f.endsWith('.rs'))) {
    const s = fs.readFileSync(path.join(RUST, f), 'utf8').split('#[cfg(test)]\nmod')[0].replace(/^\s*\/\/.*$/gm, '');
    for (const m of s.matchAll(/(?:Err\(|fail\(|format!\(|Some\(|ok_or\(|\|[^|\n]*\| )"((?:[^"\\]|\\.)*)"/g)) {
      const t = m[1].replace(/\\(.)/g, '$1').replace(/\{[^}]*\}/g, '{}');
      if (/^[A-Z"“].* /.test(t)) add(t, f);
    }
  }
  // the parts after "Photoshop: " and the like, and what the rest of the program shows
  for (const t of MORE) found.set(t, 'more');
  // upper and lower case share one translation
  for (const t of [...found.keys()]) { const c = t[0].toUpperCase() + t.slice(1); if (c !== t && found.has(c)) found.delete(t); }
  return found;
}

module.exports = { literals, all };
if (require.main === module) {
  const found = all();
  if (process.argv[2] === '--all') console.log(JSON.stringify([...found.keys()], null, 1));
  else {
    const dir = path.join(SRC, 'lang');
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const have = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      console.log(f, '\n  missing:', JSON.stringify([...found.keys()].filter((t) => !(t in have.texts))), '\n  no longer used:', JSON.stringify(Object.keys(have.texts).filter((t) => !found.has(t))));
    }
  }
}

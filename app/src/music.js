// Settings of MIDI and OSC actions.
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
// The buttons of a Mackie Control, which nearly every music program understands as it is.
const MACKIE = [
  [94, 'Play'], [93, 'Stop'], [95, 'Record'], [91, 'Rewind'], [92, 'Fast forward'], [86, 'Loop'], [89, 'Metronome'], [84, 'Marker'],
  [46, 'Previous 8 tracks'], [47, 'Next 8 tracks'], [48, 'Previous track'], [49, 'Next track'], [80, 'Save'], [81, 'Undo'],
  ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [[15 + n, `Mute track ${n}`], [7 + n, `Solo track ${n}`], [n - 1, `Arm track ${n}`], [23 + n, `Select track ${n}`]]),
];
const mackie = (number) => ({ type: 'midi', port: '', kind: 'note', channel: 1, number, value: 127, step: 0 });
function midiName(a) {
  if (a.kind === 'program') return `MIDI program ${a.number + 1}`;
  if (a.kind === 'control') return `MIDI control ${a.number}`;
  return `MIDI note ${NOTE_NAMES[a.number % 12]}${Math.floor(a.number / 12) - 1}`;
}
const whole = (value, min, max, f) => {
  const n = el('input');
  Object.assign(n, { type: 'number', min, max, value });
  n.oninput = () => f(Math.round(Math.max(min, Math.min(max, +n.value || 0))));
  return n;
};

function midiEditor(a, onChange) {
  const box = el('div');
  const draw = () => {
    box.replaceChildren();
    const ready = el('select'), known = a.kind === 'note' && a.channel === 1 && !a.port && !a.mode && MACKIE.some((m) => m[0] === a.number);
    ready.append(option('', 'Choose…'), ...MACKIE.map(([n, t]) => option(n, t)));
    ready.value = known ? a.number : '';
    ready.onchange = () => { if (ready.value) { delete a.mode; Object.assign(a, mackie(+ready.value)); onChange(); draw(); } };
    field(box, 'Ready-made, for programs set to Mackie Control', ready);
    const port = el('select');
    port.append(option('', 'The deck itself (USB cable)'));
    if (a.port) port.append(option(a.port, a.port));
    port.value = a.port;
    invoke('midi_ports').then((l) => l.forEach((n) => { if (n !== a.port) port.append(option(n, n)); })).catch(() => {});
    port.onchange = () => { a.port = port.value; onChange(); };
    field(box, 'MIDI port', port);
    box.append(el('label', '', 'Message'), seg([['note', 'Note'], ['control', 'Control'], ['program', 'Program']], a.kind, (v) => { a.kind = v; delete a.mode; a.step = 0; onChange(); draw(); }));
    const row = el('div', 'inline'), num = a.kind === 'program' ? whole(a.number + 1, 1, 128, (v) => { a.number = v - 1; onChange(); }) : whole(a.number, 0, 127, (v) => { a.number = v; onChange(); });
    row.append(el('span', 'fixed', 'Channel'), whole(a.channel, 1, 16, (v) => { a.channel = v; onChange(); }), el('span', 'fixed', 'Number'), num);
    box.append(row);
    if (a.kind !== 'program') {
      const md = el('select');
      md.append(...(a.kind === 'note' ? [['', 'Sounds while the key is held'], ['toggle', 'Each press switches it on or off']]
        : [['', 'Send the value once'], ['hold', 'Value while held, then 0'], ['toggle', 'Each press switches it on or off'], ['step', 'Move up or down (for dials)'], ['relative', 'Only say how far it moved (endless dials)']]).map(([v, t]) => option(v, t)));
      md.value = a.mode || '';
      md.onchange = () => { setField(a, 'mode', md.value); if (['step', 'relative'].includes(md.value) && !a.step) a.step = 4; onChange(); draw(); };
      field(box, 'How', md);
      if (['step', 'relative'].includes(a.mode)) field(box, 'Change (negative is down)', whole(a.step, -63, 63, (v) => { a.step = v; onChange(); }));
      else field(box, a.kind === 'note' ? 'Velocity' : 'Value', whole(a.value, 0, 127, (v) => { a.value = v; onChange(); }));
    }
    box.append(el('p', 'hint', 'In your music program, choose "Mac Deck" as a MIDI input, or as a Mackie Control with Mac Deck as input and output. For other buttons and knobs, use the MIDI Learn of the program.'));
  };
  draw();
  return box;
}

function oscEditor(a, onChange) {
  const box = el('div');
  const text = (label, f, example, req) => {
    const i = el('input');
    Object.assign(i, { value: a[f] || '', placeholder: example, spellcheck: false });
    i.oninput = () => { if (f === 'release') setField(a, f, i.value); else a[f] = i.value; onChange(); };
    if (req) needs(i, () => blankText(a[f]));
    return field(box, label, i);
  };
  const draw = () => {
    box.replaceChildren();
    const row = el('div', 'inline'), host = el('input');
    Object.assign(host, { value: a.host, placeholder: 'This computer', spellcheck: false });
    host.oninput = () => { a.host = host.value.trim(); onChange(); };
    row.append(host, whole(a.port, 1, 65535, (v) => { a.port = v; onChange(); }));
    field(box, 'Address of the console or computer, and port', row);
    text('OSC address', 'address', '/eos/key/go_0', true);
    box.append(el('label', '', 'What to send'), seg([[false, 'Values'], [true, 'Move a level']], !!a.step, (v) => { a.step = v ? 0.05 : 0; onChange(); draw(); }));
    if (a.step) {
      const n = el('input');
      Object.assign(n, { type: 'number', min: -100, max: 100, value: Math.round(a.step * 100) });
      n.oninput = () => { a.step = Math.max(-100, Math.min(100, +n.value || 1)) / 100; onChange(); };
      field(box, 'Change in % (negative is down)', n);
      box.append(el('p', 'hint', 'Sends a level from 0 to 1 that goes up or down with every press or click of the dial. It starts at 0.'));
    } else {
      text('Values (may stay empty)', 'args', '1.0');
      text('Values when the key goes up (empty sends nothing)', 'release', '0.0');
      box.append(el('p', 'hint', 'Separate values with spaces. 1 is a whole number, 1.0 a number with decimals, and "in quotes" is text.'));
    }
    markNeeds();
  };
  draw();
  return box;
}

// Browser key codes -> USB HID keyboard usage codes, and names for showing them.
const IS_MAC = /Mac/.test(navigator.userAgent), IS_WIN = /Windows/.test(navigator.userAgent);   // else Linux

const HID = (() => {
  const m = {};
  for (let i = 0; i < 26; i++) m['Key' + String.fromCharCode(65 + i)] = 0x04 + i;
  for (let i = 1; i <= 9; i++) m['Digit' + i] = 0x1E + i - 1;
  m.Digit0 = 0x27;
  for (let i = 1; i <= 12; i++) m['F' + i] = 0x3A + i - 1;
  for (let i = 13; i <= 24; i++) m['F' + i] = 0x68 + i - 13;
  Object.assign(m, {
    Enter: 0x28, Escape: 0x29, Backspace: 0x2A, Tab: 0x2B, Space: 0x2C, Minus: 0x2D, Equal: 0x2E,
    BracketLeft: 0x2F, BracketRight: 0x30, Backslash: 0x31, Semicolon: 0x33, Quote: 0x34, Backquote: 0x35,
    Comma: 0x36, Period: 0x37, Slash: 0x38, CapsLock: 0x39, PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48,
    Insert: 0x49, Home: 0x4A, PageUp: 0x4B, Delete: 0x4C, End: 0x4D, PageDown: 0x4E, ArrowRight: 0x4F,
    ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52, NumLock: 0x53, NumpadDivide: 0x54, NumpadMultiply: 0x55,
    NumpadSubtract: 0x56, NumpadAdd: 0x57, NumpadEnter: 0x58, Numpad1: 0x59, Numpad2: 0x5A, Numpad3: 0x5B,
    Numpad4: 0x5C, Numpad5: 0x5D, Numpad6: 0x5E, Numpad7: 0x5F, Numpad8: 0x60, Numpad9: 0x61, Numpad0: 0x62,
    NumpadDecimal: 0x63, IntlBackslash: 0x64, ContextMenu: 0x65,
  });
  return m;
})();

const HID_NAME = (() => {
  const n = {};
  for (const [code, u] of Object.entries(HID)) {
    n[u] = code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '').replace(/^Numpad/, 'Num ')
      .replace('BracketLeft', '[').replace('BracketRight', ']').replace('Backslash', '\\').replace('Semicolon', ';')
      .replace('Quote', "'").replace('Backquote', '`').replace('Comma', ',').replace('Period', '.').replace('Slash', '/')
      .replace('Minus', '-').replace('Equal', '=');
  }
  return n;
})();

const MOD_BITS = { ctrl: 1, shift: 2, alt: 4, meta: 8 };
const MOD_NAMES = IS_MAC ? ['Ctrl', 'Shift', 'Option', 'Cmd'] : ['Ctrl', 'Shift', 'Alt', IS_WIN ? 'Win' : 'Super'];

function comboName(mods, keys) {
  const parts = [];
  for (let b = 0; b < 8; b++) if (mods & (1 << b)) parts.push((b >= 4 ? 'Right ' : '') + MOD_NAMES[b % 4]);
  for (const k of keys || []) parts.push(HID_NAME[k] || ('0x' + k.toString(16)));
  return parts.join(' + ') || 'Not set';
}

const MEDIA = [
  [0xE9, 'Volume up'], [0xEA, 'Volume down'], [0xE2, 'Mute'], [0xCD, 'Play / pause'],
  [0xB5, 'Next track'], [0xB6, 'Previous track'], [0xB7, 'Stop'], [0x6F, 'Screen brightness up'],
  [0x70, 'Screen brightness down'], [0x192, 'Calculator'], [0x194, 'File browser'], [0x223, 'Browser home'],
];

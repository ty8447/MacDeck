#include "Actions.h"
#include <Keyboard.h>
#include <MIDIUSB.h>

void actionsBegin() {
  MidiUSB.setName("Mac Deck");
  MidiUSB.setCables(1);
  MidiUSB.begin();
  Keyboard.begin();
}

static void midi(const uint8_t *m) {
  if (!(m[0] & 0x80)) return;                    // nothing to send
  midiEventPacket_t e = {(uint8_t)(m[0] >> 4), m[0], (uint8_t)(m[1] & 0x7F), (uint8_t)(m[2] & 0x7F)};
  MidiUSB.sendMIDI(e);
  MidiUSB.flush();
}

bool midiRead(uint8_t m[3]) {
  uint8_t p[4];
  while (MidiUSB.available() && MidiUSB.readPacket(p)) {
    uint8_t kind = p[1] & 0xF0;
    if (kind != 0x80 && kind != 0x90 && kind != 0xB0) continue;   // clock and the like
    memcpy(m, p + 1, 3);
    return true;
  }
  return false;
}

// Arduino Keyboard codes: 0x80+n is modifier bit n, 136+u is raw HID usage u (usages up to 0x77).
static void keys(const uint8_t *d, size_t n, bool down) {
  uint8_t mods = n ? d[0] : 0;
  for (int b = 0; b < 8; b++)
    if (mods & (1 << b)) down ? Keyboard.press(0x80 + b) : Keyboard.release(0x80 + b);
  for (size_t i = 1; i < n && i <= 6; i++)
    if (d[i] && d[i] <= 0x77) down ? Keyboard.press(136 + d[i]) : Keyboard.release(136 + d[i]);
}

void actionRun(const uint8_t *a, size_t len, ActionPhase phase) {
  if (!len) return;
  const uint8_t *d = a + 1;
  size_t n = len - 1;
  switch (a[0]) {
    case ACT_KEYS:
      if (phase != PHASE_RELEASE) keys(d, n, true);
      if (phase == PHASE_TAP) delay(10);
      if (phase != PHASE_PRESS) keys(d, n, false);
      break;
    case ACT_MEDIA:
      if (n < 2) return;
      if (phase != PHASE_RELEASE) Keyboard.consumerPress(d[0] | d[1] << 8);
      if (phase == PHASE_TAP) delay(10);
      if (phase != PHASE_PRESS) Keyboard.consumerRelease();
      break;
    case ACT_MIDI:             // three bytes for the press, three for the release
      if (n < 6) return;
      if (phase != PHASE_RELEASE) midi(d);
      if (phase == PHASE_TAP && d[3]) delay(10);
      if (phase != PHASE_PRESS) midi(d + 3);
      break;
    case ACT_TEXT:
      if (phase != PHASE_RELEASE) Keyboard.write(d, strnlen((const char *)d, n));
      break;
  }
}

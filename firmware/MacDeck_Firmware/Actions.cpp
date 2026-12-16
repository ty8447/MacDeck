#include "Actions.h"
#include <Keyboard.h>

void actionsBegin() { Keyboard.begin(); }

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
    case ACT_TEXT:
      if (phase != PHASE_RELEASE) Keyboard.write(d, strnlen((const char *)d, n));
      break;
  }
}

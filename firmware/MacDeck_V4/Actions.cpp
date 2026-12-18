#include "Actions.h"
#include "Ble.h"
#include <USB.h>
#include <USBHIDKeyboard.h>
#include <USBHIDConsumerControl.h>
#include <USBMIDI.h>

volatile bool usbHost = false;
static USBHIDKeyboard keyboard;
static USBHIDConsumerControl media;
static USBMIDI midiPort("Mac Deck");
static KeyReport report;

void actionsBegin() {
  keyboard.begin();
  media.begin();
  midiPort.begin();
}

static void send() {
  if (usbHost) keyboard.sendReport(&report);
  else bleSendKeys(report.modifiers, report.keys);
}

static void press(uint8_t usage, bool down) {
  if (!usage) return;
  for (int i = 0; i < 6; i++) if (report.keys[i] == usage) { if (!down) report.keys[i] = 0; return; }
  if (!down) return;
  for (int i = 0; i < 6; i++) if (!report.keys[i]) { report.keys[i] = usage; return; }
}

static void keys(const uint8_t *d, size_t n, bool down) {
  uint8_t mods = n ? d[0] : 0;
  report.modifiers = down ? report.modifiers | mods : report.modifiers & ~mods;
  for (size_t i = 1; i < n && i <= 6; i++) press(d[i], down);
  send();
}

void actionsReleaseAll() {
  memset(&report, 0, sizeof report);
  send();
  if (usbHost) media.release(); else bleSendConsumer(0);
}

static void consumer(uint16_t u) {
  if (usbHost) { if (u) media.press(u); else media.release(); }
  else bleSendConsumer(u);
}

static void midi(const uint8_t *m) {
  if (!(m[0] & 0x80)) return;
  midiEventPacket_t e = {(uint8_t)(m[0] >> 4), m[0], (uint8_t)(m[1] & 0x7F), (uint8_t)(m[2] & 0x7F)};
  midiPort.writePacket(&e);
}

bool midiRead(uint8_t m[3]) {
  midiEventPacket_t p;
  while (midiPort.readPacket(&p)) {
    uint8_t kind = p.byte1 & 0xF0;
    if (kind != 0x80 && kind != 0x90 && kind != 0xB0) continue;   // clock and the like
    m[0] = p.byte1; m[1] = p.byte2; m[2] = p.byte3;
    return true;
  }
  return false;
}

// Text in the US layout, as the USB keyboard types it.
extern const uint8_t KeyboardLayout_en_US[];
static void type(const uint8_t *s, size_t n) {
  for (size_t i = 0; i < n; i++) {
    uint8_t c = s[i] & 0x7F, k = KeyboardLayout_en_US[c];
    if (!k) continue;
    uint8_t mods = (k & 0x80 ? 0x02 : 0) | (k & 0x40 ? 0x40 : 0), usage = k & 0x3F;   // SHIFT, AltGr
    uint8_t down[2] = {mods, usage};
    keys(down, 2, true);
    delay(5);
    keys(down, 2, false);
    delay(5);
  }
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
      if (phase != PHASE_RELEASE) consumer(d[0] | d[1] << 8);
      if (phase == PHASE_TAP) delay(10);
      if (phase != PHASE_PRESS) consumer(0);
      break;
    case ACT_MIDI:
      if (n < 6) return;
      if (phase != PHASE_RELEASE) midi(d);
      if (phase == PHASE_TAP && d[3]) delay(10);
      if (phase != PHASE_PRESS) midi(d + 3);
      break;
    case ACT_TEXT:
      if (phase != PHASE_RELEASE) type(d, strnlen((const char *)d, n));
      break;
  }
}

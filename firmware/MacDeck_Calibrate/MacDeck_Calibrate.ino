// Mac Deck screen calibration: a temporary program that lines 15 squares up with the PCB cutouts.
// Build and flash: MacDeck_Firmware\tools\build_and_flash.ps1 -Sketch <this folder>
//
//   dial 1: move left / right          dial 2: move up / down
//   key 1 / 6: grid wider / narrower, the left column stays put
//   key 2 / 7: grid taller / shorter, the top row stays put
//   key 3 / 8: squares bigger / smaller (from their centres)
//   key 4 / 9: squares taller / shorter only (the screen's pixels may not be exactly square)
// Hold a key to repeat. The result is saved to /layout.bin by itself a second after the last change,
// next to the real firmware's files, and printed over USB serial. Send a line to print it again, or
// "set x0 y0 spanX spanY w h" to load numbers.
//   key 5 held for 1 s: back to the starting numbers from the PCB design
#include "Config.h"
#include "Input.h"
#include "Display.h"
#include "Health.h"
#include <LittleFS.h>

struct Layout {
  uint16_t magic = 0x4C44;         // "DL"
  uint16_t version = 2;            // version 1 stored the centre of the middle square instead of x0, y0
  // Starting numbers: SDButtonLayerPCB.step has 12.7 mm cutouts, 20.55 mm apart across and 20.00 mm
  // down, and the 5 inch 800x480 panel has 0.135 mm pixels. x0 and y0 come from the first fit.
  int16_t x0 = 93, y0 = 91;        // centre of the top-left square (key 1)
  int16_t spanX = 609, spanY = 296; // first to last column / row, centre to centre
  int16_t w = 94, h = 94;          // one square
};
static Layout now_, drawn;
static bool storageOk = false, dirty = false, everDrawn = false;
static uint32_t changedAt = 0;

static const uint16_t WHITE = 0xFFFF, YELLOW = 0xFFE0, GREY = 0x9CF3, BLACK = 0;

static int divRound(int a, int b) { return a >= 0 ? (a + b / 2) / b : -((-a + b / 2) / b); }
static int centreX(const Layout &l, int k) { return l.x0 + divRound((k % COLS) * l.spanX, COLS - 1); }
static int centreY(const Layout &l, int k) { return l.y0 + divRound((k / COLS) * l.spanY, ROWS - 1); }

static void fillClipped(int x, int y, int w, int h, uint16_t c) {
  int x1 = min(x + w, 800), y1 = min(y + h, 480);
  x = max(x, 0);
  y = max(y, 0);
  if (x1 > x && y1 > y) displayFillRect(x, y, x1 - x, y1 - y, c);
}

static void label(const Layout &l, int k, int dy, const char *s, uint16_t c) {
  int x = centreX(l, k) - (int)strlen(s) * 4, y = centreY(l, k) + dy;
  if (x < 0 || y < 0 || x + (int)strlen(s) * 8 > 800 || y + 16 > 480) return;
  if (c == BLACK) fillClipped(x, y, strlen(s) * 8, 16, BLACK);
  else displayText(x, y, s, c);
}

// erase = draw the same shapes in black, so nothing else flickers
static void draw(const Layout &l, bool erase) {
  static const char *const TOP[10] = {"WIDER", "TALLER", "BIGGER", "SQ TALL", "RESET", "NARROW", "SHORTER", "SMALLER", "SQ SHORT", ""};
  for (int k = 0; k < KEYS; k++) {
    int cx = centreX(l, k), cy = centreY(l, k), x = cx - l.w / 2, y = cy - l.h / 2;
    uint16_t c = erase ? BLACK : WHITE;
    fillClipped(x, y, l.w, 2, c);               // the outside edge of this line is the edge of the key
    fillClipped(x, y + l.h - 2, l.w, 2, c);
    fillClipped(x, y, 2, l.h, c);
    fillClipped(x + l.w - 2, y, 2, l.h, c);
    fillClipped(cx - 2, cy - 2, 4, 4, erase ? BLACK : YELLOW);
    char s[16] = "";
    if (k < 10) strcpy(s, TOP[k]);
    if (k == 10) snprintf(s, sizeof s, "X %d", l.x0);
    if (k == 11) snprintf(s, sizeof s, "Y %d", l.y0);
    if (k == 12) snprintf(s, sizeof s, "W %d", l.spanX);
    if (k == 13) snprintf(s, sizeof s, "H %d", l.spanY);
    if (k == 14) snprintf(s, sizeof s, "%dx%d", l.w, l.h);
    if (s[0]) label(l, k, 10, s, erase ? BLACK : GREY);
    healthFeed();
  }
}

static void printLayout() {
  Serial.printf("layout x0=%d y0=%d spanX=%d spanY=%d w=%d h=%d saved=%d storage=%d\n", now_.x0, now_.y0, now_.spanX, now_.spanY, now_.w, now_.h, !dirty, storageOk);
}

static void save() {
  if (storageOk) {
    File f = LittleFS.open("/layout.bin", "w");
    bool ok = f && f.write((const uint8_t *)&now_, sizeof now_) == sizeof now_;
    if (f) f.close();
    if (!ok) Serial.println("save failed");
  }
  dirty = false;
  printLayout();
}

static void clampLayout(Layout &l) {
  l.x0 = constrain(l.x0, 20, 400);
  l.y0 = constrain(l.y0, 20, 300);
  l.spanX = constrain(l.spanX, 320, 760);
  l.spanY = constrain(l.spanY, 160, 440);
  l.w = constrain(l.w, 40, 180);
  l.h = constrain(l.h, 40, 180);
}

static int repeats = 0;
static void touch(int k) {
  repeats++;
  switch (k) {
    case 0: now_.spanX++; break;
    case 5: now_.spanX--; break;
    case 1: now_.spanY++; break;
    case 6: now_.spanY--; break;
    case 2: if (now_.w < 180 && now_.h < 180) { now_.w++; now_.h++; } break;
    case 7: if (now_.w > 40 && now_.h > 40) { now_.w--; now_.h--; } break;
    case 3: now_.h++; break;
    case 8: now_.h--; break;
    case 4: if (repeats > 7) now_ = Layout(); break;   // held for about a second
  }
}

void setup() {
  healthBegin();
  Serial.begin(115200);
  displayBegin();
  storageOk = LittleFS.begin();
  if (storageOk) {
    File f = LittleFS.open("/layout.bin", "r");
    Layout t;
    if (f && f.read((uint8_t *)&t, sizeof t) == sizeof t && t.magic == now_.magic && (t.version == 1 || t.version == 2)) {
      if (t.version == 1) { t.x0 -= t.spanX / 2; t.y0 -= t.spanY / 2; t.version = 2; dirty = true; }
      now_ = t;
    }
    if (f) f.close();
  }
  clampLayout(now_);
}

void loop() {
  static int held = -1;
  static uint32_t nextRepeat = 0;
  healthFeed();
  Layout before = now_;
  InputEvent e;
  while (inputPop(e)) {
    if (e.kind == 1) (e.index == 0 ? now_.x0 : now_.y0) += e.index == 0 ? e.value : -e.value;   // dial 2 right = up
    else if (e.value) { held = e.index; repeats = 0; nextRepeat = millis() + 450; touch(held); }
    else if (e.index == held) held = -1;
  }
  if (held >= 0 && (int32_t)(millis() - nextRepeat) >= 0) { nextRepeat = millis() + 70; touch(held); }
  clampLayout(now_);
  if (memcmp(&before, &now_, sizeof now_)) { dirty = true; changedAt = millis(); }
  if (!everDrawn || memcmp(&drawn, &now_, sizeof now_)) {
    if (everDrawn) draw(drawn, true);
    drawn = now_;
    draw(drawn, false);
    everDrawn = true;
  }
  if (dirty && held < 0 && millis() - changedAt > 1000) save();
  static char line[48];
  static size_t n = 0;
  while (Serial.available()) {
    char c = Serial.read();
    if (c != '\n') { if (n < sizeof line - 1) line[n++] = c; continue; }
    line[n] = 0;
    n = 0;
    int v[6];
    if (sscanf(line, "set %d %d %d %d %d %d", v, v + 1, v + 2, v + 3, v + 4, v + 5) == 6) {
      now_.x0 = v[0]; now_.y0 = v[1]; now_.spanX = v[2]; now_.spanY = v[3]; now_.w = v[4]; now_.h = v[5];
      clampLayout(now_);
      save();
    } else printLayout();
  }
}

void setup1() { inputSetup(); }
void loop1() { inputLoop(); healthCore1Beat(); }

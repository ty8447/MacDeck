#include "Display.h"
#include <SPI.h>
#include <Adafruit_RA8875.h>

// The Adafruit library handles start-up and the hardware drawing engine; pixel streaming is done here
// directly so it can run at the fast clock while register reads stay at the safe one.
static Adafruit_RA8875 tft(PIN_TFT_CS, PIN_TFT_RST);

static void reg(uint8_t r, uint8_t v) {
  SPI.beginTransaction(SPISettings(SPI_PIXEL_HZ, MSBFIRST, SPI_MODE0));  // register writes are fine fast
  digitalWrite(PIN_TFT_CS, LOW); SPI.transfer(0x80); SPI.transfer(r); digitalWrite(PIN_TFT_CS, HIGH);
  digitalWrite(PIN_TFT_CS, LOW); SPI.transfer(0x00); SPI.transfer(v); digitalWrite(PIN_TFT_CS, HIGH);
  SPI.endTransaction();
}
static void reg16(uint8_t r, uint16_t v) { reg(r, v & 0xFF); reg(r + 1, v >> 8); }

static void window(int x0, int y0, int x1, int y1) {
  reg16(0x30, x0); reg16(0x32, y0); reg16(0x34, x1); reg16(0x36, y1);
}

bool displayBegin() {
  // Both chip selects high before any SPI traffic: two selected chips was the old "SD init failed".
#ifdef PIN_SD_CS
  pinMode(PIN_SD_CS, OUTPUT); digitalWrite(PIN_SD_CS, HIGH);
#endif
  pinMode(PIN_TFT_CS, OUTPUT); digitalWrite(PIN_TFT_CS, HIGH);
  if (!tft.begin(SCREEN_W == 800 ? RA8875_800x480 : RA8875_480x272)) return false;
  tft.displayOn(true);
  tft.GPIOX(true);
  tft.PWM1config(true, RA8875_PWM_CLK_DIV1024);
  tft.PWM1out(255);
  tft.graphicsMode();
  tft.fillScreen(RA8875_BLACK);
  return true;
}

void displayBrightness(uint8_t level) { tft.PWM1out(level); }

Layout layout;

bool layoutValid(const Layout &l) {
  return l.magic == 0x4C44 && l.version == LAYOUT_VERSION && l.w >= 40 && l.h >= 40 && l.w <= TILE && l.h <= TILE && (l.spanX > 0 || COLS == 1) && (l.spanY > 0 || ROWS == 1) && l.spanX >= 0 && l.spanY >= 0 &&
         l.x0 - l.w / 2 >= 0 && l.y0 - l.h / 2 >= 0 && l.x0 + l.spanX + (l.w + 1) / 2 <= SCREEN_W && l.y0 + l.spanY + (l.h + 1) / 2 <= SCREEN_H;
}

void displayClear() { tft.fillScreen(RA8875_BLACK); }

void displayText(int x, int y, int w, int h, const char *s, uint16_t color) {
  int n = strlen(s), e = 3;
  while (e > 0 && (n * 8 * (e + 1) > w - 6 || 16 * (e + 1) > h - 6)) e--;
  int cw = 8 * (e + 1), fit = (w - 4) / cw;
  if (n > fit) n = fit;
  window(0, 0, SCREEN_W - 1, SCREEN_H - 1);   // the pictures leave a smaller window behind
  tft.textMode();
  tft.textSetCursor(x + (w - n * cw) / 2, y + (h - 16 * (e + 1)) / 2);
  tft.textTransparent(color);
  tft.textEnlarge(e);
  tft.textWrite(s, n);
  tft.graphicsMode();
}

static bool blitting;
void displayBlitBegin(int x, int y, int w, int h) {
  window(x, y, x + w - 1, y + h - 1);
  reg16(0x46, x); reg16(0x48, y);    // memory write cursor
  SPI.beginTransaction(SPISettings(SPI_PIXEL_HZ, MSBFIRST, SPI_MODE0));
  digitalWrite(PIN_TFT_CS, LOW); SPI.transfer(0x80); SPI.transfer(0x02); digitalWrite(PIN_TFT_CS, HIGH);
  SPI.endTransaction();
  blitting = true;
}

void displayBlitData(const uint8_t *data, size_t bytes) {
  if (!blitting || !bytes) return;
  SPI.beginTransaction(SPISettings(SPI_PIXEL_HZ, MSBFIRST, SPI_MODE0));
  digitalWrite(PIN_TFT_CS, LOW);
  SPI.transfer(0x00);                // "data write" prefix, then the raw pixel bytes
  SPI.transfer(data, nullptr, bytes);
  digitalWrite(PIN_TFT_CS, HIGH);
  SPI.endTransaction();
}

bool displayBlitFile(fs::File &f, int x, int y, int w, int h) {
  static uint8_t buf[2][4096] __attribute__((aligned(4)));
  size_t left = (size_t)w * h * 2;
  int b = 0;
  bool sending = false, ok = true;
  displayBlitBegin(x, y, w, h);
  SPI.beginTransaction(SPISettings(SPI_PIXEL_HZ, MSBFIRST, SPI_MODE0));
  digitalWrite(PIN_TFT_CS, LOW);
  SPI.transfer(0x00);                // one "data write" prefix covers the whole rectangle
  while (left && ok) {
    size_t n = left < sizeof buf[0] ? left : sizeof buf[0];
    ok = f.read(buf[b], n) == n;
    if (sending) while (!SPI.finishedAsync()) {}
    sending = false;
    if (!ok) break;
    if (SPI.transferAsync(buf[b], nullptr, n)) sending = true;
    else SPI.transfer(buf[b], nullptr, n);
    left -= n;
    b ^= 1;
  }
  if (sending) while (!SPI.finishedAsync()) {}
  digitalWrite(PIN_TFT_CS, HIGH);
  SPI.endTransaction();
  displayBlitEnd();
  return ok;
}

void displayBlitEnd() {
  window(0, 0, SCREEN_W - 1, SCREEN_H - 1);
  blitting = false;
}

void displayFillRect(int x, int y, int w, int h, uint16_t color) {
  if (w <= 0 || h <= 0) return;
  tft.fillRect(x, y, w, h, color);
}

void displayDefaultTile(int key) {
  int x = tileX(key), y = tileY(key);
  tft.fillRect(x, y, layout.w, layout.h, 0x2104);
  char n[4];
  snprintf(n, sizeof n, "%d", key + 1);
  // print() in this library only works in the chip's text mode.
  tft.textMode();
  tft.textSetCursor(x + 18, y + 14);
  tft.textColor(0x8410, 0x2104);
  tft.textEnlarge(1);
  tft.textWrite(n);
  tft.graphicsMode();
}

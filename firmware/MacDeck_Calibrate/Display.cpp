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
  pinMode(PIN_SD_CS, OUTPUT); digitalWrite(PIN_SD_CS, HIGH);
  pinMode(PIN_TFT_CS, OUTPUT); digitalWrite(PIN_TFT_CS, HIGH);
  if (!tft.begin(RA8875_800x480)) return false;
  tft.displayOn(true);
  tft.GPIOX(true);
  tft.PWM1config(true, RA8875_PWM_CLK_DIV1024);
  tft.PWM1out(255);
  tft.graphicsMode();
  tft.fillScreen(RA8875_BLACK);
  return true;
}

void displayBrightness(uint8_t level) { tft.PWM1out(level); }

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

void displayBlitEnd() {
  window(0, 0, 799, 479);
  blitting = false;
}

void displayFillRect(int x, int y, int w, int h, uint16_t color) {
  if (w <= 0 || h <= 0) return;
  tft.fillRect(x, y, w, h, color);
}

void displayDefaultTile(int key) {
  int x = tileX(key), y = tileY(key);
  tft.fillRect(x, y, TILE, TILE, RA8875_BLACK);
  tft.fillRect(x + 6, y + 6, TILE - 12, TILE - 12, 0x2104);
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

void displayText(int x, int y, const char *s, uint16_t color) {
  tft.textMode();
  tft.textSetCursor(x, y);
  tft.textTransparent(color);
  tft.textEnlarge(0);
  tft.textWrite(s);
  tft.graphicsMode();
}

#include "Display.h"
#include "Board.h"
#include "Power.h"
#include <Adafruit_GFX.h>
#include <esp_lcd_panel_rgb.h>
#include <esp_lcd_panel_ops.h>

// The main board's wiring (hardware/v4/generator/design.js): 16 data wires, B3..B7, G2..G7, R3..R7.
static const int PIN_DATA[16] = {14, 38, 18, 17, 10, 39, 0, 45, 13, 15, 21, 1, 2, 42, 41, 40};
static const int PIN_HSYNC = 46, PIN_VSYNC = 3, PIN_DE = 5, PIN_PCLK = 7, PIN_BACKLIGHT = 16;

static esp_lcd_panel_handle_t panel;
static uint16_t *fb;    // SCREEN_W x SCREEN_H, RGB565 in the controller's byte order

// Text with the Adafruit font, drawn straight into the frame buffer.
class Canvas : public Adafruit_GFX {
 public:
  Canvas() : Adafruit_GFX(1024, 768) {}
  void drawPixel(int16_t x, int16_t y, uint16_t c) override {
    if (fb && x >= 0 && y >= 0 && x < SCREEN_W && y < SCREEN_H) fb[y * SCREEN_W + x] = c;
  }
  void fillRect(int16_t x, int16_t y, int16_t w, int16_t h, uint16_t c) override { displayFillRect(x, y, w, h, c); }
};
static Canvas canvas;

bool displayBegin() {
  if (!board.ok) return false;
  powerScreen(true);
  const Timing &t = board.timing;
  esp_lcd_rgb_panel_config_t c = {};
  c.clk_src = LCD_CLK_SRC_DEFAULT;
  c.timings.pclk_hz = t.pclk;
  c.timings.h_res = SCREEN_W;
  c.timings.v_res = SCREEN_H;
  c.timings.hsync_pulse_width = t.hPulse;
  c.timings.hsync_back_porch = t.hBack;
  c.timings.hsync_front_porch = t.hFront;
  c.timings.vsync_pulse_width = t.vPulse;
  c.timings.vsync_back_porch = t.vBack;
  c.timings.vsync_front_porch = t.vFront;
  c.timings.flags.pclk_active_neg = t.pclkFalling;
  c.data_width = 16;
  c.bits_per_pixel = 16;
  c.num_fbs = 1;
  // the screen is fed from two small buffers in fast memory, which keeps the picture steady while much is drawn
  c.bounce_buffer_size_px = SCREEN_W * 10;
  c.dma_burst_size = 64;
  c.hsync_gpio_num = PIN_HSYNC;
  c.vsync_gpio_num = PIN_VSYNC;
  c.de_gpio_num = PIN_DE;
  c.pclk_gpio_num = PIN_PCLK;
  c.disp_gpio_num = -1;   // DISP is on the PCA9536 (Power.cpp)
  for (int i = 0; i < 16; i++) c.data_gpio_nums[i] = PIN_DATA[i];
  c.flags.fb_in_psram = 1;
  if (esp_lcd_new_rgb_panel(&c, &panel) != ESP_OK) return false;
  if (esp_lcd_panel_reset(panel) != ESP_OK || esp_lcd_panel_init(panel) != ESP_OK) return false;
  void *buf = nullptr;
  if (esp_lcd_rgb_panel_get_frame_buffer(panel, 1, &buf) != ESP_OK || !buf) return false;
  fb = (uint16_t *)buf;
  displayClear();
  ledcAttach(PIN_BACKLIGHT, 20000, 8);
  return true;
}

void displayBrightness(uint8_t level) {
  if (!fb) return;
  ledcWrite(PIN_BACKLIGHT, level);
}

void displayFillRect(int x, int y, int w, int h, uint16_t color) {
  if (!fb) return;
  if (x < 0) { w += x; x = 0; }
  if (y < 0) { h += y; y = 0; }
  if (x + w > SCREEN_W) w = SCREEN_W - x;
  if (y + h > SCREEN_H) h = SCREEN_H - y;
  if (w <= 0 || h <= 0) return;
  for (int r = 0; r < h; r++) {
    uint16_t *p = fb + (y + r) * SCREEN_W + x;
    for (int i = 0; i < w; i++) p[i] = color;
  }
}

void displayClear() { displayFillRect(0, 0, SCREEN_W, SCREEN_H, 0); }

// ---------------- streaming ----------------
static int bx, by, bw, bh;
static uint32_t bAt, bEnd;   // pixel index inside the rectangle
static int carry = -1;       // the first byte of a pixel whose second byte comes with the next data

static inline void put(uint16_t c) {
  if (bAt >= bEnd) return;
  int x = bx + bAt % bw, y = by + bAt / bw;
  if (x >= 0 && y >= 0 && x < SCREEN_W && y < SCREEN_H) fb[y * SCREEN_W + x] = c;
  bAt++;
}

void displayBlitBegin(int x, int y, int w, int h) {
  bx = x; by = y; bw = w > 0 ? w : 1; bh = h; bAt = 0; bEnd = w > 0 && h > 0 ? (uint32_t)w * h : 0; carry = -1;
}

void displayBlitData(const uint8_t *d, size_t n) {
  if (!fb) return;
  if (carry >= 0 && n) { put(carry << 8 | *d++); n--; carry = -1; }
  // whole rows at once when the rectangle lies on the screen
  while (n >= 2 && bAt < bEnd) {
    int x = bx + bAt % bw, y = by + bAt / bw, run = bw - bAt % bw;
    if ((size_t)run > n / 2) run = n / 2;
    if (x >= 0 && y >= 0 && y < SCREEN_H && x + run <= SCREEN_W) {
      uint16_t *p = fb + y * SCREEN_W + x;
      for (int i = 0; i < run; i++, d += 2) p[i] = d[0] << 8 | d[1];
      bAt += run; n -= run * 2;
    } else { put(d[0] << 8 | d[1]); d += 2; n -= 2; }
  }
  if (n == 1) carry = *d;
}

void displayBlitEnd() { carry = -1; }

bool displayBlitFile(fs::File &f, int x, int y, int w, int h) {
  static uint8_t buf[TILE * 2 * 16];
  displayBlitBegin(x, y, w, h);
  uint32_t left = (uint32_t)w * h * 2;
  while (left) {
    int n = f.read(buf, min(left, (uint32_t)sizeof buf));
    if (n <= 0) return false;
    displayBlitData(buf, n);
    left -= n;
  }
  displayBlitEnd();
  return true;
}

// ---------------- text ----------------
void displayTextAt(int x, int y, int size, const char *s, uint16_t color) {
  canvas.setTextWrap(false);
  canvas.setTextSize(size);
  canvas.setTextColor(color);
  canvas.setCursor(x, y);
  canvas.print(s);
}

void displayText(int x, int y, int w, int h, const char *s, uint16_t color) {
  int n = strlen(s), size = 6;
  while (size > 1 && (n * 6 * size > w - 6 || 8 * size > h - 6)) size--;
  int fit = (w - 4) / (6 * size);
  char t[48];
  snprintf(t, sizeof t, "%.*s", min(n, min(fit, (int)sizeof t - 1)), s);
  n = strlen(t);
  displayTextAt(x + (w - n * 6 * size) / 2, y + (h - 8 * size) / 2, size, t, color);
}

void displayDefaultTile(int key) {
  int x = tileX(key), y = tileY(key);
  displayFillRect(x, y, layout.w, layout.h, 0x2104);
  char n[4];
  snprintf(n, sizeof n, "%d", key + 1);
  displayTextAt(x + 12, y + 10, 3, n, 0x8410);
}

static void thick(int x0, int y0, int x1, int y1, int t, uint16_t c) {
  for (int dx = -t / 2; dx <= t / 2; dx++)
    for (int dy = -t / 2; dy <= t / 2; dy++) canvas.drawLine(x0 + dx, y0 + dy, x1 + dx, y1 + dy, c);
}

void displayClockFace(int x, int y, int w, int h, int hour, int minute) {
  int cx = x + w / 2, cy = y + h / 2, r = min(w, h) * 42 / 100, t = max(2, r / 12);
  for (int i = 0; i < 12; i++) {
    float a = i * PI / 6;
    int in = i % 3 ? r * 85 / 100 : r * 75 / 100;
    thick(cx + sin(a) * in, cy - cos(a) * in, cx + sin(a) * r, cy - cos(a) * r, i % 3 ? t / 2 : t, i % 3 ? 0x8410 : 0xFFFF);
  }
  float ah = ((hour % 12) + minute / 60.0f) * PI / 6, am = minute * PI / 30;
  thick(cx, cy, cx + sin(ah) * r * 0.5f, cy - cos(ah) * r * 0.5f, t * 2, 0xFFFF);
  thick(cx, cy, cx + sin(am) * r * 0.8f, cy - cos(am) * r * 0.8f, t, 0x5D5F);
  canvas.fillCircle(cx, cy, t * 2, 0xFFFF);
}

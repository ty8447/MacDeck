#include "Boot.h"
#include <math.h>

static const uint8_t LOGO[6][3] = {{239, 83, 80}, {255, 167, 38}, {102, 187, 106}, {66, 165, 245}, {171, 71, 188}, {38, 198, 218}};
static const uint8_t SHELL[3] = {44, 48, 60};

static uint16_t shade(const uint8_t *c, float k) {
  if (k < 0) k = 0;
  if (k > 1) k = 1;
  return (int)(c[0] * k) >> 3 << 11 | (int)(c[1] * k) >> 2 << 5 | (int)(c[2] * k) >> 3;
}

// A rectangle with round corners, out of plain ones: one in the middle and a strip for every two lines of the corners.
static void rounded(int key, int x, int y, int w, int h, int r, uint16_t c, void (*paint)(int, int, int, int, int, uint16_t)) {
  if (r * 2 > w) r = w / 2;
  if (r * 2 > h) r = h / 2;
  paint(key, x, y + r, w, h - 2 * r, c);
  for (int i = 0; i < r; i += 2) {
    int in = r - (int)sqrtf((float)(r * r - (r - i) * (r - i)));
    int n = r - i < 2 ? 1 : 2;
    paint(key, x + in, y + i, w - 2 * in, n, c);
    paint(key, x + in, y + h - i - n, w - 2 * in, n, c);
  }
}

// How bright a key is at a moment, 0 to 1. `far` is its distance from the middle, 0 to 1.
static float glow(float f, float start, float far) {
  float k = 0, on = f - start;
  if (on > 0) k = on < 5 ? on / 5 : 1 - (on - 5) / 7;                       // lights up, then fades
  float ring = (f - 19) / 13 - far;                                         // the ring of light later on
  float pulse = 0.55f * (1 - fabsf(ring) / 0.28f);
  if (pulse > k) k = pulse;
  return k < 0 ? 0 : k;
}

void bootFrame(int f, int cols, int rows, int w, int h, void (*paint)(int, int, int, int, int, uint16_t)) {
  const int logo = rows / 2 * cols + cols / 2;                              // the key that shows it
  const float mx = (cols - 1) / 2.0f, my = (rows - 1) / 2.0f, most = sqrtf(mx * mx + my * my) + 0.01f;
  for (int k = 0; k < cols * rows; k++) {
    int c = k % cols, r = k / cols;
    if (k == logo && f >= 14) continue;
    float far = sqrtf((c - mx) * (c - mx) + (r - my) * (r - my)) / most, start = (float)(c + r) * 12 / (cols + rows);
    float now = glow(f, start, far), was = f ? glow(f - 1, start, far) : 0;
    if (k == logo && f >= 12) now = 0;
    if (f == BOOT_FRAMES - 1) now = 0;
    const uint8_t *color = LOGO[(c + r * 3) % 6];
    uint16_t a = shade(color, now), b = shade(color, was);
    if (a == b) continue;
    rounded(k, w / 10, h / 10, w - w / 10 * 2, h - h / 10 * 2, w / 7, a, paint);
  }
  // the logo: a small deck with six keys. Its keys come in one by one, and at the end it fades
  int ow = w * 92 / 100, oh = ow * 79 / 100, ox = (w - ow) / 2, oy = (h - oh) / 2, s = ow * 23 / 100;
  int out = BOOT_FRAMES - 1 - f;
  float fade = out >= 5 ? 1 : out / 5.0f;
  bool all = f == 14 || out < 5;
  if (f < 14) return;
  if (all) rounded(logo, ox, oy, ow, oh, ow / 8, shade(SHELL, fade), paint);
  for (int i = 0; i < 6; i++) {
    float on = (f - 15 - i * 1.5f) / 3, before = (f - 16 - i * 1.5f) / 3;
    if (on <= 0 || (before >= 1 && !all)) continue;
    int x = ox + ow * (95 + i % 3 * 275) / 1000, y = oy + oh * (121 + i / 3 * 403) / 1000;
    rounded(logo, x, y, s, s, s / 5, shade(LOGO[i], (on > 1 ? 1 : on) * fade), paint);
  }
}

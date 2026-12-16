// Draws the start-up picture as a film of raw RGB frames, to look at it without a deck:
//   g++ boot_preview.cpp ../Boot.cpp -o boot_preview && ./boot_preview 5 3 100 100 > boot.rgb
// Every frame is (cols x 120) by (rows x 120) pixels. See boot_preview.py, which makes a GIF of it.
#include "../Boot.h"
#include <cstdio>
#include <cstdlib>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

static int cols, rows, W, H;
static std::vector<uint8_t> pic;

static void paint(int k, int x, int y, int w, int h, uint16_t c) {
  int x0 = k % cols * 120 + (120 - W) / 2 + x, y0 = k / cols * 120 + (120 - H) / 2 + y;
  for (int j = y0; j < y0 + h; j++)
    for (int i = x0; i < x0 + w; i++) {
      uint8_t *p = &pic[(j * cols * 120 + i) * 3];
      p[0] = (c >> 11) * 255 / 31; p[1] = (c >> 5 & 63) * 255 / 63; p[2] = (c & 31) * 255 / 31;
    }
}

int main(int n, char **a) {
#ifdef _WIN32
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  if (n < 5) return 1;
  cols = atoi(a[1]); rows = atoi(a[2]); W = atoi(a[3]); H = atoi(a[4]);
  pic.assign(cols * rows * 120 * 120 * 3, 0);
  for (int f = 0; f < BOOT_FRAMES; f++) { bootFrame(f, cols, rows, W, H, paint); fwrite(pic.data(), 1, pic.size(), stdout); }
}

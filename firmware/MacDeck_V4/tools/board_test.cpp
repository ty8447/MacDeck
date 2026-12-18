// Reads every layout.json the board maker can make, as the deck does.
//   node ../../../hardware/v4/generator/all_layouts.js > all.txt   (one JSON per line)
//   g++ -O1 -Ihost board_test.cpp ../Board.cpp -o board_test && board_test all.txt
#include "../Board.h"
#include <cstdio>
#include <string>
int main(int argc, char **argv) {
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 2;
  static char line[65536];
  int n = 0, bad = 0;
  while (fgets(line, sizeof line, f)) {
    size_t len = strlen(line);
    while (len && (line[len - 1] == '\n' || line[len - 1] == '\r')) line[--len] = 0;
    if (!len) continue;
    // the line starts with the expected keys and dials: "cols rows dials {...}"
    int c, r, d, at;
    if (sscanf(line, "%d %d %d %n", &c, &r, &d, &at) != 3) return 3;
    Board b;
    const char *why = "";
    n++;
    bool ok = boardParse(line + at, len - at, b, &why);
    if (!ok || b.cols != c || b.rows != r || b.dials != d || !b.key[c * r - 1].set() || b.timing.pclk == 0) {
      if (bad++ < 5) printf("FAILED %d x %d, %d dials: %s\n", c, r, d, ok ? "wrong numbers" : why);
    }
  }
  printf("%d layouts, %d failed\n", n, bad);
  // and a broken one must be refused
  Board b;
  const char *why;
  if (boardParse("{\"screen\":{\"width\":800}", 23, b, &why)) { printf("a broken file was accepted\n"); return 1; }
  return bad != 0;
}

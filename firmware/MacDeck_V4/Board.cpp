#include "Board.h"
#include <LittleFS.h>

Board board;
int KEYS = 0, DIALS = 0, COLS = 0, ROWS = 0, SLOT_DIAL0 = 16, SLOT_DIAL_PRESS0 = 16, SLOT_MODE0 = 16, SLOTS = 16;
Layout layout{100, 100, 0, 0, 100, 100};
int SCREEN_W = 0, SCREEN_H = 0;

bool layoutValid(const Layout &l) {
  if (l.w < 40 || l.h < 40 || l.w > TILE || l.h > TILE || l.spanX < 0 || l.spanY < 0) return false;
  return l.x0 - l.w / 2 >= 0 && l.y0 - l.h / 2 >= 0 && l.x0 + l.spanX + (l.w + 1) / 2 <= SCREEN_W && l.y0 + l.spanY + (l.h + 1) / 2 <= SCREEN_H;
}

// Timings of the five screens the board maker draws for. They run in DE mode, where the porches only need to be long
// enough. The pixel clock is as fast as the controller can feed from its PSRAM; check it against the screen's data sheet.
// A layout.json may bring its own: "timing": {"pclk": 16000000, "h": [4, 8, 8], "v": [4, 8, 8], "falling": false}.
static Timing timingFor(int w, int h) {
  if (w <= 480) return {9000000, 4, 43, 8, 4, 12, 8, false};
  if (w == 800 && h == 480) return {16000000, 4, 8, 8, 4, 8, 8, true};
  if (w == 800) return {18000000, 4, 46, 16, 4, 23, 12, true};
  return {21000000, 20, 140, 160, 3, 20, 12, true};   // 1024 x 600: under the usual 51 MHz, so about 25 pictures a second
}

// ---------------- a very small JSON reader: enough for layout.json ----------------
namespace {
enum Kind : uint8_t { NUL, NUM, STR, ARR, OBJ };
struct Node { Kind kind; int16_t first = -1, next = -1; int16_t key = -1; double num = 0; uint16_t s = 0, n = 0; };
struct Doc {
  const char *t; size_t len, at = 0;
  Node nodes[1200]; int count = 0;
  bool bad = false;
  void ws() { while (at < len && strchr(" \t\r\n", t[at])) at++; }
  int add(Kind k) { if (count >= (int)(sizeof nodes / sizeof *nodes)) { bad = true; return -1; } nodes[count] = Node(); nodes[count].kind = k; return count++; }
  int str() {   // only plain names and words: layout.json has no escapes
    if (t[at] != '"') { bad = true; return -1; }
    size_t s = ++at;
    while (at < len && t[at] != '"') { if (t[at] == '\\') at++; at++; }
    if (at >= len) { bad = true; return -1; }
    int i = add(STR); if (i < 0) return -1;
    nodes[i].s = s; nodes[i].n = at - s; at++;
    return i;
  }
  int value(int depth = 0) {
    ws();
    if (at >= len || depth > 8) { bad = true; return -1; }
    char c = t[at];
    if (c == '"') return str();
    if (c == '{' || c == '[') {
      int i = add(c == '{' ? OBJ : ARR); if (i < 0) return -1;
      at++; ws();
      int last = -1;
      if (t[at] == (c == '{' ? '}' : ']')) { at++; return i; }
      while (!bad) {
        int k = -1;
        if (c == '{') { ws(); k = str(); ws(); if (bad || t[at] != ':') { bad = true; return -1; } at++; }
        int v = value(depth + 1); if (bad) return -1;
        nodes[v].key = k;
        if (last < 0) nodes[i].first = v; else nodes[last].next = v;
        last = v;
        ws();
        if (t[at] == ',') { at++; continue; }
        if (t[at] == (c == '{' ? '}' : ']')) { at++; return i; }
        bad = true;
      }
      return -1;
    }
    if (!strncmp(t + at, "true", 4)) { at += 4; int i = add(NUM); if (i >= 0) nodes[i].num = 1; return i; }
    if (!strncmp(t + at, "false", 5)) { at += 5; int i = add(NUM); return i; }
    if (!strncmp(t + at, "null", 4)) { at += 4; return add(NUL); }
    char *end; double d = strtod(t + at, &end);
    if (end == t + at) { bad = true; return -1; }
    at = end - t;
    int i = add(NUM); if (i >= 0) nodes[i].num = d;
    return i;
  }
  int get(int obj, const char *name) {
    if (obj < 0 || nodes[obj].kind != OBJ) return -1;
    for (int c = nodes[obj].first; c >= 0; c = nodes[c].next) {
      const Node &k = nodes[nodes[c].key];
      if (strlen(name) == k.n && !strncmp(t + k.s, name, k.n)) return c;
    }
    return -1;
  }
  int item(int arr, int n) {
    if (arr < 0 || nodes[arr].kind != ARR) return -1;
    for (int c = nodes[arr].first; c >= 0; c = nodes[c].next) if (!n--) return c;
    return -1;
  }
  int size(int arr) { int n = 0; if (arr >= 0 && nodes[arr].kind == ARR) for (int c = nodes[arr].first; c >= 0; c = nodes[c].next) n++; return n; }
  double num(int i, double otherwise = -1) { return i >= 0 && nodes[i].kind == NUM ? nodes[i].num : otherwise; }
};
}

static Doc *doc;   // large: kept off the stack

static ChipPin pinOf(int i) {
  ChipPin p;
  if (i < 0 || doc->nodes[i].kind != OBJ) return p;
  int c = doc->num(doc->get(i, "chip")), b = doc->num(doc->get(i, "bit"));
  if (c >= 0x08 && c < 0x78 && b >= 0 && b < 16) { p.chip = c; p.bit = b; }
  return p;
}

bool boardParse(const char *json, size_t len, Board &b, const char **why) {
  static const char *no = "";
  if (!why) why = &no;
  if (!doc) doc = (Doc *)ps_malloc(sizeof(Doc));
  if (!doc) doc = (Doc *)malloc(sizeof(Doc));
  if (!doc) { *why = "no memory"; return false; }
  new (doc) Doc();
  doc->t = json; doc->len = len;
  int root = doc->value();
  if (doc->bad || root < 0 || doc->nodes[root].kind != OBJ) { *why = "not a layout.json"; return false; }
  Board n;
  int s = doc->get(root, "screen");
  n.inches = doc->num(doc->get(s, "inches"), 0);
  n.width = doc->num(doc->get(s, "width"), 0);
  n.height = doc->num(doc->get(s, "height"), 0);
  n.pins = doc->num(doc->get(s, "pins"), 40);
  if (n.width < 320 || n.width > 1024 || n.height < 240 || n.height > 768) { *why = "screen size"; return false; }
  n.timing = timingFor(n.width, n.height);
  int t = doc->get(root, "timing");
  if (t >= 0) {
    int h = doc->get(t, "h"), v = doc->get(t, "v");
    n.timing.pclk = doc->num(doc->get(t, "pclk"), n.timing.pclk);
    if (doc->size(h) == 3) { n.timing.hPulse = doc->num(doc->item(h, 0)); n.timing.hBack = doc->num(doc->item(h, 1)); n.timing.hFront = doc->num(doc->item(h, 2)); }
    if (doc->size(v) == 3) { n.timing.vPulse = doc->num(doc->item(v, 0)); n.timing.vBack = doc->num(doc->item(v, 1)); n.timing.vFront = doc->num(doc->item(v, 2)); }
    n.timing.pclkFalling = doc->num(doc->get(t, "falling"), n.timing.pclkFalling) != 0;
  }
  int cols = doc->num(doc->get(root, "columns"), 0), rows = doc->num(doc->get(root, "rows"), 0);
  int keys = doc->get(root, "keys"), dials = doc->get(root, "dials"), chips = doc->get(root, "chips");
  if (cols < 1 || rows < 1 || cols * rows > MAX_KEYS || doc->size(keys) != cols * rows) { *why = "keys"; return false; }
  if (doc->size(dials) > MAX_DIALS) { *why = "dials"; return false; }
  if (doc->size(chips) < 1 || doc->size(chips) > MAX_CHIPS) { *why = "chips"; return false; }
  n.chips = doc->size(chips);
  for (int i = 0; i < n.chips; i++) n.chip[i] = doc->num(doc->item(chips, i), 0);
  for (int i = 0; i < cols * rows; i++) if (!(n.key[i] = pinOf(doc->item(keys, i))).set()) { *why = "a key without a pin"; return false; }
  int nd = doc->size(dials);
  n.cols = cols; n.rows = rows; n.dials = nd;
  for (int i = 0; i < nd; i++) {
    int d = doc->item(dials, i);
    n.dialA[i] = pinOf(doc->get(d, "a")); n.dialB[i] = pinOf(doc->get(d, "b")); n.dialPush[i] = pinOf(doc->get(d, "push"));
    if (!n.dialA[i].set() || !n.dialB[i].set()) { *why = "a dial without pins"; return false; }
  }
  n.keysChanged = doc->num(doc->get(root, "keysChanged"), 47);
  n.charging = pinOf(doc->get(root, "charging"));
  n.usb = pinOf(doc->get(root, "usb"));
  n.screenOn = pinOf(doc->get(root, "screenOn"));
  int st = doc->get(root, "storage");
  if (st >= 0) {
    n.sdClock = doc->num(doc->get(st, "clock"), 43);
    n.sdCommand = doc->num(doc->get(st, "command"), 44);
    int d = doc->get(st, "data");
    for (int i = 0; i < 4 && i < doc->size(d); i++) n.sdData[i] = doc->num(doc->item(d, i), n.sdData[i]);
  }
  int pa = doc->get(root, "panels");
  n.panels = min(doc->size(pa), MAX_PANELS);
  for (int i = 0; i < n.panels; i++) for (int j = 0; j < 4; j++) n.panel[i][j] = doc->num(doc->item(doc->item(pa, i), j), 0);
  int l = doc->get(root, "layout");
  if (doc->size(l) != 6) { *why = "layout"; return false; }
  int16_t *f = &n.layout.x0;
  for (int j = 0; j < 6; j++) f[j] = doc->num(doc->item(l, j), 0);
  int sw = SCREEN_W, sh = SCREEN_H;
  SCREEN_W = n.width; SCREEN_H = n.height;
  // the board maker makes each key a little larger than its window: at the edge of the screen it gives up those pixels
  for (int i = 0; i < 12 && !layoutValid(n.layout) && n.layout.w > 40; i++) { n.layout.w -= 2; n.layout.h -= 2; }
  bool fits = layoutValid(n.layout);
  SCREEN_W = sw; SCREEN_H = sh;
  if (!fits) { *why = "the keys do not fit the screen, or are larger than 160 pixels"; return false; }
  n.ok = true;
  b = n;
  return true;
}

// The counts the rest of the firmware works with, and the action slots as the app numbers them.
static void useBoard() {
  COLS = board.ok ? board.cols : 0; ROWS = board.ok ? board.rows : 0; KEYS = COLS * ROWS; DIALS = board.ok ? board.dials : 0;
  SLOT_DIAL0 = KEYS > 16 ? KEYS : 16;
  SLOT_DIAL_PRESS0 = SLOT_DIAL0 + DIALS * 2;
  SLOT_MODE0 = SLOT_DIAL_PRESS0 + DIALS;
  SLOTS = SLOT_MODE0 + DIALS * (MODES - 1) * 3;
  if (board.ok) { SCREEN_W = board.width; SCREEN_H = board.height; layout = board.layout; }
}

bool boardLoad() {
  File f = LittleFS.open("/board.json", "r");
  if (!f) return false;
  size_t n = f.size();
  char *s = (char *)malloc(n + 1);
  bool ok = s && f.read((uint8_t *)s, n) == n;
  f.close();
  if (ok) { s[n] = 0; ok = boardParse(s, n, board, nullptr); }
  free(s);
  useBoard();
  return ok;
}

bool boardSave(const char *json, size_t len) {
  static Board check;
  if (!boardParse(json, len, check, nullptr)) return false;
  File f = LittleFS.open("/board.json", "w");
  if (!f) return false;
  bool ok = f.write((const uint8_t *)json, len) == len;
  f.close();
  if (!ok) LittleFS.remove("/board.json");
  return ok;
}

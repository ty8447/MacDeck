#include "Cache.h"
#include "Config.h"
#include "Storage.h"
#include <FSImpl.h>
#include <memory>
#include <vector>

// a picture in PSRAM. It is freed when it is dropped from the list and no reader has it open any more
struct Pic {
  String path;
  uint8_t *data = nullptr;
  size_t size = 0, filled = 0;
  uint32_t used = 0;
  ~Pic() { if (data) free(data); }
  bool ready() const { return data && filled == size; }
};
typedef std::shared_ptr<Pic> PicPtr;

class MemFile : public fs::FileImpl {
  PicPtr p;
  size_t at = 0;
public:
  explicit MemFile(PicPtr pic) : p(pic) {}
  size_t write(const uint8_t *, size_t) override { return 0; }
  size_t read(uint8_t *buf, size_t n) override {
    if (at >= p->size) return 0;
    if (n > p->size - at) n = p->size - at;
    memcpy(buf, p->data + at, n);
    at += n;
    return n;
  }
  void flush() override {}
  bool seek(uint32_t pos, SeekMode mode) override {
    size_t to = mode == SeekSet ? pos : mode == SeekCur ? at + pos : p->size - pos;
    if (to > p->size) return false;
    at = to;
    return true;
  }
  size_t position() const override { return at; }
  size_t size() const override { return p->size; }
  bool setBufferSize(size_t) override { return true; }
  void close() override {}
  time_t getLastWrite() override { return 0; }
  const char *path() const override { return p->path.c_str(); }
  const char *name() const override { int i = p->path.lastIndexOf('/'); return p->path.c_str() + i + 1; }
  boolean isDirectory() override { return false; }
  fs::FileImplPtr openNextFile(const char *) override { return fs::FileImplPtr(); }
  boolean seekDir(long) override { return false; }
  String getNextFileName() override { return String(); }
  String getNextFileName(bool *) override { return String(); }
  void rewindDirectory() override {}
  operator bool() override { return true; }
};

static std::vector<PicPtr> pics;
static uint8_t pagesDone;                 // pages walked since the page on the screen changed, or since something was stored
static size_t held;                       // bytes in PSRAM
static uint32_t hits, tick;
static const size_t MOST = 12u << 20;     // at most 12 MB of the 16 MB
static const size_t SPARE = 3u << 20;     // and always 3 MB of PSRAM left for the screen and the rest

static PicPtr find(const char *path) {
  for (auto &p : pics) if (p->path == path) return p;
  return PicPtr();
}
static void drop(size_t i) { held -= pics[i]->size; pics.erase(pics.begin() + i); }

// room for n more bytes: drops the pictures used longest ago, but never one of the page on the screen
static bool room(size_t n, const char *keep) {
  while (held + n > MOST || ESP.getFreePsram() < n + SPARE) {
    int old = -1;
    for (size_t i = 0; i < pics.size(); i++)
      if (!pics[i]->path.startsWith(keep) && (old < 0 || pics[i]->used < pics[old]->used)) old = i;
    if (old < 0) return false;
    drop(old);
  }
  return true;
}

File picOpen(const char *path) {
  if (storageOnChip()) {
    PicPtr p = find(path);
    if (p && p->ready()) { p->used = ++tick; hits++; return File(std::make_shared<MemFile>(p)); }
  }
  return pictures.open(path, "r");
}

void picForget(const char *path) {
  pagesDone = 0;                            // look again: there may be something new to copy
  for (size_t i = 0; i < pics.size(); i++) if (pics[i]->path == path) { drop(i); return; }
}
void picForgetAll() { pics.clear(); held = 0; pagesDone = 0; }

void picStats(uint32_t out[3]) {
  uint32_t n = 0;
  for (auto &p : pics) n += p->ready();
  out[0] = held; out[1] = n; out[2] = hits;
}

// ---- copying, a little at a time: the page on the screen, then the others in turn
static int walkPage = -1, shownPage = -1;
static File dir, cur;
static PicPtr filling;

static void stopFill() { if (cur) cur.close(); filling.reset(); }

void picIdle(int page) {
  if (!storageOnChip()) return;
  if (page != shownPage) {                  // a new page: its pictures first
    shownPage = page; walkPage = page; pagesDone = 0;
    if (dir) dir.close();
    stopFill();
  }
  char keep[8];
  snprintf(keep, sizeof keep, "/p/%02d/", shownPage);
  if (filling) {                            // go on with the picture being copied
    if (!find(filling->path.c_str())) { stopFill(); return; }   // written or deleted meanwhile
    size_t n = min((size_t)8192, filling->size - filling->filled);
    int got = cur.read(filling->data + filling->filled, n);
    if (got <= 0) { picForget(filling->path.c_str()); stopFill(); return; }
    filling->filled += got;
    if (filling->ready()) stopFill();
    return;
  }
  if (pagesDone >= PAGES) return;           // everything there is room for is copied
  if (!dir) {
    char d[8];
    snprintf(d, sizeof d, "/p/%02d", walkPage);
    dir = pictures.open(d);
    if (!dir || !dir.isDirectory()) { if (dir) dir.close(); walkPage = (walkPage + 1) % PAGES; pagesDone++; return; }
  }
  File f = dir.openNextFile();
  if (!f) { dir.close(); walkPage = (walkPage + 1) % PAGES; pagesDone++; return; }
  String path = String(f.path());
  size_t size = f.size();
  if (find(path.c_str()) || size < 4 || f.isDirectory()) { f.close(); return; }
  // the page on the screen may push out pictures of other pages; other pages only fill free room, so they never push
  // each other out over and over
  bool mine = path.startsWith(keep);
  if (mine ? !room(size, keep) : (held + size > MOST || ESP.getFreePsram() < size + SPARE)) { f.close(); return; }
  PicPtr p = std::make_shared<Pic>();
  p->path = path; p->size = size; p->used = mine ? ++tick : 0;
  p->data = (uint8_t *)ps_malloc(size);
  if (!p->data) { f.close(); return; }
  held += size;
  pics.push_back(p);
  filling = p; cur = f;
}

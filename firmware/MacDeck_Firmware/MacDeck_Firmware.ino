// Mac Deck firmware. Build with tools/build_and_flash.ps1, not the Arduino IDE's Upload button.
// Board: "Arduino Nano RP2040 Connect" (Earle Philhower rp2040 core), Flash Size "16MB (Sketch: 8MB, FS: 8MB)",
// USB Stack "Pico SDK", plus build.boot2=boot2_generic_03h_4_padded_checksum. That last setting matters:
// this board's flash chip is an Adesto AT25SF128A, and the core's default start-up code (written for a
// Winbond chip) cannot restore fast reads after a flash write, so the first icon save froze the deck.
//
// Core 1 reads keys and dials (Input.cpp). Core 0 runs the screen, storage, USB keyboard and the
// app link. In standalone mode the deck runs its saved actions itself. In host mode (the app is
// connected and asked for it) it only reports events. See PROTOCOL.md.
#include "Config.h"
#include "Input.h"
#include "Display.h"
#include "Storage.h"
#include "Actions.h"
#include "Protocol.h"
#include "Health.h"
#include "Anim.h"
#include "FlashFast.h"
#include "Update.h"
#include "Net.h"
#include "Boot.h"
#include <Keyboard.h>
#include <pico/unique_id.h>
#include <LittleFS.h>
#include <hardware/watchdog.h>
#include <hardware/structs/watchdog.h>

static uint8_t actions[SLOTS][ACTION_MAX];
static Settings settings;
static bool hostMode = false, portWasOpen = false;
static bool displayOk = false, storageOk = false;
static int currentPage = 0;   // page 0 is home: shown at power-on
static int pendingPage = -1;  // a key asked for this page while the deck was busy drawing
static uint8_t history[8], historyLen;   // pages shown before, for "back"
static bool pageActions;      // the current page has actions of its own (app 1.7 and newer)
static uint8_t dialMode[DIALS + 1];   // which function of each dial, on the deck alone

// Timers and stopwatches that run on the deck alone. A timer counts down from len, a stopwatch shows time since t0.
struct Run { bool on, going; uint8_t page, key, kind; uint32_t t0, len, shown; };
static Run runs[8];
static const uint16_t RUN_RED = 0xE1C6;

static uint64_t stateMask[PAGES];   // bit per key: show its second look
static uint32_t flashEnd[KEYS];
static uint64_t heldMask;           // bit per key: held down now
static uint64_t appMask;            // bit per key: shows something the app drew that is not in storage

bool keyShowsAlt(int page, int key) {
  return (stateMask[page] >> key & 1) && storageOk && storageHasLook(page, key, true);
}

static uint16_t rd16(const uint8_t *p) { return p[0] | p[1] << 8; }
// Stored actions are zero-padded to ACTION_MAX. Pass the whole slot: trimming trailing zeros broke
// media keys, whose usage codes (0x00EA volume down) end in a zero byte.
static size_t actionLen(const uint8_t *a) { return a[0] ? ACTION_MAX : 0; }

static void frame(int k, int in, int t, uint16_t color) {
  int x = tileX(k) + in, y = tileY(k) + in, w = layout.w - 2 * in, h = layout.h - 2 * in;
  displayFillRect(x, y, w, t, color);
  displayFillRect(x, y + h - t, w, t, color);
  displayFillRect(x, y + t, t, h - 2 * t, color);
  displayFillRect(x + w - t, y + t, t, h - 2 * t, color);
}

// The highlight of a held key: white, with a dark line inside so it also shows on a white picture.
// The unlock key: keys with ACT_GUARD work only while one is held, and look dimmed until then. By key, so a page
// change while it is held cannot leave the deck unlocked.
static uint64_t unlockMask, guardPassed;
static bool locked(int k) { return k < KEYS && actions[k][0] == ACT_GUARD && !unlockMask; }

void keyPainted(int k) {
  if (!displayOk) return;
  // dimmed: every other line black, so it also works over pictures and animations
  if (locked(k)) for (int y = 1; y < layout.h; y += 2) displayFillRect(tileX(k), tileY(k) + y, layout.w, 1, 0);
  if (!(heldMask >> k & 1) || !settings.highlight) return;
  // wide, so it shows around a finger
  frame(k, 0, 8, 0xFFFF);
  frame(k, 8, 2, 0x0000);
}

// Icon if there is one, an animation is started separately, otherwise a blank (black) key. Page 0
// with nothing stored yet shows numbered gray tiles so a fresh deck visibly works.
static void drawKey(int k) {
  bool alt = keyShowsAlt(currentPage, k);
  if (storageOk && storageDrawIcon(currentPage, k, alt)) return;
  if (storageOk && LittleFS.exists(keyPath(currentPage, k, true, alt))) return;
  if (currentPage == 0 && !LittleFS.exists("/p/00")) displayDefaultTile(k);
  else displayFillRect(tileX(k), tileY(k), layout.w, layout.h, 0);
}

// Draws a key again from storage, e.g. after its state changed or a flash ended.
static void redrawKey(int k) {
  flashEnd[k] = 0;
  appMask &= ~(1ULL << k);
  animStop(k);
  drawKey(k);
  if (storageOk) animStartKey(currentPage, k);
  keyPainted(k);
}

static void unlockChanged() {
  for (int k = 0; k < KEYS; k++) if (actions[k][0] == ACT_GUARD && !flashEnd[k] && !(appMask >> k & 1)) redrawKey(k);
}

// A colored frame around a key for a moment: the app's way to say "that worked" or "that failed".
static void flashKey(int k, uint16_t color, uint16_t ms) {
  animStop(k);                        // its next frame would paint over the frame
  frame(k, 0, 6, color);
  flashEnd[k] = (millis() + ms) | 1;  // 0 means no flash
}

static void defaultActions();
// The actions of a page. Before app 1.7 only the home page had any, in /actions.bin.
static void loadActions(int page) {
  pageActions = storageOk && storageLoadPageActions(page, actions);
  if (!pageActions && page == 0 && (!storageOk || !storageLoadActions(actions))) defaultActions();
}

static void drawRun(Run &r);
static void drawMode(int k);
static void showPage(int page) {
  pendingPage = -1;
  if (page != currentPage) { loadActions(page); memset(dialMode, 0, sizeof dialMode); }
  animStopAll();
  memset(flashEnd, 0, sizeof flashEnd);
  appMask = 0;
  currentPage = page;
  if (!displayOk) return;
  for (int k = 0; k < KEYS; k++) {
    drawKey(k); healthFeed();
    inputService();
    if (pendingPage >= 0) return;   // a key asked for another page: no need to finish this one
  }
  if (storageOk) animStartPage(page);
  for (Run &r : runs) if (r.on && r.page == page) { r.shown = ~0u; drawRun(r); }
  for (int k = 0; k < KEYS; k++) keyPainted(k);
}

// Draws the highlight on press and takes it away on release. What the app drew, only the app can draw again:
// it does so when it hears of the release.
static void highlightKey(int k, bool down) {
  if (down) heldMask |= 1ULL << k; else heldMask &= ~(1ULL << k);
  if (!displayOk || !settings.highlight) return;
  if (down) keyPainted(k);
  else if (!flashEnd[k] && !(appMask >> k & 1)) redrawKey(k);
}

// A page key pressed on the deck itself, without the app.
static void goPage(const uint8_t *a) {
  int to;
  if (a[1] == 1) {                    // back: the page before, or the one that holds this folder
    if (historyLen) to = history[--historyLen];
    else if (a[2] < PAGES && a[2] != currentPage) to = a[2];
    else return;
  }
  else {
    to = a[2];
    if (to >= PAGES || to == currentPage) return;
    if (historyLen == sizeof history) memmove(history, history + 1, --historyLen);
    history[historyLen++] = currentPage;
  }
  pendingPage = to;
}

// ---------------- timers and dial functions on the deck alone ----------------
static uint32_t runSeconds(const Run &r) {
  uint32_t passed = r.going ? millis() - r.t0 : r.t0;   // a stopwatch that waits keeps what it had in t0
  return r.kind ? passed / 1000 : (r.len > passed ? (r.len - passed + 999) / 1000 : 0);
}
static void drawRun(Run &r) {
  uint32_t s = runSeconds(r);
  if (s == r.shown || r.page != currentPage || !displayOk || (hostMode && protocolLinkOpen())) return;   // with the app, it draws
  r.shown = s;
  char t[12];
  if (s >= 3600) snprintf(t, sizeof t, "%lu:%02lu:%02lu", s / 3600, s / 60 % 60, s % 60); else snprintf(t, sizeof t, "%lu:%02lu", s / 60, s % 60);
  int k = r.key;
  animStop(k);
  displayFillRect(tileX(k), tileY(k), layout.w, layout.h, 0);
  displayText(tileX(k), tileY(k), layout.w, layout.h, t, 0xFFFF);
  if (r.going) frame(k, 0, max(3, layout.w / 20), RUN_RED);
  keyPainted(k);
}
static void pressTimer(int k, const uint8_t *a) {
  uint32_t len = a[2] | a[3] << 8 | (uint32_t)a[4] << 16 | (uint32_t)a[5] << 24;
  for (Run &r : runs) if (r.on && r.page == currentPage && r.key == k) {
    if (a[1]) {                                   // a stopwatch waits, and goes on with the next press
      if (r.going) { r.t0 = millis() - r.t0; r.going = false; } else { r.t0 = millis() - r.t0; r.going = true; }
      r.shown = ~0u; drawRun(r);
    } else { r.on = false; redrawKey(k); }        // a timer that runs is stopped
    return;
  }
  for (Run &r : runs) if (!r.on) {
    r = Run{true, true, (uint8_t)currentPage, (uint8_t)k, a[1], millis(), len * 1000, ~0u};
    drawRun(r);
    return;
  }
}
static void tickRuns() {
  for (Run &r : runs) {
    if (!r.on) continue;
    if (!r.kind && r.going && millis() - r.t0 >= r.len) {   // rang
      r.on = false;
      if (r.page == currentPage) { redrawKey(r.key); flashKey(r.key, 0xFD20, 3000); }
      continue;
    }
    drawRun(r);
  }
}
// The key that switches a dial shows the name of what the dial does now. The first function is its stored picture.
static void drawMode(int k) {
  const uint8_t *a = actions[k];
  if (a[0] != ACT_DIAL_NEXT || a[1] >= DIALS || !displayOk) return;
  int m = dialMode[a[1]];
  if (!m) { redrawKey(k); return; }
  const char *name = (const char *)a + 3;
  for (int i = 0; i < m && name < (const char *)a + ACTION_MAX; i++) name += strnlen(name, ACTION_MAX) + 1;
  char t[ACTION_MAX];
  snprintf(t, sizeof t, "%s", name < (const char *)a + ACTION_MAX && *name ? name : "");
  if (!*t) snprintf(t, sizeof t, "%d", m + 1);
  animStop(k);
  displayFillRect(tileX(k), tileY(k), layout.w, layout.h, 0);
  displayText(tileX(k), tileY(k), layout.w, layout.h, t, 0xFFFF);
  keyPainted(k);
}
static void nextMode(const uint8_t *a) {
  if (a[1] >= DIALS) return;
  int n = a[2] ? min((int)a[2], MODES) : 1;
  dialMode[a[1]] = (dialMode[a[1]] + 1) % n;
  for (int k = 0; k < KEYS; k++) if (actions[k][0] == ACT_DIAL_NEXT && actions[k][1] == a[1]) drawMode(k);
}

// ---------------- messages from the app ----------------
void handleMessage(uint8_t type, uint8_t seq, const uint8_t *p, uint32_t len) {
  healthStage(ST_MESSAGE, type);
  uint8_t st = ACK_OK;
  switch (type) {
    case MSG_HELLO: {
      uint8_t info[64] = {PROTOCOL_VERSION, COLS, ROWS, DIALS, (uint8_t)layout.w, 0, (uint8_t)layout.h, 0};
      uint32_t total = storageOk ? storageTotal() : 0, used = storageOk ? storageUsed() : 0;
      memcpy(info + 8, &total, 4);
      memcpy(info + 12, &used, 4);
      info[16] = hostMode;
      info[17] = bootReport.froze;
      info[18] = bootReport.stage;
      info[19] = bootReport.message;
      info[20] = safeMode;
      info[21] = currentPage;
      updateAppSeen();
      size_t v = strlen(FW_VERSION);
      memcpy(info + 22, FW_VERSION, v);
      protocolSend(MSG_INFO, seq, info, 22 + v);
      break;
    }
    case MSG_IMAGE: {
      if (len < 6) { st = ACK_BAD_LENGTH; break; }
      int k = p[0], w = rd16(p + 2), h = rd16(p + 4);
      if (k >= KEYS || !w || !h || w > layout.w || h > layout.h) { st = ACK_BAD_ARG; break; }
      if (len != 6 + (uint32_t)w * h * 2) { st = ACK_BAD_LENGTH; break; }
      animStop(k);
      flashEnd[k] = 0;
      if (w < layout.w || h < layout.h) displayFillRect(tileX(k), tileY(k), layout.w, layout.h, 0);
      displayBlitBegin(tileX(k) + (layout.w - w) / 2, tileY(k) + (layout.h - h) / 2, w, h);
      displayBlitData(p + 6, len - 6);
      displayBlitEnd();
      appMask |= 1ULL << k;
      keyPainted(k);
      if (p[1] & 1) { healthStage(ST_SAVE, type); st = storageOk && storageSaveIcon(currentPage, k, false, w, h, p + 6) ? ACK_OK : ACK_STORAGE; }
      break;
    }
    case MSG_IMAGE_REGION: {
      if (len < 9) { st = ACK_BAD_LENGTH; break; }
      int k = p[0], x = rd16(p + 1), y = rd16(p + 3), w = rd16(p + 5), h = rd16(p + 7);
      if (k >= KEYS || !w || !h || x + w > layout.w || y + h > layout.h) { st = ACK_BAD_ARG; break; }
      if (len != 9 + (uint32_t)w * h * 2) { st = ACK_BAD_LENGTH; break; }
      displayBlitBegin(tileX(k) + x, tileY(k) + y, w, h);
      displayBlitData(p + 9, len - 9);
      displayBlitEnd();
      appMask |= 1ULL << k;
      break;
    }
    case MSG_FILL_RECT: {
      if (len != 11) { st = ACK_BAD_LENGTH; break; }
      int k = p[0], x = rd16(p + 1), y = rd16(p + 3), w = rd16(p + 5), h = rd16(p + 7);
      if (k >= KEYS || x + w > layout.w || y + h > layout.h) { st = ACK_BAD_ARG; break; }
      displayFillRect(tileX(k) + x, tileY(k) + y, w, h, rd16(p + 9));
      appMask |= 1ULL << k;
      break;
    }
    case MSG_FILL: {
      if (len != 4) { st = ACK_BAD_LENGTH; break; }
      int k = p[0];
      if (k >= KEYS) { st = ACK_BAD_ARG; break; }
      uint16_t c = rd16(p + 2);
      animStop(k);
      displayFillRect(tileX(k), tileY(k), layout.w, layout.h, c);
      appMask |= 1ULL << k;
      keyPainted(k);
      if (p[1] & 1) {   // saved as a full tile image so it comes back the same after power-off
        static uint8_t row[TILE * TILE * 2];
        for (int i = 0; i < layout.w * layout.h; i++) { row[i * 2] = c >> 8; row[i * 2 + 1] = c; }
        st = storageOk && storageSaveIcon(currentPage, k, false, layout.w, layout.h, row) ? ACK_OK : ACK_STORAGE;
      }
      break;
    }
    case MSG_BRIGHTNESS:
      if (len < 1) { st = ACK_BAD_LENGTH; break; }
      displayBrightness(p[0]);
      if (len > 1 && (p[1] & 1)) {
        settings.brightness = p[0];
        st = storageOk && storageSaveSettings(settings) ? ACK_OK : ACK_STORAGE;
      }
      break;
    case MSG_SET_ACTION: {     // older apps: the home page only
      if (len < 1 || len > 1 + ACTION_MAX) { st = ACK_BAD_LENGTH; break; }
      if (p[0] >= SLOTS) { st = ACK_BAD_ARG; break; }
      static uint8_t home[SLOTS][ACTION_MAX];
      if (!storageOk || !storageLoadActions(home)) memset(home, 0, sizeof home);
      memset(home[p[0]], 0, ACTION_MAX);
      memcpy(home[p[0]], p + 1, len - 1);
      st = storageOk && storageSaveActions(home) ? ACK_OK : ACK_STORAGE;
      if (currentPage == 0 && !pageActions) memcpy(actions, home, sizeof home);
      break;
    }
    case MSG_PAGE_ACTIONS: {   // page, then for each slot: its length u8 and the action
      if (len < 1 || p[0] >= PAGES) { st = ACK_BAD_ARG; break; }
      static uint8_t all[SLOTS][ACTION_MAX];
      memset(all, 0, sizeof all);
      uint32_t at = 1;
      for (int s = 0; s < SLOTS && at < len; s++) {
        uint8_t n = p[at++];
        if (n > ACTION_MAX || at + n > len) { st = ACK_BAD_LENGTH; break; }
        memcpy(all[s], p + at, n);
        at += n;
      }
      if (st != ACK_OK) break;
      healthStage(ST_SAVE, type);
      st = storageOk && storageSavePageActions(p[0], all) ? ACK_OK : ACK_STORAGE;
      if (st == ACK_OK && p[0] == currentPage) { memcpy(actions, all, sizeof all); pageActions = true; }
      break;
    }
    case MSG_SET_MODE:
      if (len != 1 || p[0] > 1) { st = ACK_BAD_ARG; break; }
      hostMode = p[0];
      Keyboard.releaseAll();
      break;
    case MSG_RUN_ACTION:
      if (len < 2 || len > 1 + ACTION_MAX) { st = ACK_BAD_LENGTH; break; }
      if (p[0] > 2) { st = ACK_BAD_ARG; break; }
      actionRun(p + 1, len - 1, (ActionPhase)p[0]);
      break;
    case MSG_CLEAR:
      if (len != 1) { st = ACK_BAD_LENGTH; break; }
      if (p[0] & 1) { animStopAll(); storageDeleteAllPages(); showPage(0); }
      if (p[0] & 2) { storageDeleteActions(); memset(actions, 0, sizeof actions); pageActions = false; }
      break;
    case MSG_SETTINGS:
      if (len < 1 || len > 3) { st = ACK_BAD_LENGTH; break; }
      settings.dialInvert = inputDialInvert = p[0] & 0x0F;
      if (len == 3) settings.highlight = p[2] & 1;
      if (len >= 2) settings.dialButtons = inputDialButtons = p[1] & 1;
      st = storageOk && storageSaveSettings(settings) ? ACK_OK : ACK_STORAGE;
      break;
    case MSG_SAVE_ICON: {      // page, key, w, h, pixels: store without changing what is shown
      if (len < 6) { st = ACK_BAD_LENGTH; break; }
      int pg = p[0], k = p[1] & 0x7F, w = rd16(p + 2), h = rd16(p + 4);   // key + 0x80: its second look
      bool alt = p[1] & 0x80;
      if (pg >= PAGES || k >= KEYS || !w || !h || w > layout.w || h > layout.h) { st = ACK_BAD_ARG; break; }
      if (len != 6 + (uint32_t)w * h * 2) { st = ACK_BAD_LENGTH; break; }
      healthStage(ST_SAVE, type);
      if (pg == currentPage) animStop(k);
      st = storageOk && storageSaveIcon(pg, k, alt, w, h, p + 6) ? ACK_OK : ACK_STORAGE;
      if (st == ACK_OK && pg == currentPage) redrawKey(k);
      break;
    }
    case MSG_SHOW_PAGE:
      if (len != 1 || p[0] >= PAGES) { st = ACK_BAD_ARG; break; }
      showPage(p[0]);
      break;
    case MSG_DELETE:           // page (0xFF all pages), key (0xFF whole page, + 0x80 only its second look)
      if (len != 2 || (p[0] >= PAGES && p[0] != 0xFF) || ((p[1] & 0x7F) >= KEYS && p[1] != 0xFF)) { st = ACK_BAD_ARG; break; }
      healthStage(ST_SAVE, type);
      if (p[0] == 0xFF) storageDeleteAllPages();
      else if (p[1] == 0xFF) storageDeletePage(p[0]);
      else if (p[1] & 0x80) {
        int k = p[1] & 0x7F;
        if (!storageHasLook(p[0], k, true)) break;
        if (p[0] == currentPage) animStop(k);
        storageDeleteLook(p[0], k, true);
        if (p[0] == currentPage) redrawKey(k);
        break;
      } else storageDeleteKey(p[0], p[1]);
      if (p[0] == 0xFF || p[0] == currentPage) showPage(currentPage);
      break;
    case MSG_ANIM_BEGIN:       // page, key (+ 0x80: its second look)
      if (len != 2 || p[0] >= PAGES || (p[1] & 0x7F) >= KEYS) { st = ACK_BAD_ARG; break; }
      healthStage(ST_SAVE, type);
      if (p[0] == currentPage) animStop(p[1] & 0x7F);
      st = storageOk && animBegin(p[0], p[1] & 0x7F, p[1] & 0x80) ? ACK_OK : ACK_STORAGE;
      break;
    case MSG_ANIM_FRAME: {     // page, key, then one frame record (see Anim.h)
      if (len < 12) { st = ACK_BAD_LENGTH; break; }
      int x = rd16(p + 4), y = rd16(p + 6), w = rd16(p + 8), h = rd16(p + 10);
      if (p[0] >= PAGES || (p[1] & 0x7F) >= KEYS || !w || !h || x + w > layout.w || y + h > layout.h) { st = ACK_BAD_ARG; break; }
      if (len != 12 + (uint32_t)w * h * 2) { st = ACK_BAD_LENGTH; break; }
      healthStage(ST_SAVE, type);
      st = storageOk && animAppend(p[0], p[1] & 0x7F, p[1] & 0x80, p + 2, len - 2) ? ACK_OK : ACK_STORAGE;
      break;
    }
    case MSG_ANIM_PLAY:        // restart animations on the shown page after uploading
      animStartPage(currentPage);
      break;
    case MSG_SET_STATES: {     // page, bit per key
      if (len != 3 && len != 5 && len != 9) { st = ACK_BAD_LENGTH; break; }
      if (p[0] >= PAGES) { st = ACK_BAD_ARG; break; }
      uint64_t was = stateMask[p[0]], now = 0;
      memcpy(&now, p + 1, len - 1);
      stateMask[p[0]] = now;
      if (p[0] == currentPage)
        for (int k = 0; k < KEYS; k++) if ((was ^ now) >> k & 1) redrawKey(k);
      break;
    }
    case MSG_FLASH:            // key, color, ms
      if (len != 5) { st = ACK_BAD_LENGTH; break; }
      if (p[0] >= KEYS) { st = ACK_BAD_ARG; break; }
      flashKey(p[0], rd16(p + 1), min(rd16(p + 3), (uint16_t)3000));
      break;
    case MSG_GET_CAPS: {       // what this deck is, as JSON, so newer boards need no new message
      char id[2 * PICO_UNIQUE_BOARD_ID_SIZE_BYTES + 1], js[640];
      pico_get_unique_board_id_string(id, sizeof id);
      int n = snprintf(js, sizeof js,
        "{\"model\":\"" BOARD_MODEL "\",\"id\":\"%s\",\"cols\":%d,\"rows\":%d,\"dials\":%d,\"dial_buttons\":\"" BOARD_DIAL_BUTTONS "\","
        "\"links\":[\"usb\",\"wifi\"],\"wifi\":\"%s\",\"address\":\"%s\",\"safe_update\":true,\"rolled_back\":%s,\"trial\":%s,\"battery\":false,\"states\":true,\"page_actions\":true,\"dial_modes\":%d,\"unlock\":true,\"midi\":true,\"screen\":[%d,%d],\"layout\":[%d,%d,%d,%d,%d,%d]}",
        id, COLS, ROWS, DIALS, netState(), netAddress(), updateRolledBack() ? "true" : "false", updateOnTrial() ? "true" : "false", MODES, SCREEN_W, SCREEN_H, layout.x0, layout.y0, layout.spanX, layout.spanY, layout.w, layout.h);
      protocolSend(MSG_CAPS, seq, (const uint8_t *)js, n);
      break;
    }
    case MSG_ANIM_STATS: {
      uint32_t s[5];
      animStats(s);
      s[4] = flashFastInfo();
      protocolSend(MSG_STATS, seq, (const uint8_t *)s, sizeof s);
      break;
    }
    case MSG_SET_META:
      if (len > META_MAX) { st = ACK_BAD_LENGTH; break; }
      healthStage(ST_SAVE, type);
      st = storageOk && storageSaveMeta(p, len) ? ACK_OK : ACK_STORAGE;
      break;
    case MSG_GET_META: {
      static uint8_t meta[META_MAX];
      uint32_t n = storageOk ? storageLoadMeta(meta, sizeof meta) : 0;
      protocolSend(MSG_META, seq, meta, n);
      break;
    }
    case MSG_SET_LAYOUT: {     // x0, y0, spanX, spanY, w, h: see Layout in Config.h
      if (len != 12) { st = ACK_BAD_LENGTH; break; }
      Layout l;
      l.x0 = rd16(p); l.y0 = rd16(p + 2); l.spanX = rd16(p + 4); l.spanY = rd16(p + 6); l.w = rd16(p + 8); l.h = rd16(p + 10);
      if (!layoutValid(l)) { st = ACK_BAD_ARG; break; }
      healthStage(ST_SAVE, type);
      st = storageOk && storageSaveLayout(l) ? ACK_OK : ACK_STORAGE;
      animStopAll();
      layout = l;
      displayClear();
      showPage(currentPage);
      break;
    }
    case MSG_FW_BEGIN:         // size, crc32 of the new firmware
      if (len != 8) { st = ACK_BAD_LENGTH; break; }
      healthStage(ST_UPDATE);
      animStopAll();           // their files would be open while much is written
      st = storageOk && updateStart(rd16(p) | (uint32_t)rd16(p + 2) << 16, rd16(p + 4) | (uint32_t)rd16(p + 6) << 16) ? ACK_OK : ACK_STORAGE;
      break;
    case MSG_FW_DATA:          // offset, bytes: in order
      if (len < 5) { st = ACK_BAD_LENGTH; break; }
      healthStage(ST_UPDATE);
      st = updateData(rd16(p) | (uint32_t)rd16(p + 2) << 16, p + 4, len - 4) ? ACK_OK : ACK_STORAGE;
      break;
    case MSG_FW_END:
      healthStage(ST_UPDATE);
      if (!updateFinish()) { st = ACK_BAD_ARG; showPage(currentPage); break; }
      protocolAck(type, seq, ACK_OK);
      healthReboot(false);
      return;
    case MSG_NET_SETUP:        // only over the cable: that is what proves the app belongs to the owner
      if (!protocolViaUsb()) { st = ACK_BAD_ARG; break; }
      healthStage(ST_NET);
      st = !storageOk ? ACK_STORAGE : netSetup(p, len) ? ACK_OK : ACK_BAD_ARG;
      break;
    case MSG_REBOOT:
      if (len != 1) { st = ACK_BAD_LENGTH; break; }
      protocolAck(type, seq, ACK_OK);
      healthReboot(p[0] == 1);
      return;
    default:
      st = ACK_UNKNOWN;
  }
  protocolAck(type, seq, st);
}

// ---------------- input events from core 1 ----------------
static void handleInput(const InputEvent &e) {
  bool portOpen = protocolLinkOpen();
  if (portOpen) {
    uint8_t p[2] = {e.index, (uint8_t)e.value};
    protocolSend(e.kind == 1 ? MSG_DIAL : e.kind == 2 ? MSG_DIAL_PRESS : MSG_KEY, 0, p, 2);
  }
  if (e.kind == 0) highlightKey(e.index, e.value);
  // the unlock key, with and without the app: the deck draws the dimmed keys
  if (e.kind == 0 && e.index < 64) {
    uint64_t bit = 1ULL << e.index, was = unlockMask;
    if (e.value && actions[e.index][0] == ACT_UNLOCK) unlockMask |= bit;
    else if (!e.value) unlockMask &= ~bit;
    if (!was != !unlockMask) unlockChanged();
    if (was != unlockMask) return;
  }
  if (hostMode && portOpen) return;   // the app decides
  if (e.kind != 1) {
    const uint8_t *a = actions[e.kind == 2 ? SLOT_DIAL_PRESS0 + e.index : e.index];
    int m = e.kind == 2 ? dialMode[e.index] : 0;
    if (m) a = actions[SLOT_MODE0 + (e.index * (MODES - 1) + m - 1) * 3 + 2];
    size_t n = actionLen(a);
    if (e.kind == 0 && a[0] == ACT_GUARD) {
      uint64_t bit = 1ULL << e.index;
      if (e.value && !unlockMask) { guardPassed &= ~bit; flashKey(e.index, 0xF800, 300); return; }
      if (e.value) guardPassed |= bit;
      else if (!(guardPassed & bit)) return;
      else guardPassed &= ~bit;
      a++;
      n = a[0] ? ACTION_MAX - 1 : 0;
    }
    if (a[0] == ACT_PAGE) { if (e.value) goPage(a); }
    else if (a[0] == ACT_TIMER) { if (e.value && e.kind == 0) pressTimer(e.index, a); }
    else if (a[0] == ACT_DIAL_NEXT) { if (e.value) nextMode(a); }
    else if (a[0] != ACT_UNLOCK) actionRun(a, n, e.value ? PHASE_PRESS : PHASE_RELEASE);
  } else {
    int clicks = e.value;
    int m = dialMode[e.index];
    const uint8_t *a = actions[m ? SLOT_MODE0 + (e.index * (MODES - 1) + m - 1) * 3 + (clicks > 0) : SLOT_DIAL0 + e.index * 2 + (clicks > 0)];
    if (a[0] == ACT_PAGE) goPage(a);
    else for (int i = 0; i < abs(clicks); i++) actionRun(a, actionLen(a), PHASE_TAP);
  }
}

// Keys and dials first: called between the pictures of a page and of animations, so a press never waits for a whole page.
// Not while a picture is half sent, and not inside itself.
void inputService() {
  static bool busy;
  if (busy) return;
  busy = true;
  InputEvent e;
  while (inputPop(e)) handleInput(e);
  busy = false;
}

// Out of the box, before the app has set anything: dial 1 is system volume.
static void defaultActions() {
  const uint8_t volDown[] = {ACT_MEDIA, 0xEA, 0}, volUp[] = {ACT_MEDIA, 0xE9, 0};
  if (!DIALS) return;
  memcpy(actions[SLOT_DIAL0], volDown, 3);
  memcpy(actions[SLOT_DIAL0 + 1], volUp, 3);
}

// The logo at power-on. Not after an update or a freeze, where the deck should be back quickly.
static void bootPicture() {
  uint32_t t = millis();
  for (int f = 0; f < BOOT_FRAMES; f++) {
    bootFrame(f, COLS, ROWS, layout.w, layout.h, [](int k, int x, int y, int w, int h, uint16_t c) { displayFillRect(tileX(k) + x, tileY(k) + y, w, h, c); });
    t += BOOT_FRAME_MS;
    while ((int32_t)(t - millis()) > 0) delay(1);
    watchdog_update();
  }
  displayClear();
}

// Start-up steps feed the watchdog as they pass; one that hangs never reaches the next and trips it.
static void bootStep(uint8_t st) { healthStage(st); watchdog_update(); }

void setup() {
  healthBegin();                          // first: decides safe mode from how the last run ended
  rp2040.enableDoubleResetBootloader();   // pressing the controller's button twice quickly always opens its updater
  Serial.begin(115200);
  uint8_t froze = safeMode ? bootReport.stage : ST_NONE;

  bootStep(ST_UPDATE);
  if (froze != ST_UPDATE && froze != ST_STORAGE) updateBoot();

  // Safe mode skips whatever froze last time, so USB stays reachable and the app can read why.
  bootStep(ST_KEYBOARD);
  if (froze != ST_KEYBOARD) actionsBegin();
  bootStep(ST_DISPLAY);
  if (froze != ST_DISPLAY) displayOk = displayBegin();
  bootStep(ST_STORAGE);
  if (froze != ST_STORAGE && froze != ST_LOAD && froze != ST_SAVE) storageOk = storageBegin();
  bootStep(ST_LOAD);
  loadActions(0);
  if (storageOk) { storageLoadSettings(settings); storageLoadLayout(layout); }
  inputDialInvert = settings.dialInvert;
  inputDialButtons = settings.dialButtons;
  bootStep(ST_FLASHFAST);
  if (froze != ST_FLASHFAST) flashFastBegin();
  bootStep(ST_DRAW);
  if (displayOk) {
    displayBrightness(settings.brightness);
    if (!watchdog_caused_reboot() && froze == ST_NONE) bootPicture();
    if (froze == ST_DRAW) for (int k = 0; k < KEYS; k++) displayDefaultTile(k);   // a bad icon froze it
    else showPage(0);
  }
  if (storageOk && froze != ST_NET) netBegin();
  bootStep(ST_LOOP);
}

void loop() {
  healthFeed();
  healthStage(ST_LOOP);
  bool portOpen = protocolLinkOpen();
  if (portWasOpen && !portOpen) {     // app went away: back to standalone, let go of any held keys
    hostMode = false;
    bool changed = stateMask[0] || appMask;
    memset(stateMask, 0, sizeof stateMask);   // without the app nobody knows the states
    // the page stays if it has actions of its own, otherwise home has them
    if (!pageActions && currentPage != 0) showPage(0);
    else if (changed) { int p = currentPage; currentPage = -1; showPage(p); currentPage = p; }
    historyLen = 0;
    if (!(safeMode && bootReport.stage == ST_KEYBOARD)) {
      Keyboard.releaseAll();
      Keyboard.consumerRelease();
    }
  }
  portWasOpen = portOpen;

  healthStage(ST_INPUT);
  inputService();
  if (pendingPage >= 0) showPage(pendingPage);
  netPoll(Serial);
  healthStage(ST_PROTOCOL);
  protocolPoll();
  healthStage(ST_INPUT);
  inputService();
  if (pendingPage >= 0) showPage(pendingPage);
  uint8_t m[3];
  for (int i = 0; i < 16 && midiRead(m); i++)
    if (portOpen) protocolSend(MSG_MIDI_IN, 0, m, 3);
  healthStage(ST_FLASHFAST);
  flashFastKeep();
  healthStage(ST_ANIM);
  animTick();
  healthStage(ST_UPDATE);
  updateTick(displayOk && storageOk && !safeMode);
  if (!(hostMode && portOpen)) tickRuns();
  for (int k = 0; k < KEYS; k++)
    if (flashEnd[k] && (int32_t)(millis() - flashEnd[k]) >= 0) {
      if (appMask >> k & 1) flashEnd[k] = 0;   // the app draws it again
      else redrawKey(k);
    }
}

void setup1() {
  // Core 1 starts before setup() runs, so it reads the freeze record itself.
  if (watchdog_enable_caused_reboot() && (watchdog_hw->scratch[0] & 0xFF) == ST_CORE1) {
    while (true) { healthCore1Beat(); delay(10); }   // input was what froze: keep core 1 idle but alive
  }
  inputSetup();
}
void loop1() {
  inputLoop();
  healthCore1Beat();
}

#include "Net.h"
#include "Health.h"
#include <LittleFS.h>
#include <WiFiNINA.h>
#include <utility/server_drv.h>
#include <utility/WiFiSocketBuffer.h>
#include <bearssl/bearssl.h>
#include <pico/rand.h>
#include <pico/unique_id.h>

static const uint16_t TCP_PORT = 47820, UDP_PORT = 47821;
static const uint32_t REC = 1024;                // most bytes in one encrypted record
static const uint32_t QUIET_MS = 20000;          // the app says something at least every 5 s

struct NetConfig {
  uint8_t version = 1, on = 0;
  char ssid[33] = "", pass[65] = "";
  uint8_t key[32] = {0};
};
static NetConfig cfg;

enum NetStage : uint8_t { NET_OFF, NET_START, NET_JOINING, NET_JOINED };
static NetStage stage = NET_OFF;
static uint32_t stageAt, checkAt, listenAt, heardAt, pumpAt;
static uint8_t serverSock = NO_SOCKET_AVAIL, sock = NO_SOCKET_AVAIL;
static WiFiUDP udp;
static char address[16] = "";

enum { HS_HELLO, HS_PROOF, HS_DONE };
static uint8_t hs;
static uint8_t nonceApp[16], nonceDeck[16], keyIn[32], keyOut[32];
static uint64_t countIn, countOut;
static uint8_t in[2 + REC + 16], plain[REC], out[2 + REC + 16];
static uint32_t inLen, plainAt, plainLen, outLen;

static void hmac(uint8_t dst[32], const char *label, const uint8_t *a, const uint8_t *b) {
  br_hmac_key_context k;
  br_hmac_context h;
  br_hmac_key_init(&k, &br_sha256_vtable, cfg.key, sizeof cfg.key);
  br_hmac_init(&h, &k, 0);
  br_hmac_update(&h, label, strlen(label));
  br_hmac_update(&h, a, 16);
  br_hmac_update(&h, b, 16);
  br_hmac_out(&h, dst);
}

static bool same(const uint8_t *a, const uint8_t *b, size_t n) {   // takes the same time for any difference
  uint8_t d = 0;
  while (n--) d |= *a++ ^ *b++;
  return !d;
}

static void seal(uint64_t &count, const uint8_t *key, uint8_t *data, uint32_t len, const uint8_t *head, uint8_t *tag, bool encrypt) {
  uint8_t iv[12] = {0};
  memcpy(iv, &count, 8);
  count++;
  br_poly1305_ctmul32_run(key, iv, data, len, head, 2, tag, br_chacha20_ct_run, encrypt);
}

// WiFiClient::stop() can wait five seconds for the other side, longer than the watchdog allows.
static void drop() {
  if (sock == NO_SOCKET_AVAIL) return;
  ServerDrv::stopClient(sock);
  WiFiSocketBuffer.close(sock);
  sock = NO_SOCKET_AVAIL;
  hs = HS_HELLO;
  inLen = plainAt = plainLen = outLen = 0;
}

static bool sendRaw(const uint8_t *p, uint32_t n) {
  if (ServerDrv::sendData(sock, p, n) == n && ServerDrv::checkDataSent(sock)) return true;
  drop();
  return false;
}

static void stopAll() {
  drop();
  if (serverSock != NO_SOCKET_AVAIL) { ServerDrv::stopServer(serverSock); serverSock = NO_SOCKET_AVAIL; udp.stop(); }
  address[0] = 0;
}

static void enter(NetStage s) { stage = s; stageAt = millis(); }

void netBegin() {
  File f = LittleFS.open("/net.bin", "r");
  NetConfig c;
  if (f && f.read((uint8_t *)&c, sizeof c) == sizeof c && c.version == 1) cfg = c;
  if (f) f.close();
  cfg.ssid[32] = cfg.pass[64] = 0;
  if (cfg.on) enter(NET_START);
}

// on, key (32), name length, name, password length, password. Just one 0 byte switches Wi-Fi off and forgets all.
bool netSetup(const uint8_t *p, uint32_t len) {
  NetConfig c;
  if (len != 1) {
    if (len < 35 || p[33] > 32 || len < 35u + p[33] || p[34 + p[33]] > 64 || len != 35u + p[33] + p[34 + p[33]] || !p[33]) return false;
    c.on = 1;
    memcpy(c.key, p + 1, 32);
    memcpy(c.ssid, p + 34, p[33]);
    memcpy(c.pass, p + 35 + p[33], p[34 + p[33]]);
  }
  if (stage > NET_START) { stopAll(); WiFi.disconnect(); }
  cfg = c;
  enter(cfg.on ? NET_START : NET_OFF);
  if (!cfg.on) { LittleFS.remove("/net.bin"); return true; }
  File f = LittleFS.open("/net.bin", "w");
  bool ok = f && f.write((const uint8_t *)&cfg, sizeof cfg) == sizeof cfg;
  if (f) f.close();
  return ok;
}

const char *netState() { return stage == NET_OFF ? "off" : stage == NET_JOINED ? "joined" : "joining"; }
const char *netAddress() { return address; }
bool netOpen() { return sock != NO_SOCKET_AVAIL && hs == HS_DONE; }

// Takes whatever arrived and handles at most one complete piece: a handshake message or a record.
static void pump() {
  if (sock == NO_SOCKET_AVAIL || plainAt < plainLen) return;
  uint32_t now = millis();
  if (now == pumpAt) return;
  pumpAt = now;
  uint32_t want = hs == HS_HELLO ? 20 : hs == HS_PROOF ? 16 : inLen < 2 ? 2 : 2 + (in[0] | in[1] << 8) + 16;
  while (true) {
    int have = WiFiSocketBuffer.available(sock);
    if (have <= 0) break;
    heardAt = now;
    int n = WiFiSocketBuffer.read(sock, in + inLen, min((uint32_t)have, want - inLen));
    if (n <= 0) break;
    inLen += n;
    if (inLen < want) continue;
    if (hs != HS_DONE) break;
    if (want == 2) {
      uint32_t body = in[0] | in[1] << 8;
      if (!body || body > REC) return drop();
      want = 2 + body + 16;
      continue;
    }
    break;
  }
  if (inLen < want || (hs == HS_DONE && want == 2)) return;
  inLen = 0;

  if (hs == HS_HELLO) {
    if (memcmp(in, "MDW1", 4)) return drop();
    memcpy(nonceApp, in + 4, 16);
    for (int i = 0; i < 4; i++) { uint32_t r = get_rand_32(); memcpy(nonceDeck + i * 4, &r, 4); }
    uint8_t reply[32], mac[32];
    hmac(mac, "deck", nonceApp, nonceDeck);
    memcpy(reply, nonceDeck, 16);
    memcpy(reply + 16, mac, 16);
    if (sendRaw(reply, sizeof reply)) hs = HS_PROOF;
  } else if (hs == HS_PROOF) {
    uint8_t mac[32];
    hmac(mac, "app", nonceApp, nonceDeck);
    if (!same(mac, in, 16)) return drop();
    hmac(keyIn, "app to deck", nonceApp, nonceDeck);
    hmac(keyOut, "deck to app", nonceApp, nonceDeck);
    countIn = countOut = 0;
    hs = HS_DONE;
  } else {
    uint32_t body = want - 18;
    uint8_t tag[16];
    seal(countIn, keyIn, in + 2, body, in, tag, false);
    if (!same(tag, in + 2 + body, 16)) return drop();
    memcpy(plain, in + 2, body);
    plainAt = 0;
    plainLen = body;
  }
}

uint32_t netRead(uint8_t *dst, uint32_t want) {
  if (!netOpen()) return 0;
  if (plainAt == plainLen) pump();
  uint32_t n = min(want, plainLen - plainAt);
  memcpy(dst, plain + plainAt, n);
  plainAt += n;
  return n;
}

void netFlush() {
  if (!netOpen() || !outLen) { outLen = 0; return; }
  out[0] = outLen; out[1] = outLen >> 8;
  seal(countOut, keyOut, out + 2, outLen, out, out + 2 + outLen, true);
  uint32_t n = outLen + 18;
  outLen = 0;
  sendRaw(out, n);
}

void netWrite(const uint8_t *p, uint32_t len) {
  while (len && netOpen()) {
    uint32_t n = min(len, REC - outLen);
    memcpy(out + 2 + outLen, p, n);
    outLen += n; p += n; len -= n;
    if (outLen == REC) netFlush();
  }
}

static void answerSearch() {       // the app asks the whole network; only the name of this deck is told
  if (udp.parsePacket() <= 0) return;
  char q[8] = "";
  int n = udp.read((uint8_t *)q, 7);
  if (n != 7 || memcmp(q, "MDFIND1", 7)) return;
  char id[2 * PICO_UNIQUE_BOARD_ID_SIZE_BYTES + 1];
  pico_get_unique_board_id_string(id, sizeof id);
  udp.beginPacket(udp.remoteIP(), udp.remotePort());
  udp.write((const uint8_t *)"MDDECK1", 7);
  udp.write((const uint8_t *)id, strlen(id));
  udp.endPacket();
}

void netPoll(bool usbOpen) {
  uint32_t now = millis();
  switch (stage) {
    case NET_OFF: return;
    case NET_START:
      healthStage(ST_NET);
      WiFi.setTimeout(0);                        // begin() would wait for the result otherwise
      WiFi.begin(cfg.ssid, cfg.pass);
      enter(NET_JOINING);
      return;
    case NET_JOINING:
      if (now - checkAt < 500) return;
      checkAt = now;
      healthStage(ST_NET);
      if (WiFi.status() == WL_CONNECTED) {
        IPAddress ip = WiFi.localIP();
        snprintf(address, sizeof address, "%d.%d.%d.%d", ip[0], ip[1], ip[2], ip[3]);
        serverSock = ServerDrv::getSocket();
        if (serverSock != NO_SOCKET_AVAIL) ServerDrv::startServer(TCP_PORT, serverSock);
        udp.begin(UDP_PORT);
        enter(NET_JOINED);
      } else if (now - stageAt > 20000) enter(NET_START);
      return;
    case NET_JOINED: break;
  }
  healthStage(ST_NET);
  if (now - checkAt > 5000) {
    checkAt = now;
    if (WiFi.status() != WL_CONNECTED) { stopAll(); enter(NET_START); return; }
  }
  if (usbOpen) { drop(); return; }
  if (sock != NO_SOCKET_AVAIL) {
    if (hs != HS_DONE) pump();
    if (now - heardAt > (hs == HS_DONE ? QUIET_MS : 5000)) drop();
    return;
  }
  if (now - listenAt < 200) return;
  listenAt = now;
  answerSearch();
  uint8_t s = ServerDrv::availServer(serverSock);   // a client that has said something
  if (s == NO_SOCKET_AVAIL || s == serverSock) return;
  sock = s;
  hs = HS_HELLO;
  inLen = plainAt = plainLen = outLen = 0;
  heardAt = now;
}

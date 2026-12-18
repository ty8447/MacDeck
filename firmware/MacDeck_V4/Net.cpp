#include "Net.h"
#include "Session.h"
#include <LittleFS.h>
#include <WiFi.h>
#include <WiFiUdp.h>
#include <esp_mac.h>

static const uint16_t TCP_PORT = 47820, UDP_PORT = 47821;
static const uint32_t QUIET_MS = 20000;          // the app says something at least every 5 s

struct NetConfig {
  uint8_t version = 1, on = 0;
  char ssid[33] = "", pass[65] = "";
  uint8_t key[32] = {0};
};
static NetConfig cfg;

enum NetStage : uint8_t { NET_OFF, NET_START, NET_JOINING, NET_JOINED };
static NetStage stage = NET_OFF;
static uint32_t stageAt, checkAt;
static WiFiServer server(TCP_PORT);
static WiFiClient client;
static WiFiUDP udp;
static char address[16] = "";

static uint32_t tcpRecv(uint8_t *d, uint32_t most) { int n = client.available(); if (n <= 0) return 0; int got = client.read(d, min((uint32_t)n, most)); return got > 0 ? got : 0; }
static bool tcpSend(const uint8_t *p, uint32_t n) { return client.write(p, n) == n; }
static void tcpHangUp() { if (client) client.stop(); }
static Session session{tcpRecv, tcpSend, tcpHangUp, cfg.key};

const char *deckId() {
  static char id[13];
  if (!id[0]) {
    uint8_t m[6];
    esp_efuse_mac_get_default(m);
    snprintf(id, sizeof id, "%02X%02X%02X%02X%02X%02X", m[0], m[1], m[2], m[3], m[4], m[5]);
  }
  return id;
}

static void drop() { session.drop(); }

static void stopAll() {
  drop();
  server.end();
  udp.stop();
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
  if (!cfg.on) { WiFi.mode(WIFI_OFF); LittleFS.remove("/net.bin"); return true; }
  File f = LittleFS.open("/net.bin", "w");
  bool ok = f && f.write((const uint8_t *)&cfg, sizeof cfg) == sizeof cfg;
  if (f) f.close();
  return ok;
}

const char *netState() { return stage == NET_OFF ? "off" : stage == NET_JOINED ? "joined" : "joining"; }
const char *netAddress() { return address; }
bool netJoined() { return stage == NET_JOINED; }
bool netOpen() { return client && client.connected() && session.open(); }
uint32_t netRead(uint8_t *dst, uint32_t want) { return netOpen() ? session.read(dst, want) : 0; }
void netWrite(const uint8_t *p, uint32_t len) { if (netOpen()) session.write(p, len); }
void netFlush() { if (netOpen()) session.flush(); }

static void answerSearch() {       // the app asks the whole network; only the name of this deck is told
  if (udp.parsePacket() <= 0) return;
  char q[8] = "";
  int n = udp.read((uint8_t *)q, 7);
  if (n != 7 || memcmp(q, "MDFIND1", 7)) return;
  udp.beginPacket(udp.remoteIP(), udp.remotePort());
  udp.write((const uint8_t *)"MDDECK1", 7);
  udp.write((const uint8_t *)deckId(), strlen(deckId()));
  udp.endPacket();
}

void netPoll(bool usbOpen) {
  uint32_t now = millis();
  switch (stage) {
    case NET_OFF: return;
    case NET_START:
      WiFi.mode(WIFI_STA);
      WiFi.setSleep(true);           // Bluetooth shares the radio
      WiFi.begin(cfg.ssid, cfg.pass);
      enter(NET_JOINING);
      return;
    case NET_JOINING:
      if (now - checkAt < 500) return;
      checkAt = now;
      if (WiFi.status() == WL_CONNECTED) {
        IPAddress ip = WiFi.localIP();
        snprintf(address, sizeof address, "%d.%d.%d.%d", ip[0], ip[1], ip[2], ip[3]);
        server.begin();
        server.setNoDelay(true);
        udp.begin(UDP_PORT);
        enter(NET_JOINED);
      } else if (now - stageAt > 20000) { WiFi.disconnect(); enter(NET_START); }
      return;
    case NET_JOINED: break;
  }
  if (now - checkAt > 5000) {
    checkAt = now;
    if (WiFi.status() != WL_CONNECTED) { stopAll(); enter(NET_START); return; }
  }
  if (usbOpen) { drop(); return; }
  if (client) {
    if (!client.connected()) { drop(); return; }
    if (!session.open()) session.pump();
    if (now - session.heardAt > (session.open() ? QUIET_MS : 5000)) drop();
    return;
  }
  answerSearch();
  WiFiClient c = server.accept();
  if (!c) return;
  client = c;
  client.setNoDelay(true);
  session.reset();
}

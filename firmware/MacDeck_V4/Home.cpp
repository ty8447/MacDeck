#include "Home.h"
#include "Config.h"
#include "Net.h"
#include "Extras.h"
#include <LittleFS.h>
#include <mqtt_client.h>

struct HomeConfig {
  uint8_t version = 1, on = 0;
  uint16_t port = 1883;
  char host[64] = "", user[33] = "", pass[65] = "";
};
static HomeConfig cfg;
static esp_mqtt_client_handle_t mqtt;
static volatile bool up, announce;
static char base[32];                 // macdeck/<serial>
static int battery = -1;

static void say(const char *topic, const char *data, bool keep) {
  if (mqtt && up) esp_mqtt_client_enqueue(mqtt, topic, data, 0, 0, keep, true);
}

static void onEvent(void *, esp_event_base_t, int32_t id, void *) {
  if (id == MQTT_EVENT_CONNECTED) { up = true; announce = true; }
  else if (id == MQTT_EVENT_DISCONNECTED) up = false;
}

static void stop() {
  if (mqtt) { esp_mqtt_client_stop(mqtt); esp_mqtt_client_destroy(mqtt); mqtt = nullptr; }
  up = false;
}

static void start() {
  static char uri[96], client[32], lwt[48];
  snprintf(base, sizeof base, "macdeck/%s", deckId());
  snprintf(uri, sizeof uri, "mqtt://%s:%u", cfg.host, cfg.port);
  snprintf(client, sizeof client, "macdeck-%s", deckId());
  snprintf(lwt, sizeof lwt, "%s/status", base);
  esp_mqtt_client_config_t c = {};
  c.broker.address.uri = uri;
  c.credentials.client_id = client;
  if (cfg.user[0]) c.credentials.username = cfg.user;
  if (cfg.pass[0]) c.credentials.authentication.password = cfg.pass;
  c.session.last_will.topic = lwt;
  c.session.last_will.msg = "offline";
  c.session.last_will.retain = 1;
  c.session.keepalive = 30;
  c.network.reconnect_timeout_ms = 10000;
  c.task.priority = 3;                // below the keys
  mqtt = esp_mqtt_client_init(&c);
  if (!mqtt) return;
  esp_mqtt_client_register_event(mqtt, MQTT_EVENT_ANY, onEvent, nullptr);
  esp_mqtt_client_start(mqtt);
}

// What Home Assistant learns about the deck: one event entity for each key and dial, and the battery
static void sayHello() {
  char topic[96], body[640], device[200], tail[8];
  const char *id = deckId();
  snprintf(tail, sizeof tail, "%s", id + 8);
  snprintf(device, sizeof device, "\"availability_topic\":\"%s/status\",\"device\":{\"identifiers\":[\"macdeck_%s\"],\"name\":\"Mac Deck %s\",\"manufacturer\":\"Mac Deck\",\"model\":\"%s\",\"sw_version\":\"%s\"}", base, id, tail, BOARD_MODEL, FW_VERSION);
  snprintf(topic, sizeof topic, "%s/status", base);
  say(topic, "online", true);
  for (int i = 0; i < KEYS + DIALS; i++) {
    bool dial = i >= KEYS;
    int n = (dial ? i - KEYS : i) + 1;
    const char *what = dial ? "dial" : "key";
    snprintf(topic, sizeof topic, "homeassistant/event/macdeck_%s/%s%d/config", id, what, n);
    snprintf(body, sizeof body, "{\"name\":\"%s %d\",\"unique_id\":\"macdeck_%s_%s%d\",\"state_topic\":\"%s/%s%d\",\"event_types\":%s,\"icon\":\"%s\",%s}",
             dial ? "Dial" : "Key", n, id, what, n, base, what, n, dial ? "[\"left\",\"right\",\"press\",\"release\"]" : "[\"press\",\"release\"]",
             dial ? "mdi:knob" : "mdi:gesture-tap-button", device);
    say(topic, body, true);
  }
  snprintf(topic, sizeof topic, "homeassistant/sensor/macdeck_%s/battery/config", id);
  snprintf(body, sizeof body, "{\"name\":\"Battery\",\"unique_id\":\"macdeck_%s_battery\",\"state_topic\":\"%s/battery\",\"device_class\":\"battery\",\"unit_of_measurement\":\"%%\",\"entity_category\":\"diagnostic\",%s}", id, base, device);
  say(topic, body, true);
  // the sensors that this deck has
  struct S { bool on; const char *key, *name, *cls, *unit; } list[] = {
    {extrasHasClimate(), "temperature", "Temperature", "temperature", "\u00b0C"}, {extrasHasClimate(), "humidity", "Humidity", "humidity", "%"},
    {extrasHasSensor(), "illuminance", "Light", "illuminance", "lx"}};
  for (auto &s : list) {
    if (!s.on) continue;
    snprintf(topic, sizeof topic, "homeassistant/sensor/macdeck_%s/%s/config", id, s.key);
    snprintf(body, sizeof body, "{\"name\":\"%s\",\"unique_id\":\"macdeck_%s_%s\",\"state_topic\":\"%s/%s\",\"device_class\":\"%s\",\"unit_of_measurement\":\"%s\",\"state_class\":\"measurement\",%s}", s.name, id, s.key, base, s.key, s.cls, s.unit, device);
    say(topic, body, true);
  }
  if (extrasHasSensor()) {
    snprintf(topic, sizeof topic, "homeassistant/binary_sensor/macdeck_%s/hand/config", id);
    snprintf(body, sizeof body, "{\"name\":\"Hand near\",\"unique_id\":\"macdeck_%s_hand\",\"state_topic\":\"%s/hand\",\"device_class\":\"occupancy\",%s}", id, base, device);
    say(topic, body, true);
  }
  homeBattery(battery);
  homeRoom();
}

void homeBegin() {
  File f = LittleFS.open("/home.bin", "r");
  HomeConfig c;
  if (f && f.read((uint8_t *)&c, sizeof c) == sizeof c && c.version == 1) cfg = c;
  if (f) f.close();
  cfg.host[63] = cfg.user[32] = cfg.pass[64] = 0;
}

// on u8, port u16, then host, user and password, each with a 0 after it
bool homeSetup(const uint8_t *p, uint32_t len) {
  if (len < 1) return false;
  HomeConfig c;
  c.on = p[0] != 0;
  if (c.on) {
    if (len < 6) return false;
    c.port = p[1] | p[2] << 8;
    const char *s = (const char *)p + 3, *end = (const char *)p + len;
    char *dst[3] = {c.host, c.user, c.pass};
    size_t room[3] = {sizeof c.host, sizeof c.user, sizeof c.pass};
    for (int i = 0; i < 3; i++) {
      const char *z = (const char *)memchr(s, 0, end - s);
      if (!z || (size_t)(z - s) >= room[i]) return false;
      memcpy(dst[i], s, z - s + 1);
      s = z + 1;
    }
    if (!c.host[0] || !c.port) return false;
  }
  stop();
  cfg = c;
  if (!cfg.on) return LittleFS.remove("/home.bin") || true;
  File f = LittleFS.open("/home.bin", "w");
  bool ok = f && f.write((const uint8_t *)&cfg, sizeof cfg) == sizeof cfg;
  if (f) f.close();
  return ok;
}

void homePoll(bool online) {
  if (!cfg.on || !online) { if (mqtt) stop(); return; }
  if (!mqtt) start();
  if (announce && up) { announce = false; sayHello(); }
}

void homeInput(uint8_t kind, uint8_t index, int value) {
  if (!up) return;
  char topic[48];
  const char *ev;
  if (kind == 1) ev = value > 0 ? "right" : "left";
  else ev = value ? "press" : "release";
  snprintf(topic, sizeof topic, "%s/%s%d", base, kind == 0 ? "key" : "dial", index + 1);
  char body[40];
  snprintf(body, sizeof body, "{\"event_type\":\"%s\"}", ev);
  int n = kind == 1 ? min(abs(value), 8) : 1;
  for (int i = 0; i < n; i++) say(topic, body, false);
}

void homeBattery(int percent) {
  battery = percent;
  if (percent < 0 || !up) return;
  char topic[48], v[8];
  snprintf(topic, sizeof topic, "%s/battery", base);
  snprintf(v, sizeof v, "%d", percent);
  say(topic, v, true);
}

void homeRoom() {
  static uint32_t at;
  static int8_t handWas = -1;
  if (!up) { at = 0; handWas = -1; return; }
  char topic[48], v[16];
  bool h = extrasHand();
  if (extrasHasSensor() && h != handWas) { handWas = h; snprintf(topic, sizeof topic, "%s/hand", base); say(topic, h ? "ON" : "OFF", true); }
  if (at && millis() - at < 60000) return;
  at = millis() | 1;
  float c, r;
  if (extrasClimate(c, r)) {
    snprintf(topic, sizeof topic, "%s/temperature", base); snprintf(v, sizeof v, "%.1f", c); say(topic, v, true);
    snprintf(topic, sizeof topic, "%s/humidity", base); snprintf(v, sizeof v, "%.0f", r); say(topic, v, true);
  }
  if (extrasLux() >= 0) { snprintf(topic, sizeof topic, "%s/illuminance", base); snprintf(v, sizeof v, "%d", extrasLux()); say(topic, v, true); }
}

const char *homeState() { return !cfg.on ? "off" : up ? "connected" : "connecting"; }

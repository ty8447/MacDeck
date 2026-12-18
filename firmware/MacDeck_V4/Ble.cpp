#include "Ble.h"
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEHIDDevice.h>
#include <BLESecurity.h>
#include <freertos/stream_buffer.h>
#include <esp_mac.h>
#include <LittleFS.h>
#include "Session.h"

// The app's service. The app writes frames to RX and gets the deck's frames as notifications on TX.
static const char *const SERVICE_UUID = "6d640001-6d61-6364-6563-6b0000000001";
static const char *const RX_UUID = "6d640002-6d61-6364-6563-6b0000000001";
static const char *const TX_UUID = "6d640003-6d61-6364-6563-6b0000000001";

static const uint8_t REPORT_MAP[] = {
  0x05, 0x01, 0x09, 0x06, 0xA1, 0x01, 0x85, 0x01,             // keyboard, report 1
  0x05, 0x07, 0x19, 0xE0, 0x29, 0xE7, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x08, 0x81, 0x02,   // modifiers
  0x95, 0x01, 0x75, 0x08, 0x81, 0x01,                          // reserved
  0x95, 0x06, 0x75, 0x08, 0x15, 0x00, 0x25, 0xFF, 0x05, 0x07, 0x19, 0x00, 0x29, 0xFF, 0x81, 0x00,   // six keys
  0xC0,
  0x05, 0x0C, 0x09, 0x01, 0xA1, 0x01, 0x85, 0x02,             // consumer control, report 2
  0x15, 0x00, 0x26, 0xFF, 0x03, 0x19, 0x00, 0x2A, 0xFF, 0x03, 0x75, 0x10, 0x95, 0x01, 0x81, 0x00,
  0xC0,
};

static BLEServer *server;
static BLEHIDDevice *hid;
static BLECharacteristic *keysIn, *mediaIn, *tx;
static StreamBufferHandle_t inbox;
static volatile bool connected = false, appSubscribed = false;
static uint8_t btKey[32];
static bool hasKey;

static uint32_t rawRecv(uint8_t *d, uint32_t max) { return inbox ? xStreamBufferReceive(inbox, d, max, 0) : 0; }
static bool rawSend(const uint8_t *p, uint32_t n) {
  if (!connected || !appSubscribed) return false;
  uint32_t mtu = server && server->getConnectedCount() ? server->getPeerMTU(server->getConnId()) : 23;
  uint32_t part = mtu > 23 ? min(mtu - 3, (uint32_t)244) : 20;
  for (uint32_t at = 0; at < n; at += part) {
    tx->setValue((uint8_t *)p + at, min(part, n - at));
    tx->notify();
  }
  return true;
}
static void rawHangUp() { appSubscribed = false; if (inbox) xStreamBufferReset(inbox); }
static Session session{rawRecv, rawSend, rawHangUp, btKey};

class ServerEvents : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { connected = true; }
  void onDisconnect(BLEServer *) override {
    connected = false; appSubscribed = false;
    session.reset();
    if (inbox) xStreamBufferReset(inbox);
    BLEDevice::startAdvertising();
  }
};
class RxEvents : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    String v = c->getValue();
    if (v.length()) xStreamBufferSend(inbox, v.c_str(), v.length(), pdMS_TO_TICKS(20));
  }
};
class TxEvents : public BLECharacteristicCallbacks {
  void onSubscribe(BLECharacteristic *, ble_gap_conn_desc *, uint16_t sub) override {
    appSubscribed = sub != 0 && hasKey;   // without a key from the app over USB, nobody gets in
    session.reset();
  }
};

void bleBegin(bool keyboard) {
  inbox = xStreamBufferCreate(8192, 1);
  File f = LittleFS.open("/bt.bin", "r");
  hasKey = f && f.read(btKey, 32) == 32;
  if (f) f.close();
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_BT);
  char name[24];
  snprintf(name, sizeof name, "Mac Deck %02X%02X", mac[4], mac[5]);
  BLEDevice::init(name);
  BLEDevice::setMTU(247);
  BLESecurity::setCapability(ESP_IO_CAP_NONE);
  BLESecurity::setAuthenticationMode(true, false, true);   // bonding, Secure Connections
  server = BLEDevice::createServer();
  server->setCallbacks(new ServerEvents());

  hid = new BLEHIDDevice(server);
  keysIn = hid->inputReport(1);
  mediaIn = hid->inputReport(2);
  hid->manufacturer("Mac Deck");
  hid->pnp(0x02, 0x303A, 0x4D44, 0x0100);
  hid->hidInfo(0x00, 0x01);
  hid->reportMap((uint8_t *)REPORT_MAP, sizeof REPORT_MAP);
  hid->startServices();
  hid->setBatteryLevel(100);

  BLEService *s = server->createService(SERVICE_UUID);
  BLECharacteristic *rx = s->createCharacteristic(RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR | BLECharacteristic::PROPERTY_WRITE_ENC);
  rx->setCallbacks(new RxEvents());
  tx = s->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY | BLECharacteristic::PROPERTY_READ_ENC);
  tx->setCallbacks(new TxEvents());
  s->start();

  BLEAdvertising *a = BLEDevice::getAdvertising();
  if (keyboard) { a->setAppearance(0x03C1); a->addServiceUUID(hid->hidService()->getUUID()); }
  a->addServiceUUID(SERVICE_UUID);
  a->setScanResponse(true);
  BLEDevice::startAdvertising();
}

bool bleKeyboardReady() { return connected; }

void bleSendKeys(uint8_t mods, const uint8_t keys[6]) {
  if (!connected) return;
  uint8_t r[8] = {mods, 0};
  memcpy(r + 2, keys, 6);
  keysIn->setValue(r, sizeof r);
  keysIn->notify();
}

void bleSendConsumer(uint16_t usage) {
  if (!connected) return;
  uint8_t r[2] = {(uint8_t)usage, (uint8_t)(usage >> 8)};
  mediaIn->setValue(r, sizeof r);
  mediaIn->notify();
}

void bleBattery(int percent) { if (hid && percent >= 0) hid->setBatteryLevel(percent); }

bool bleOpen() { return connected && appSubscribed && session.open(); }
uint32_t bleRead(uint8_t *dst, uint32_t want) { return bleOpen() ? session.read(dst, want) : 0; }
void bleWrite(const uint8_t *p, uint32_t len) { if (bleOpen()) session.write(p, len); }
void bleFlush() { if (bleOpen()) session.flush(); }
void bleDrop() { session.drop(); }

void blePoll() {
  if (!connected || !appSubscribed) return;
  if (!session.open()) session.pump();
  if (millis() - session.heardAt > (session.open() ? 20000 : 5000)) session.drop();
}

bool bleSetup(const uint8_t *key, uint32_t len) {
  if (len != 32) return false;
  memcpy(btKey, key, 32);
  hasKey = true;
  session.drop();
  File f = LittleFS.open("/bt.bin", "w");
  bool ok = f && f.write(btKey, 32) == 32;
  if (f) f.close();
  return ok;
}

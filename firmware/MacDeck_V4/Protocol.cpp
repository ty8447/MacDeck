#include "Protocol.h"
#include "Net.h"
#include "Ble.h"
#include <USB.h>

USBCDC usbSerial;
static const uint32_t MAX_PAYLOAD = 16 + META_MAX > 16 + TILE * TILE * 2 ? 16 + META_MAX : 16 + TILE * TILE * 2;
static uint8_t *payload;

static uint16_t crcTable[256];
static uint16_t crcUpdate(uint16_t crc, const uint8_t *d, size_t n) {
  while (n--) crc = (crc << 8) ^ crcTable[(crc >> 8) ^ *d++];
  return crc;
}

void protocolBegin() {
  for (int i = 0; i < 256; i++) {
    uint16_t c = i << 8;
    for (int b = 0; b < 8; b++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1;
    crcTable[i] = c;
  }
  payload = (uint8_t *)ps_malloc(MAX_PAYLOAD);   // the fast memory is for the radio
  usbSerial.setRxBufferSize(16384);
  usbSerial.begin();
}

// Which link carries messages now. The cable wins, then Wi-Fi, then Bluetooth.
enum Link : uint8_t { NONE, USB_LINK, WIFI_LINK, BT_LINK };
static Link link() { return usbSerial ? USB_LINK : netOpen() ? WIFI_LINK : bleOpen() ? BT_LINK : NONE; }

bool protocolViaUsb() { return link() == USB_LINK; }
bool protocolViaBluetooth() { return link() == BT_LINK; }
bool protocolLinkOpen() { return link() != NONE; }

static void out(Link l, const uint8_t *p, uint32_t n) {
  if (l == USB_LINK) usbSerial.write(p, n);
  else if (l == WIFI_LINK) netWrite(p, n);
  else if (l == BT_LINK) bleWrite(p, n);
}

void protocolSend(uint8_t type, uint8_t seq, const uint8_t *p, uint32_t len) {
  Link l = link();
  if (l == NONE) return;
  uint8_t h[8] = {'M', 'D', type, seq, (uint8_t)len, (uint8_t)(len >> 8), (uint8_t)(len >> 16), (uint8_t)(len >> 24)};
  uint16_t crc = crcUpdate(crcUpdate(0xFFFF, h + 2, 6), p, len);
  uint8_t c[2] = {(uint8_t)crc, (uint8_t)(crc >> 8)};
  out(l, h, 8);
  if (len) out(l, p, len);
  out(l, c, 2);
  if (l == WIFI_LINK) netFlush();
  if (l == BT_LINK) bleFlush();
}

void protocolAck(uint8_t forType, uint8_t seq, uint8_t status) {
  uint8_t p[2] = {forType, status};
  protocolSend(MSG_ACK, seq, p, 2);
}

enum { WAIT_M, WAIT_D, HEADER, BODY, CRC_LO, CRC_HI };
static uint8_t state = WAIT_M, hdr[6], crcLo;
static uint32_t got, len, lastByte;

static uint32_t linkRead(uint8_t *dst, uint32_t want) {
  switch (link()) {
    case USB_LINK: { int n = usbSerial.available(); return n > 0 ? usbSerial.read(dst, min((uint32_t)n, want)) : 0; }
    case WIFI_LINK: return netRead(dst, want);
    case BT_LINK: return bleRead(dst, want);
    default: return 0;
  }
}

void protocolPoll() {
  if (!payload) return;
  if (state != WAIT_M && millis() - lastByte > 1000) state = WAIT_M;
  static Link was = NONE;
  Link now = link();
  if (now != was) { was = now; state = WAIT_M; }   // the rest of a frame will not come
  while (true) {
    if (state == BODY) {
      uint32_t n = linkRead(payload + got, len - got);
      if (!n) return;
      lastByte = millis();
      got += n;
      if (got == len) state = CRC_LO;
      continue;
    }
    uint8_t b;
    if (!linkRead(&b, 1)) return;
    lastByte = millis();
    switch (state) {
      case WAIT_M: if (b == 'M') state = WAIT_D; break;
      case WAIT_D: state = b == 'D' ? HEADER : b == 'M' ? WAIT_D : WAIT_M; got = 0; break;
      case HEADER:
        hdr[got++] = b;
        if (got == 6) {
          len = hdr[2] | hdr[3] << 8 | (uint32_t)hdr[4] << 16 | (uint32_t)hdr[5] << 24;
          got = 0;
          if (len > MAX_PAYLOAD) { protocolAck(hdr[0], hdr[1], ACK_BAD_LENGTH); state = WAIT_M; }
          else state = len ? BODY : CRC_LO;
        }
        break;
      case CRC_LO: crcLo = b; state = CRC_HI; break;
      case CRC_HI: {
        state = WAIT_M;
        uint16_t want = crcLo | b << 8;
        uint16_t crc = crcUpdate(crcUpdate(0xFFFF, hdr, 6), payload, len);
        if (crc != want) protocolAck(hdr[0], hdr[1], ACK_BAD_CRC);
        else handleMessage(hdr[0], hdr[1], payload, len);
        return;
      }
    }
  }
}

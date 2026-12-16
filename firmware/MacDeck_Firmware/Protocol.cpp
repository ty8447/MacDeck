#include "Protocol.h"
#include "Net.h"
#include <USB.h>
#include <CoreMutex.h>
#include <tusb.h>

// The core's Serial.readBytes() takes a lock and services USB once per byte, which capped images at
// ~130 KB/s. Read whole USB packets straight from TinyUSB instead, under the same lock the core uses.
static uint32_t usbRead(uint8_t *dst, uint32_t want) {
  CoreMutex m(&USB.mutex);
  if (!m) return 0;
  tud_task();
  uint32_t n = tud_cdc_available();
  if (n > want) n = want;
  return n ? tud_cdc_read(dst, n) : 0;
}

static const uint32_t MAX_PAYLOAD = 16 + TILE * TILE * 2;
static uint8_t payload[MAX_PAYLOAD];

// CRC-16/CCITT-FALSE, table-driven (the bit-by-bit loop cost ~30 ms per full icon).
static uint16_t crcTable[256];
static struct CrcInit {
  CrcInit() {
    for (int i = 0; i < 256; i++) {
      uint16_t c = i << 8;
      for (int b = 0; b < 8; b++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1;
      crcTable[i] = c;
    }
  }
} crcInit;

static uint16_t __not_in_flash_func(crcUpdate)(uint16_t crc, const uint8_t *d, size_t n) {
  while (n--) crc = (crc << 8) ^ crcTable[(crc >> 8) ^ *d++];
  return crc;
}

bool protocolViaUsb() { return Serial; }
bool protocolLinkOpen() { return Serial || netOpen(); }

void protocolSend(uint8_t type, uint8_t seq, const uint8_t *p, uint32_t len) {
  uint8_t h[8] = {'M', 'D', type, seq, (uint8_t)len, (uint8_t)(len >> 8), (uint8_t)(len >> 16), (uint8_t)(len >> 24)};
  uint16_t crc = crcUpdate(crcUpdate(0xFFFF, h + 2, 6), p, len);
  uint8_t c[2] = {(uint8_t)crc, (uint8_t)(crc >> 8)};
  if (protocolViaUsb()) {
    Serial.write(h, 8);
    if (len) Serial.write(p, len);
    Serial.write(c, 2);
  } else {
    netWrite(h, 8);
    if (len) netWrite(p, len);
    netWrite(c, 2);
    netFlush();
  }
}

void protocolAck(uint8_t forType, uint8_t seq, uint8_t status) {
  uint8_t p[2] = {forType, status};
  protocolSend(MSG_ACK, seq, p, 2);
}

// Receive state machine. A half-received frame is dropped after 1 s of silence, so the
// app can always recover by just sending again.
enum { WAIT_M, WAIT_D, HEADER, BODY, CRC_LO, CRC_HI };
static uint8_t state = WAIT_M, hdr[6], crcLo;
static uint32_t got, len, lastByte;

// One byte, or a whole run of image data.
static uint32_t linkRead(uint8_t *dst, uint32_t want) {
  if (!protocolViaUsb()) return netRead(dst, want);
  if (!Serial.available()) return 0;
  if (want > 1) return usbRead(dst, want);
  *dst = Serial.read();
  return 1;
}

void protocolPoll() {
  if (state != WAIT_M && millis() - lastByte > 1000) state = WAIT_M;
  static bool wasUsb = false;
  if (protocolViaUsb() != wasUsb) { wasUsb = !wasUsb; state = WAIT_M; }   // the rest of a frame will not come
  while (true) {
    if (state == BODY) {          // bulk path for image data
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
        return;                    // one message per poll keeps input events flowing between images
      }
    }
  }
}

#include "Session.h"
#include "Crypto.h"
#include <esp_random.h>

enum { HS_HELLO, HS_PROOF, HS_DONE };

static bool same(const uint8_t *a, const uint8_t *b, size_t n) {   // takes the same time for any difference
  uint8_t d = 0;
  while (n--) d |= *a++ ^ *b++;
  return !d;
}

static void seal(uint64_t &count, const uint8_t *key, uint8_t *data, uint32_t len, const uint8_t *head, uint8_t *tag, bool encrypt) {
  uint8_t iv[12] = {0};
  memcpy(iv, &count, 8);
  count++;
  aeadSeal(key, iv, data, len, head, 2, tag, encrypt);
}

void Session::reset() {
  hs = HS_HELLO;
  inLen = plainAt = plainLen = outLen = 0;
  countIn = countOut = 0;
  heardAt = millis();
}

void Session::drop() {
  reset();
  if (hangUp) hangUp();
}

void Session::pump() {
  if (plainAt < plainLen) return;
  uint32_t want = hs == HS_HELLO ? 20 : hs == HS_PROOF ? 16 : inLen < 2 ? 2 : 2 + (in[0] | in[1] << 8) + 16;
  while (inLen < want) {
    uint32_t n = recv(in + inLen, want - inLen);
    if (!n) return;
    heardAt = millis();
    inLen += n;
    if (hs == HS_DONE && inLen == 2) {
      uint32_t body = in[0] | in[1] << 8;
      if (!body || body > REC) return drop();
      want = 2 + body + 16;
    }
  }
  inLen = 0;
  uint8_t mac[32];
  if (hs == HS_HELLO) {
    if (memcmp(in, "MDW1", 4)) return drop();
    memcpy(nonceApp, in + 4, 16);
    esp_fill_random(nonceDeck, sizeof nonceDeck);
    uint8_t reply[32];
    hmacSha256(mac, key, 32, "deck", nonceApp, nonceDeck);
    memcpy(reply, nonceDeck, 16);
    memcpy(reply + 16, mac, 16);
    if (send(reply, sizeof reply)) hs = HS_PROOF; else drop();
  } else if (hs == HS_PROOF) {
    hmacSha256(mac, key, 32, "app", nonceApp, nonceDeck);
    if (!same(mac, in, 16)) return drop();
    hmacSha256(keyIn, key, 32, "app to deck", nonceApp, nonceDeck);
    hmacSha256(keyOut, key, 32, "deck to app", nonceApp, nonceDeck);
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

uint32_t Session::read(uint8_t *dst, uint32_t want) {
  if (!open()) return 0;
  if (plainAt == plainLen) pump();
  uint32_t n = min(want, plainLen - plainAt);
  memcpy(dst, plain + plainAt, n);
  plainAt += n;
  return n;
}

void Session::flush() {
  if (!open() || !outLen) { outLen = 0; return; }
  out[0] = outLen; out[1] = outLen >> 8;
  seal(countOut, keyOut, out + 2, outLen, out, out + 2 + outLen, true);
  uint32_t n = outLen + 18;
  outLen = 0;
  if (!send(out, n)) drop();
}

void Session::write(const uint8_t *p, uint32_t len) {
  while (len && open()) {
    uint32_t n = min(len, REC - outLen);
    memcpy(out + 2 + outLen, p, n);
    outLen += n; p += n; len -= n;
    if (outLen == REC) flush();
  }
}

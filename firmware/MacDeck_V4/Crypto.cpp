#include "Crypto.h"
#include <string.h>
#ifdef ARDUINO
#include <mbedtls/md.h>
#endif

static inline uint32_t rotl(uint32_t v, int n) { return v << n | v >> (32 - n); }
static inline uint32_t le32(const uint8_t *p) { return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24; }
static inline void put32(uint8_t *p, uint32_t v) { p[0] = v; p[1] = v >> 8; p[2] = v >> 16; p[3] = v >> 24; }

#define QR(a, b, c, d) a += b; d = rotl(d ^ a, 16); c += d; b = rotl(b ^ c, 12); a += b; d = rotl(d ^ a, 8); c += d; b = rotl(b ^ c, 7)

static void chachaBlock(const uint8_t key[32], uint32_t counter, const uint8_t nonce[12], uint8_t out[64]) {
  uint32_t s[16] = {0x61707865, 0x3320646e, 0x79622d32, 0x6b206574};
  for (int i = 0; i < 8; i++) s[4 + i] = le32(key + 4 * i);
  s[12] = counter;
  for (int i = 0; i < 3; i++) s[13 + i] = le32(nonce + 4 * i);
  uint32_t x[16];
  memcpy(x, s, sizeof x);
  for (int i = 0; i < 10; i++) {
    QR(x[0], x[4], x[8], x[12]); QR(x[1], x[5], x[9], x[13]); QR(x[2], x[6], x[10], x[14]); QR(x[3], x[7], x[11], x[15]);
    QR(x[0], x[5], x[10], x[15]); QR(x[1], x[6], x[11], x[12]); QR(x[2], x[7], x[8], x[13]); QR(x[3], x[4], x[9], x[14]);
  }
  for (int i = 0; i < 16; i++) put32(out + 4 * i, x[i] + s[i]);
}

static void chachaXor(const uint8_t key[32], uint32_t counter, const uint8_t nonce[12], uint8_t *d, size_t n) {
  uint8_t ks[64];
  for (size_t at = 0; at < n; at += 64, counter++) {
    chachaBlock(key, counter, nonce, ks);
    size_t m = n - at < 64 ? n - at : 64;
    for (size_t i = 0; i < m; i++) d[at + i] ^= ks[i];
  }
}

// Poly1305 with 26-bit limbs (after poly1305-donna)
struct Poly { uint32_t r[5], h[5], pad[4]; uint8_t buf[16]; size_t left; };

static void polyInit(Poly &p, const uint8_t key[32]) {
  p.r[0] = le32(key) & 0x3ffffff;
  p.r[1] = (le32(key + 3) >> 2) & 0x3ffff03;
  p.r[2] = (le32(key + 6) >> 4) & 0x3ffc0ff;
  p.r[3] = (le32(key + 9) >> 6) & 0x3f03fff;
  p.r[4] = (le32(key + 12) >> 8) & 0x00fffff;
  memset(p.h, 0, sizeof p.h);
  for (int i = 0; i < 4; i++) p.pad[i] = le32(key + 16 + 4 * i);
  p.left = 0;
}

static void polyBlocks(Poly &p, const uint8_t *m, size_t n, uint32_t hibit) {
  uint32_t r0 = p.r[0], r1 = p.r[1], r2 = p.r[2], r3 = p.r[3], r4 = p.r[4];
  uint32_t s1 = r1 * 5, s2 = r2 * 5, s3 = r3 * 5, s4 = r4 * 5;
  uint32_t h0 = p.h[0], h1 = p.h[1], h2 = p.h[2], h3 = p.h[3], h4 = p.h[4];
  while (n >= 16) {
    h0 += le32(m) & 0x3ffffff;
    h1 += (le32(m + 3) >> 2) & 0x3ffffff;
    h2 += (le32(m + 6) >> 4) & 0x3ffffff;
    h3 += (le32(m + 9) >> 6) & 0x3ffffff;
    h4 += (le32(m + 12) >> 8) | hibit;
    uint64_t d0 = (uint64_t)h0 * r0 + (uint64_t)h1 * s4 + (uint64_t)h2 * s3 + (uint64_t)h3 * s2 + (uint64_t)h4 * s1;
    uint64_t d1 = (uint64_t)h0 * r1 + (uint64_t)h1 * r0 + (uint64_t)h2 * s4 + (uint64_t)h3 * s3 + (uint64_t)h4 * s2;
    uint64_t d2 = (uint64_t)h0 * r2 + (uint64_t)h1 * r1 + (uint64_t)h2 * r0 + (uint64_t)h3 * s4 + (uint64_t)h4 * s3;
    uint64_t d3 = (uint64_t)h0 * r3 + (uint64_t)h1 * r2 + (uint64_t)h2 * r1 + (uint64_t)h3 * r0 + (uint64_t)h4 * s4;
    uint64_t d4 = (uint64_t)h0 * r4 + (uint64_t)h1 * r3 + (uint64_t)h2 * r2 + (uint64_t)h3 * r1 + (uint64_t)h4 * r0;
    uint32_t c = d0 >> 26; h0 = d0 & 0x3ffffff;
    d1 += c; c = d1 >> 26; h1 = d1 & 0x3ffffff;
    d2 += c; c = d2 >> 26; h2 = d2 & 0x3ffffff;
    d3 += c; c = d3 >> 26; h3 = d3 & 0x3ffffff;
    d4 += c; c = d4 >> 26; h4 = d4 & 0x3ffffff;
    h0 += c * 5; c = h0 >> 26; h0 &= 0x3ffffff;
    h1 += c;
    m += 16; n -= 16;
  }
  p.h[0] = h0; p.h[1] = h1; p.h[2] = h2; p.h[3] = h3; p.h[4] = h4;
}

static void polyUpdate(Poly &p, const uint8_t *m, size_t n) {
  if (p.left) {
    size_t w = 16 - p.left < n ? 16 - p.left : n;
    memcpy(p.buf + p.left, m, w);
    p.left += w; m += w; n -= w;
    if (p.left < 16) return;
    polyBlocks(p, p.buf, 16, 1 << 24);
    p.left = 0;
  }
  size_t whole = n & ~(size_t)15;
  polyBlocks(p, m, whole, 1 << 24);
  m += whole; n -= whole;
  memcpy(p.buf, m, n);
  p.left = n;
}

static void polyPad(Poly &p) {   // the AEAD pads every part to 16 bytes with zeros
  if (!p.left) return;
  memset(p.buf + p.left, 0, 16 - p.left);
  polyBlocks(p, p.buf, 16, 1 << 24);
  p.left = 0;
}

static void polyFinish(Poly &p, uint8_t tag[16]) {
  uint32_t h0 = p.h[0], h1 = p.h[1], h2 = p.h[2], h3 = p.h[3], h4 = p.h[4], c;
  c = h1 >> 26; h1 &= 0x3ffffff; h2 += c; c = h2 >> 26; h2 &= 0x3ffffff;
  h3 += c; c = h3 >> 26; h3 &= 0x3ffffff; h4 += c; c = h4 >> 26; h4 &= 0x3ffffff;
  h0 += c * 5; c = h0 >> 26; h0 &= 0x3ffffff; h1 += c;
  uint32_t g0 = h0 + 5; c = g0 >> 26; g0 &= 0x3ffffff;
  uint32_t g1 = h1 + c; c = g1 >> 26; g1 &= 0x3ffffff;
  uint32_t g2 = h2 + c; c = g2 >> 26; g2 &= 0x3ffffff;
  uint32_t g3 = h3 + c; c = g3 >> 26; g3 &= 0x3ffffff;
  uint32_t g4 = h4 + c - (1 << 26);
  uint32_t mask = (g4 >> 31) - 1;
  g0 &= mask; g1 &= mask; g2 &= mask; g3 &= mask; g4 &= mask;
  mask = ~mask;
  h0 = (h0 & mask) | g0; h1 = (h1 & mask) | g1; h2 = (h2 & mask) | g2; h3 = (h3 & mask) | g3; h4 = (h4 & mask) | g4;
  h0 = (h0 | h1 << 26); h1 = (h1 >> 6 | h2 << 20); h2 = (h2 >> 12 | h3 << 14); h3 = (h3 >> 18 | h4 << 8);
  uint64_t f = (uint64_t)h0 + p.pad[0]; h0 = f;
  f = (uint64_t)h1 + p.pad[1] + (f >> 32); h1 = f;
  f = (uint64_t)h2 + p.pad[2] + (f >> 32); h2 = f;
  f = (uint64_t)h3 + p.pad[3] + (f >> 32); h3 = f;
  put32(tag, h0); put32(tag + 4, h1); put32(tag + 8, h2); put32(tag + 12, h3);
}

void aeadSeal(const uint8_t key[32], const uint8_t nonce[12], uint8_t *data, size_t len, const uint8_t *aad, size_t aadLen, uint8_t tag[16], bool encrypt) {
  uint8_t otk[64];
  chachaBlock(key, 0, nonce, otk);
  if (encrypt) chachaXor(key, 1, nonce, data, len);
  Poly p;
  polyInit(p, otk);
  polyUpdate(p, aad, aadLen); polyPad(p);
  polyUpdate(p, data, len); polyPad(p);
  uint8_t lens[16];
  put32(lens, aadLen); put32(lens + 4, 0); put32(lens + 8, len); put32(lens + 12, 0);
  polyUpdate(p, lens, 16);
  polyFinish(p, tag);
  if (!encrypt) chachaXor(key, 1, nonce, data, len);
  memset(otk, 0, sizeof otk);
}

#ifdef ARDUINO
void hmacSha256(uint8_t out[32], const uint8_t *key, size_t keyLen, const char *label, const uint8_t *a, const uint8_t *b) {
  mbedtls_md_context_t c;
  mbedtls_md_init(&c);
  mbedtls_md_setup(&c, mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), 1);
  mbedtls_md_hmac_starts(&c, key, keyLen);
  mbedtls_md_hmac_update(&c, (const uint8_t *)label, strlen(label));
  mbedtls_md_hmac_update(&c, a, 16);
  mbedtls_md_hmac_update(&c, b, 16);
  mbedtls_md_hmac_finish(&c, out);
  mbedtls_md_free(&c);
}
#endif

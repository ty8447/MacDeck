#pragma once
#include "Config.h"

// The encrypted link of PROTOCOL.md, "Wi-Fi", over any byte pipe: Wi-Fi and Bluetooth both use it. Both sides prove
// that they know a 32-byte key that the app gave the deck over the cable; then every record is encrypted and
// authenticated (ChaCha20-Poly1305). A wrong proof or tag ends the link.
struct Session {
  // the pipe: what has arrived (0 if nothing), and sending all of it (false: the pipe is gone)
  uint32_t (*recv)(uint8_t *dst, uint32_t max);
  bool (*send)(const uint8_t *p, uint32_t n);
  void (*hangUp)();
  const uint8_t *key;                 // 32 bytes

  static const uint32_t REC = 1024;
  uint8_t hs = 0;                     // hello, proof, done
  uint8_t nonceApp[16], nonceDeck[16], keyIn[32], keyOut[32];
  uint64_t countIn = 0, countOut = 0;
  uint8_t in[2 + REC + 16], plain[REC], out[2 + REC + 16];
  uint32_t inLen = 0, plainAt = 0, plainLen = 0, outLen = 0;
  uint32_t heardAt = 0;

  void reset();                       // a new connection: start with the handshake
  bool open() const { return hs == 2; }
  void pump();                        // handles what arrived: a handshake step or a record
  uint32_t read(uint8_t *dst, uint32_t want);
  void write(const uint8_t *p, uint32_t len);
  void flush();
  void drop();
};

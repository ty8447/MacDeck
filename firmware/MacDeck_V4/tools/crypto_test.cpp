// g++ -O2 crypto_test.cpp ../Crypto.cpp: the test vector of RFC 8439, 2.8.2
#include "../Crypto.h"
#include <stdio.h>
#include <string.h>
static void hex(const char *s, unsigned char *o) { for (; *s; s += 2) sscanf(s, "%2hhx", o++); }
int main() {
  unsigned char key[32], nonce[12], aad[12], tag[16], want[16], ct0[16];
  hex("808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f", key);
  hex("070000004041424344454647", nonce);
  hex("50515253c0c1c2c3c4c5c6c7", aad);
  char msg[] = "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.";
  size_t n = strlen(msg);
  aeadSeal(key, nonce, (unsigned char *)msg, n, aad, 12, tag, 1);
  hex("1ae10b594f09e26a7e902ecbd0600691", want);
  hex("d31a8d34648e60db7b86afbc53ef7ec2", ct0);
  int ok = !memcmp(tag, want, 16) && !memcmp(msg, ct0, 16);
  aeadSeal(key, nonce, (unsigned char *)msg, n, aad, 12, tag, 0);
  ok = ok && !memcmp(tag, want, 16) && !strncmp(msg, "Ladies and Gentlemen", 20);
  printf(ok ? "crypto ok\n" : "crypto FAILED\n");
  return !ok;
}

#pragma once
#include <stdint.h>
#include <stddef.h>

// ChaCha20-Poly1305 (RFC 8439), for the Wi-Fi link: the ESP32's own TLS library is built without it.
// Encrypts or decrypts `data` in place. `tag` gets the 16-byte tag of the encrypted data and `aad`.
void aeadSeal(const uint8_t key[32], const uint8_t nonce[12], uint8_t *data, size_t len, const uint8_t *aad, size_t aadLen, uint8_t tag[16], bool encrypt);
// HMAC-SHA256 of label, a (16 bytes) and b (16 bytes)
void hmacSha256(uint8_t out[32], const uint8_t *key, size_t keyLen, const char *label, const uint8_t *a, const uint8_t *b);

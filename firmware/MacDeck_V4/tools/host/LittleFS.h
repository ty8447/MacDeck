#pragma once
#include "Arduino.h"
struct File {
  explicit operator bool() const { return false; }
  size_t size() { return 0; }
  size_t read(uint8_t *, size_t) { return 0; }
  size_t write(const uint8_t *, size_t) { return 0; }
  void close() {}
};
struct FakeFS { File open(const char *, const char *) { return File(); } bool remove(const char *) { return true; } };
static FakeFS LittleFS;

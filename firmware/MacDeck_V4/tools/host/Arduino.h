// Just enough of Arduino to build Board.cpp on a computer, for board_test.cpp.
#pragma once
#include <cstdint>
#include <cstring>
#include <cstdlib>
#include <cstdio>
#include <algorithm>
#include <new>
using std::min;
using std::max;
inline void *ps_malloc(size_t n) { return malloc(n); }

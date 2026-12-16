"""Replaces the user folder in a UF2 file by 'x', so a published firmware does not name who built it.
The compiler puts file paths into error messages. The length stays the same, so no code moves.
    python clean_paths.py firmware.uf2"""
import re, struct, sys

data = bytearray(open(sys.argv[1], 'rb').read())
blocks = []   # (position in the file, position in flash, length)
for p in range(0, len(data), 512):
    addr, size = struct.unpack('<II', data[p + 12:p + 20])
    blocks.append((p + 32, addr, size))
start, end = min(b[1] for b in blocks), max(b[1] + b[2] for b in blocks)
image = bytearray(end - start)
for at, addr, size in blocks:
    image[addr - start:addr - start + size] = data[at:at + size]
image, n = re.subn(rb'(?i)([\\/](?:users|home)[\\/]+)([^\\/\0]+)', lambda m: m[1] + b'x' * len(m[2]), bytes(image))
for at, addr, size in blocks:
    data[at:at + size] = image[addr - start:addr - start + size]
open(sys.argv[1], 'wb').write(data)
print(f'{n} paths cleaned')

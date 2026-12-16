# Makes boot.gif out of what boot_preview wrote: python boot_preview.py 5 3 boot.rgb boot.gif   (needs Pillow)
import sys
from PIL import Image

cols, rows, src, out = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4]
w, h = cols * 120, rows * 120
data = open(src, "rb").read()
pics = [Image.frombytes("RGB", (w, h), data[i:i + w * h * 3]) for i in range(0, len(data), w * h * 3)]
pics[0].save(out, save_all=True, append_images=pics[1:] + [pics[-1]] * 25, duration=33, loop=0)

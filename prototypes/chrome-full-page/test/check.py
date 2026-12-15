"""Checks a captured picture of long-page.html: python check.py <png> [scale] [rows]"""
import sys
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
image = Image.open(sys.argv[1]).convert("RGB")
scale = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
rows = int(sys.argv[3]) if len(sys.argv) > 3 else 300
pixels = image.load()
width, height = image.size


def runs(x, colour):
    """Vertical runs of a colour in column x, as (top, height), in device pixels."""
    data = image.crop((x, 0, x + 1, height)).tobytes()
    column = [tuple(data[i : i + 3]) for i in range(0, len(data), 3)]
    found, start = [], None
    for y in range(height + 1):
        if y < height and column[y] == colour:
            start = y if start is None else start
        elif start is not None:
            found.append((start, y - start))
            start = None
    return found


at = lambda css: round(css * scale)
middle = width // 2
markers = runs(at(28), (0, 90, 200))
numbers = []
for top, size in markers:
    y = top + size // 2
    bits = [pixels[at(44 + i * 16), y][0] < 128 for i in range(9)]
    numbers.append(sum(bit << (8 - i) for i, bit in enumerate(bits)))
gaps = sorted({b[0] - a[0] for a, b in zip(markers, markers[1:])})
wrong = [n for n, (top, size) in zip(numbers, markers) if n % 10 == 0 and pixels[width - at(70), top + size // 2] != (n % 256, 200, 60)]

print(f"size {width}x{height}")
print("rows in order, each once:", numbers == list(range(1, rows + 1)), f"({len(numbers)} found)")
print("distance between rows (px):", gaps, "| marker heights:", sorted({size for _, size in markers}))
print("images wrong or missing:", wrong or "none", f"of {rows // 10}")
for name, colour in {"header": (200, 0, 120), "hero": (120, 80, 200), "section": (0, 150, 80), "banner": (240, 140, 0)}.items():
    print(f"{name}: {runs(middle, colour)}")

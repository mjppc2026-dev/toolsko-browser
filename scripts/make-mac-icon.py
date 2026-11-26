"""Draw the ToolsKo Browser mark (dark rounded square, white ">_", same as Android/Windows) as a 1024 px macOS app icon.
macOS icons keep ~10% transparent margin around the square. electron-builder turns mac/icon-1024.png into the .icns.

Run: python -I scripts/make-mac-icon.py
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BG = (21, 22, 39, 255)  # #151627, Android ic_browser.xml
SIZE, SS, PAD = 1024, 4, 100 / 1024


def mark(size, pad_ratio):
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = round(big * pad_ratio)
    side = big - 2 * pad
    d.rounded_rectangle([pad, pad, pad + side - 1, pad + side - 1], radius=round(side * 0.225), fill=BG)

    def p(x, y):
        return (pad + (x - 14) / 80 * side, pad + (y - 14) / 80 * side)
    w = max(1, round(6 / 80 * side))
    d.line([p(33, 39), p(48, 53), p(33, 67)], fill="white", width=w, joint="curve")
    d.line([p(57, 68), p(75, 68)], fill="white", width=w)
    for pt in (p(33, 39), p(33, 67), p(57, 68), p(75, 68), p(48, 53)):
        r = w / 2
        d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill="white")
    return img.resize((size, size), Image.LANCZOS)


out = ROOT / "mac" / "icon-1024.png"
out.parent.mkdir(exist_ok=True)
mark(SIZE, PAD).save(out)
print(out)

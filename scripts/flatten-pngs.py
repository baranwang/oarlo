"""Re-saves PNGs as RGB without an alpha channel (App Store Connect refuses screenshots with one).
Usage: python3 scripts/flatten-pngs.py <png or folder>..."""
import pathlib, sys
from PIL import Image

for arg in sys.argv[1:]:
    p = pathlib.Path(arg)
    for f in sorted(p.rglob("*.png") if p.is_dir() else [p]):
        im = Image.open(f)
        if im.mode == "RGB":
            continue
        flat = Image.new("RGB", im.size, (255, 255, 255))
        flat.paste(im, mask=im.getchannel("A") if "A" in im.getbands() else None)
        flat.save(f, optimize=True)
        print("flattened", f)

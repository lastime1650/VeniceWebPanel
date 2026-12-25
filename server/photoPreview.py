"""Validate and normalize a bounded batch of local preview bytes, offline."""
import base64
import io
import json
import sys
import warnings
from PIL import Image, ImageOps

Image.MAX_IMAGE_PIXELS = 24_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)

def preview(value):
    try:
        data = base64.b64decode(value, validate=True)
        with Image.open(io.BytesIO(data), formats=["JPEG", "PNG", "WEBP", "GIF"]) as im:
            if im.width * im.height > Image.MAX_IMAGE_PIXELS or min(im.size) < 24:
                return None
            if max(im.size) > 9 * min(im.size):
                return None
            im.draft("RGB", (800, 800))
            im.thumbnail((720, 720), Image.Resampling.LANCZOS)
            image = ImageOps.exif_transpose(im).convert("RGB")
            image.info.clear()
        for edge, quality in ((720, 83), (544, 78), (400, 70), (300, 65)):
            image.thumbnail((edge, edge), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            image.save(buf, "JPEG", quality=quality, optimize=True)
            if buf.tell() <= 48 * 1024:
                return {"base64": base64.b64encode(buf.getvalue()).decode("ascii"),
                        "width": image.width, "height": image.height}
    except Exception:
        return None
    return None

if __name__ == "__main__":
    items = json.loads(sys.stdin.buffer.read(32 * 1024 * 1024))
    print(json.dumps([preview(item) for item in items[:4]]))

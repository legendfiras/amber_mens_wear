"""Crop free stock photos into one 4:5 frame for each category tile."""
from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
src = root / ".wrangler" / "category-src"
out = root / ".wrangler" / "category-final"
out.mkdir(parents=True, exist_ok=True)
SIZE = (1000, 1250)


def region(image: Image.Image, box: tuple[float, float, float, float]) -> Image.Image:
    width, height = image.size
    left, top, right, bottom = box
    return image.crop((int(left * width), int(top * height), int(right * width), int(bottom * height)))


def frame(image: Image.Image) -> Image.Image:
    width, height = image.size
    target = SIZE[0] / SIZE[1]
    if width / height > target:
        crop_width = int(height * target)
        x = (width - crop_width) // 2
        image = image.crop((x, 0, x + crop_width, height))
    else:
        crop_height = int(width / target)
        y = max(0, int((height - crop_height) * 0.35))
        image = image.crop((0, y, width, min(height, y + crop_height)))
    return image.resize(SIZE, Image.Resampling.LANCZOS)


jobs = {
    "trousers": ("u_manjeans.jpg", (0.08, 0.18, 0.92, 0.70)),
    "sweatshirts": ("polo4.jpg", (0.02, 0.16, 0.98, 0.98)),
    "knitwear": ("knit_b.jpg", (0.0, 0.08, 1.0, 1.0)),
    "polos": ("polos.jpg", (0.18, 0.0, 0.82, 0.46)),
    "shirts": ("shirts_c.jpg", (0.08, 0.02, 0.96, 0.96)),
    "outerwear": ("outerwear.jpg", (0.0, 0.0, 1.0, 1.0)),
}

for name, (file, box) in jobs.items():
    image = Image.open(src / file).convert("RGB")
    framed = frame(region(image, box))
    if name == "polos":
        from PIL import ImageDraw, ImageFilter
        patch = framed.crop((560, 920, 680, 1060))
        mask = Image.new("L", patch.size, 0)
        ImageDraw.Draw(mask).ellipse((18, 18, patch.size[0] - 18, patch.size[1] - 18), fill=255)
        framed.paste(patch, (730, 920), mask.filter(ImageFilter.GaussianBlur(10)))
    framed.save(out / f"{name}.jpg", "JPEG", quality=82, optimize=True)
    print(name, framed.size, (out / f"{name}.jpg").stat().st_size)

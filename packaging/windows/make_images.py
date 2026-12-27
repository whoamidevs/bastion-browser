"""Картинки окна установщика: боковая (последняя страница) и значок в углу.

Запуск из корня: python3 packaging/windows/make_images.py. Готовые PNG лежат рядом.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).parent
LOGO = Image.open(HERE / "../../assets/logo-512.png").convert("RGBA")
BACK = (13, 14, 19)  # WizardBackColor в bastion.iss
GLOW = (92, 104, 190)

# Втрое крупнее, чем при 100 %: на экранах с большим масштабом остаётся чёткой.
w, h = 164 * 3, 314 * 3
glow = Image.new("L", (w // 4, h // 4), 0)
gw, gh = glow.size
ImageDraw.Draw(glow).ellipse((gw * 0.05, gh * 0.24, gw * 0.95, gh * 0.72), fill=120)
glow = glow.filter(ImageFilter.GaussianBlur(22)).resize((w, h), Image.BICUBIC)
side = Image.composite(Image.new("RGB", (w, h), GLOW), Image.new("RGB", (w, h), BACK), glow)
logo = LOGO.resize((270, 270), Image.LANCZOS)
side.paste(logo, ((w - 270) // 2, (h - 270) // 2 - 10), logo)
side.save(HERE / "side.png")
LOGO.resize((232, 232), Image.LANCZOS).save(HERE / "corner.png")

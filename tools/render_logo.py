"""Convierte el logo compacto (SVG) en la imagen que incrusta la app companion.

La companion dibuja con GDI+, que no sabe leer SVG; por eso el logo se hornea una vez en
píxeles BGRA con el alfa premultiplicado (128 x 128) y se incluye en el ejecutable.

Uso (necesita `pip install resvg-py pillow`, que no son dependencias de la aplicación):

    python tools/render_logo.py
"""
import io
from pathlib import Path

import resvg_py
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "assets" / "logo" / "f1-metrics-compact.svg"
TARGET = ROOT / "companion" / "assets" / "logo-128.bgra"
SIZE = 128


def main() -> None:
    png = bytes(resvg_py.svg_to_bytes(svg_path=str(SOURCE), width=SIZE, height=SIZE))
    image = Image.open(io.BytesIO(png)).convert("RGBA")
    if image.size != (SIZE, SIZE):
        raise SystemExit(f"tamaño inesperado: {image.size}")
    raw = image.tobytes()
    r, g, b, a = raw[0::4], raw[1::4], raw[2::4], raw[3::4]
    out = bytearray(len(raw))
    # GDI+ espera BGRA con los colores ya multiplicados por el alfa
    out[0::4] = bytes(bb * aa // 255 for bb, aa in zip(b, a))
    out[1::4] = bytes(gg * aa // 255 for gg, aa in zip(g, a))
    out[2::4] = bytes(rr * aa // 255 for rr, aa in zip(r, a))
    out[3::4] = a
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_bytes(bytes(out))
    print(f"{TARGET.relative_to(ROOT)}: {len(out):,} bytes")


if __name__ == "__main__":
    main()

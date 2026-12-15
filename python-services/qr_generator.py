"""Real-time QR code generation for student ID cards.

Run as a library (`generate_qr_png`) from the FastAPI service or directly:

    python qr_generator.py "https://school.example/verify/student-card/token" out.png
"""
from __future__ import annotations

import base64
import io
from typing import Any

import qrcode
from qrcode.constants import (
    ERROR_CORRECT_H,
    ERROR_CORRECT_L,
    ERROR_CORRECT_M,
    ERROR_CORRECT_Q,
)

_EC_LEVELS = {
    "L": ERROR_CORRECT_L,
    "M": ERROR_CORRECT_M,
    "Q": ERROR_CORRECT_Q,
    "H": ERROR_CORRECT_H,
}


def generate_qr_png(
    data: str,
    size: int = 420,
    error_correction: str = "M",
    border: int = 1,
    fill_color: str = "#111111",
    back_color: str = "#FFFFFF",
) -> bytes:
    """Render a QR code as PNG bytes, validating input for safe printing."""
    value = str(data or "").strip()
    if not value:
        raise ValueError("QR data must not be empty.")
    if len(value) > 2048:
        raise ValueError("QR data is too long (maximum 2048 characters).")
    try:
        dimension = int(size)
    except (TypeError, ValueError) as exc:
        raise ValueError("size must be an integer.") from exc
    if dimension < 64 or dimension > 2048:
        raise ValueError("size must be between 64 and 2048 pixels.")
    border_px = max(0, min(8, int(border)))
    level = _EC_LEVELS.get(str(error_correction or "M").upper(), ERROR_CORRECT_M)

    qr = qrcode.QRCode(
        version=None,
        error_correction=level,
        box_size=10,
        border=border_px,
    )
    qr.add_data(value)
    qr.make(fit=True)
    image = qr.make_image(fill_color=fill_color, back_color=back_color).convert("RGB")
    if image.width != dimension:
        image = image.resize((dimension, dimension))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def generate_qr_data_url(data: str, size: int = 420, error_correction: str = "M") -> str:
    png = generate_qr_png(data, size=size, error_correction=error_correction)
    return "data:image/png;base64," + base64.b64encode(png).decode("ascii")


def generate_qr_svg(data: str, error_correction: str = "M") -> str:
    value = str(data or "").strip()
    if not value:
        raise ValueError("QR data must not be empty.")
    if len(value) > 2048:
        raise ValueError("QR data is too long (maximum 2048 characters).")
    level = _EC_LEVELS.get(str(error_correction or "M").upper(), ERROR_CORRECT_M)
    qr = qrcode.QRCode(error_correction=level, box_size=10, border=1)
    qr.add_data(value)
    qr.make(fit=True)
    image = qr.make_image(fill_color="black", back_color="white")
    buffer = io.BytesIO()
    image.save(buffer, format="SVG")
    return buffer.getvalue().decode("utf-8")


def describe(data: str, size: int = 420) -> dict[str, Any]:
    png = generate_qr_png(data, size=size)
    return {"width": size, "height": size, "bytes": len(png), "format": "png"}


if __name__ == "__main__":
    import sys

    if len(sys.argv) < 2:
        raise SystemExit("Usage: python qr_generator.py <data> [output.png]")
    output = sys.argv[2] if len(sys.argv) > 2 else "qr.png"
    with open(output, "wb") as handle:
        handle.write(generate_qr_png(sys.argv[1]))
    print(output)

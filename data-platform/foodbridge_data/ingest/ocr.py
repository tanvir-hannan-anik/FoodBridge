"""OCR with Tesseract (pytesseract). English + Bangla when the ben traineddata is installed."""

from __future__ import annotations

import io
import os


def ocr_image(data: bytes) -> str:
    import pytesseract
    from PIL import Image, ImageOps

    image = ImageOps.grayscale(Image.open(io.BytesIO(data)))
    image = ImageOps.autocontrast(image)
    return pytesseract.image_to_string(image, lang=os.environ.get("TESSERACT_LANG", "eng+ben"))

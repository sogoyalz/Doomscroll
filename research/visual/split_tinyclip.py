"""Cuts the image half out of TinyCLIP, which is only published as one file.

  python -m venv .dev/visual/venv && .dev/visual/venv/bin/pip install onnx
  .dev/visual/venv/bin/python research/visual/split_tinyclip.py

Weights are not changed. Writes next to the downloaded files.
"""
import hashlib
import pathlib

import onnx
from onnx.utils import extract_model

folder = pathlib.Path(".dev/visual/models/tinyclip/onnx")
for kind in ("quantized", "fp16"):
    whole = folder / f"model_{kind}.onnx"
    for half, inputs, outputs in (
        ("vision", ["pixel_values"], ["image_embeds"]),
        ("text", ["input_ids", "attention_mask"], ["text_embeds"]),
    ):
        if kind == "fp16" and half == "text":
            continue
        out = folder / f"{half}_model_{kind}.onnx"
        extract_model(str(whole), str(out), inputs, outputs, check_model=False)
        data = out.read_bytes()
        print(out.name, round(len(data) / 1e6, 1), "MB", hashlib.sha256(data).hexdigest())

"""Download the OpenCV YuNet and SFace ONNX models.

The models are intentionally not committed to the repository. Run this script
once during provisioning, or mount a read-only models volume into the service.
"""

from __future__ import annotations

import os
import sys
import urllib.request
from pathlib import Path

MODELS = {
    "face_detection_yunet_2023mar.onnx": (
        "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/"
        "face_detection_yunet/face_detection_yunet_2023mar.onnx",
        100_000,
    ),
    "face_recognition_sface_2021dec.onnx": (
        "https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models/"
        "face_recognition_sface/face_recognition_sface_2021dec.onnx",
        1_000_000,
    ),
}


def download(target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    for filename, (url, minimum_bytes) in MODELS.items():
        destination = target / filename
        if destination.is_file() and destination.stat().st_size >= minimum_bytes:
            print(f"already present: {destination}")
            continue
        print(f"downloading {url}")
        temporary = destination.with_suffix(".part")
        urllib.request.urlretrieve(url, temporary)
        if temporary.stat().st_size < minimum_bytes:
            temporary.unlink(missing_ok=True)
            raise RuntimeError(f"Downloaded file looks invalid: {filename}")
        temporary.replace(destination)
        print(f"saved {destination} ({destination.stat().st_size} bytes)")


if __name__ == "__main__":
    directory = Path(os.environ.get("VISION_MODELS_DIR", "models"))
    try:
        download(directory)
    except Exception as error:  # noqa: BLE001 - provisioning script reports and exits
        print(f"model download failed: {error}", file=sys.stderr)
        raise SystemExit(1) from error

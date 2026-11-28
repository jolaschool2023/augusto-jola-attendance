"""Configuration for the JOLA vision service."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    shared_secret: str
    provider: str
    models_dir: Path
    max_image_bytes: int
    timestamp_skew_seconds: int
    log_level: str

    @classmethod
    def from_env(cls) -> "Settings":
        secret = os.environ.get("VISION_SHARED_SECRET", "")
        if len(secret) < 32:
            raise RuntimeError("VISION_SHARED_SECRET must be at least 32 characters")
        provider = os.environ.get("VISION_PROVIDER", "stub").strip().lower()
        if provider not in {"stub", "sface"}:
            raise RuntimeError("VISION_PROVIDER must be 'stub' or 'sface'")
        return cls(
            shared_secret=secret,
            provider=provider,
            models_dir=Path(os.environ.get("VISION_MODELS_DIR", "models")),
            max_image_bytes=int(os.environ.get("VISION_MAX_IMAGE_BYTES", str(8 * 1024 * 1024))),
            timestamp_skew_seconds=int(os.environ.get("VISION_TIMESTAMP_SKEW_SECONDS", "300")),
            log_level=os.environ.get("VISION_LOG_LEVEL", "INFO").upper(),
        )

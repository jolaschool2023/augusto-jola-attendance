"""Provider factory."""

from __future__ import annotations

from ..config import Settings
from .base import VisionProvider
from .sface import SFaceProvider
from .stub import StubProvider


def create_provider(settings: Settings) -> VisionProvider:
    if settings.provider == "sface":
        return SFaceProvider(settings.models_dir)
    return StubProvider()

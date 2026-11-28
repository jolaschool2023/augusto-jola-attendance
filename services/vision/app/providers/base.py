"""Provider interfaces and shared result types."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol, Sequence

DECISIONS = {"MATCH", "NO_MATCH", "UNCERTAIN", "NO_FACE", "MULTIPLE_FACES", "LOW_QUALITY"}


class VisionError(Exception):
    def __init__(self, code: str, detail: str, status_code: int = 422) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail
        self.status_code = status_code


@dataclass(frozen=True)
class EnrollmentResult:
    embedding: list[float]
    quality: float
    algorithm: str
    algorithm_version: str


@dataclass(frozen=True)
class IdentificationResult:
    decision: str
    candidate_ref: str | None = None
    score: float | None = None
    second_best_score: float | None = None
    quality: float | None = None

    def __post_init__(self) -> None:
        if self.decision not in DECISIONS:
            raise ValueError(f"Unsupported decision {self.decision}")


@dataclass(frozen=True)
class Candidate:
    ref: str
    embedding: Sequence[float]


class VisionProvider(Protocol):
    name: str
    version: str

    def enroll(self, image: bytes) -> EnrollmentResult: ...

    def identify(
        self,
        image: bytes,
        candidates: Sequence[Candidate],
        threshold: float,
        margin: float,
    ) -> IdentificationResult: ...

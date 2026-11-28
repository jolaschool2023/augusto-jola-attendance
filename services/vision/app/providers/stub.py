"""Deterministic development provider. NOT suitable for production use."""

from __future__ import annotations

import hashlib
import math
from typing import Sequence

from .base import Candidate, EnrollmentResult, IdentificationResult, VisionError

DIMENSIONS = 128
MIN_IMAGE_BYTES = 128


def _embedding(image: bytes) -> list[float]:
    # Expand a SHA-256 digest deterministically into a unit vector. This makes
    # tests reproducible without shipping a face model.
    values: list[float] = []
    counter = 0
    while len(values) < DIMENSIONS:
        digest = hashlib.sha256(image + counter.to_bytes(4, "big")).digest()
        for index in range(0, len(digest), 2):
            raw = int.from_bytes(digest[index : index + 2], "big")
            values.append((raw / 65535.0) * 2.0 - 1.0)
            if len(values) == DIMENSIONS:
                break
        counter += 1
    norm = math.sqrt(sum(value * value for value in values)) or 1.0
    return [value / norm for value in values]


def _cosine(left: Sequence[float], right: Sequence[float]) -> float:
    if len(left) != len(right) or not left:
        return -1.0
    left_norm = math.sqrt(sum(value * value for value in left)) or 1.0
    right_norm = math.sqrt(sum(value * value for value in right)) or 1.0
    return sum(a * b for a, b in zip(left, right)) / (left_norm * right_norm)


class StubProvider:
    name = "stub"
    version = "1"

    def enroll(self, image: bytes) -> EnrollmentResult:
        if len(image) < MIN_IMAGE_BYTES:
            raise VisionError("NO_FACE", "No usable face was detected in the capture")
        return EnrollmentResult(
            embedding=_embedding(image),
            quality=min(1.0, 0.5 + len(image) / 2_000_000),
            algorithm=self.name,
            algorithm_version=self.version,
        )

    def identify(
        self,
        image: bytes,
        candidates: Sequence[Candidate],
        threshold: float,
        margin: float,
    ) -> IdentificationResult:
        if len(image) < MIN_IMAGE_BYTES:
            return IdentificationResult(decision="NO_FACE")
        if not candidates:
            return IdentificationResult(decision="NO_MATCH")

        query = _embedding(image)
        scored = sorted(
            ((_cosine(query, candidate.embedding), candidate.ref) for candidate in candidates),
            key=lambda item: item[0],
            reverse=True,
        )
        best_score, best_ref = scored[0]
        second_score = scored[1][0] if len(scored) > 1 else None

        if best_score < threshold:
            return IdentificationResult(
                decision="NO_MATCH",
                score=round(best_score, 6),
                second_best_score=None if second_score is None else round(second_score, 6),
            )
        if second_score is not None and best_score - second_score < margin:
            return IdentificationResult(
                decision="UNCERTAIN",
                score=round(best_score, 6),
                second_best_score=round(second_score, 6),
            )
        return IdentificationResult(
            decision="MATCH",
            candidate_ref=best_ref,
            score=round(best_score, 6),
            second_best_score=None if second_score is None else round(second_score, 6),
        )

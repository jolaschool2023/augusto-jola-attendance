"""OpenCV YuNet + SFace provider (production default).

Models are not bundled in the repository. Run scripts/download_models.py or
mount them into VISION_MODELS_DIR.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Sequence

try:
    import numpy as np
except ImportError:  # pragma: no cover - only the sface provider needs numpy
    np = None  # type: ignore[assignment]

from .base import Candidate, EnrollmentResult, IdentificationResult, VisionError

DETECTOR_MODEL = "face_detection_yunet_2023mar.onnx"
RECOGNITION_MODEL = "face_recognition_sface_2021dec.onnx"
MIN_FACE_CONFIDENCE = 0.6


class SFaceProvider:
    name = "sface"
    version = "2021dec"

    def __init__(self, models_dir: Path) -> None:
        if np is None:
            raise RuntimeError("numpy is required for VISION_PROVIDER=sface")
        try:
            import cv2  # type: ignore
        except ImportError as error:  # pragma: no cover - depends on deployment image
            raise RuntimeError(
                "opencv-contrib-python-headless is required for VISION_PROVIDER=sface"
            ) from error

        self._cv2 = cv2
        detector_path = models_dir / DETECTOR_MODEL
        recognition_path = models_dir / RECOGNITION_MODEL
        for path in (detector_path, recognition_path):
            if not path.is_file():
                raise RuntimeError(
                    f"Missing model {path}. Run scripts/download_models.py or mount the models."
                )

        self._detector = cv2.FaceDetectorYN.create(
            str(detector_path), "", (320, 320), 0.6, 0.3, 5000
        )
        self._recognizer = cv2.FaceRecognizerSF.create(str(recognition_path), "")
        self._lock = threading.Lock()

    def _decode(self, image: bytes) -> "np.ndarray":
        cv2 = self._cv2
        buffer = np.frombuffer(image, dtype=np.uint8)
        decoded = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
        if decoded is None:
            raise VisionError("INVALID_IMAGE", "The capture could not be decoded as an image")
        return decoded

    def _faces(self, image: "np.ndarray") -> "np.ndarray | None":
        with self._lock:
            height, width = image.shape[:2]
            self._detector.setInputSize((width, height))
            _, faces = self._detector.detect(image)
        if faces is None or len(faces) == 0:
            return None
        return faces

    def _single_face(self, faces: "np.ndarray", for_enrollment: bool) -> "np.ndarray":
        if len(faces) > 1:
            raise VisionError(
                "MULTIPLE_FACES",
                "More than one face was detected. Ask the person to stand alone in frame.",
            )
        face = faces[0]
        confidence = float(face[-1])
        if confidence < MIN_FACE_CONFIDENCE:
            raise VisionError("LOW_QUALITY", "The face capture quality is insufficient")
        return face

    def _feature(self, image: "np.ndarray", face: "np.ndarray") -> "np.ndarray":
        aligned = self._recognizer.alignCrop(image, face)
        feature = self._recognizer.feature(aligned)
        return np.asarray(feature, dtype=np.float32).reshape(-1)

    def enroll(self, image: bytes) -> EnrollmentResult:
        decoded = self._decode(image)
        faces = self._faces(decoded)
        if faces is None:
            raise VisionError("NO_FACE", "No usable face was detected in the capture")
        face = self._single_face(faces, for_enrollment=True)
        feature = self._feature(decoded, face)
        if feature.size < 32 or not np.all(np.isfinite(feature)):
            raise VisionError("LOW_QUALITY", "The face template could not be extracted")
        return EnrollmentResult(
            embedding=[float(value) for value in feature],
            quality=float(face[-1]),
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
        decoded = self._decode(image)
        faces = self._faces(decoded)
        if faces is None:
            return IdentificationResult(decision="NO_FACE")
        if len(faces) > 1:
            return IdentificationResult(decision="MULTIPLE_FACES")
        face = faces[0]
        quality = float(face[-1])
        if quality < MIN_FACE_CONFIDENCE:
            return IdentificationResult(decision="LOW_QUALITY", quality=quality)
        if not candidates:
            return IdentificationResult(decision="NO_MATCH", quality=quality)

        query = self._feature(decoded, face)
        query_norm = float(np.linalg.norm(query)) or 1.0
        scored: list[tuple[float, str]] = []
        for candidate in candidates:
            vector = np.asarray(candidate.embedding, dtype=np.float32).reshape(-1)
            if vector.size != query.size:
                continue
            denominator = (float(np.linalg.norm(vector)) or 1.0) * query_norm
            scored.append((float(np.dot(query, vector)) / denominator, candidate.ref))

        if not scored:
            return IdentificationResult(decision="NO_MATCH", quality=quality)

        scored.sort(key=lambda item: item[0], reverse=True)
        best_score, best_ref = scored[0]
        second_score = scored[1][0] if len(scored) > 1 else None

        if best_score < threshold:
            return IdentificationResult(
                decision="NO_MATCH",
                score=round(best_score, 6),
                second_best_score=None if second_score is None else round(second_score, 6),
                quality=quality,
            )
        if second_score is not None and best_score - second_score < margin:
            return IdentificationResult(
                decision="UNCERTAIN",
                score=round(best_score, 6),
                second_best_score=round(second_score, 6),
                quality=quality,
            )
        return IdentificationResult(
            decision="MATCH",
            candidate_ref=best_ref,
            score=round(best_score, 6),
            second_best_score=None if second_score is None else round(second_score, 6),
            quality=quality,
        )

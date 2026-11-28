"""FastAPI entry point for the stateless JOLA vision service."""

from __future__ import annotations

import base64
import binascii
import hmac
import logging
import time

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from .config import Settings
from .providers import create_provider
from .providers.base import Candidate, VisionError, VisionProvider
from .schemas import (
    EnrollRequest,
    EnrollResponse,
    IdentifyRequest,
    IdentifyResponse,
)
from .security import ReplayGuard, sign

logger = logging.getLogger("jola.vision")


def _decode_image(value: str, max_bytes: int) -> bytes:
    payload = value.strip()
    if payload.startswith("data:") and "," in payload:
        payload = payload.split(",", 1)[1]
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as error:
        raise VisionError("INVALID_IMAGE", "image_base64 is not valid base64") from error
    if not raw:
        raise VisionError("INVALID_IMAGE", "image_base64 decoded to an empty payload")
    if len(raw) > max_bytes:
        raise VisionError("IMAGE_TOO_LARGE", "The capture exceeds the configured size limit")
    return raw


def create_app(
    settings: Settings | None = None,
    provider: VisionProvider | None = None,
) -> FastAPI:
    settings = settings or Settings.from_env()
    provider = provider or create_provider(settings)
    logging.basicConfig(level=getattr(logging, settings.log_level, logging.INFO))

    app = FastAPI(
        title="JOLA Vision Service",
        version="1.0.0",
        description=(
            "Stateless face template extraction and comparison. Raw images are processed in "
            "memory and never persisted. Biometric processing must remain disabled in the "
            "attendance platform until institutional approval and consent are recorded."
        ),
    )
    app.state.settings = settings
    app.state.provider = provider
    app.state.replay = ReplayGuard(settings.timestamp_skew_seconds)

    @app.exception_handler(VisionError)
    async def vision_error_handler(_: Request, error: VisionError) -> JSONResponse:
        return JSONResponse(
            status_code=error.status_code,
            content={"code": error.code, "detail": error.detail},
        )

    async def verify_signature(request: Request) -> None:
        timestamp = request.headers.get("x-jola-timestamp")
        signature = request.headers.get("x-jola-signature")
        if not timestamp or not signature:
            raise HTTPException(
                status_code=401,
                detail={"code": "SIGNATURE_REQUIRED", "detail": "Signed request required"},
            )
        try:
            sent_at = int(timestamp)
        except ValueError as error:
            raise HTTPException(
                status_code=401,
                detail={"code": "INVALID_TIMESTAMP", "detail": "Invalid request timestamp"},
            ) from error
        if abs(time.time() - sent_at) > settings.timestamp_skew_seconds:
            raise HTTPException(
                status_code=401,
                detail={"code": "STALE_REQUEST", "detail": "Request timestamp is outside the window"},
            )
        raw_body = await request.body()
        expected = sign(settings.shared_secret, timestamp, raw_body)
        if not hmac.compare_digest(expected, signature):
            raise HTTPException(
                status_code=401,
                detail={"code": "INVALID_SIGNATURE", "detail": "Request signature is invalid"},
            )
        if not request.app.state.replay.check_and_store(f"{timestamp}:{signature}"):
            raise HTTPException(
                status_code=401,
                detail={"code": "REPLAYED_REQUEST", "detail": "Request has already been processed"},
            )

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "jola-vision",
            "provider": provider.name,
            "providerVersion": provider.version,
        }

    @app.post("/v1/enroll", response_model=EnrollResponse, dependencies=[Depends(verify_signature)])
    async def enroll(payload: EnrollRequest) -> EnrollResponse:
        image = _decode_image(payload.image_base64, settings.max_image_bytes)
        result = provider.enroll(image)
        return EnrollResponse(
            embedding=result.embedding,
            quality=result.quality,
            algorithm=result.algorithm,
            algorithm_version=result.algorithm_version,
        )

    @app.post(
        "/v1/identify",
        response_model=IdentifyResponse,
        dependencies=[Depends(verify_signature)],
    )
    async def identify(payload: IdentifyRequest) -> IdentifyResponse:
        image = _decode_image(payload.image_base64, settings.max_image_bytes)
        candidates = [Candidate(ref=item.ref, embedding=item.embedding) for item in payload.candidates]
        result = provider.identify(image, candidates, payload.threshold, payload.margin)
        return IdentifyResponse(
            decision=result.decision,
            candidate_ref=result.candidate_ref,
            score=result.score,
            second_best_score=result.second_best_score,
            quality=result.quality,
        )

    return app


def _build_default_app() -> FastAPI:
    # Import-time creation is convenient for `uvicorn app.main:app`. Tests use the
    # factory with explicit settings instead.
    return create_app()


try:
    app = _build_default_app()
except RuntimeError as error:  # pragma: no cover - only when env is not configured
    logger.warning("Vision app not initialised: %s", error)
    app = FastAPI(title="JOLA Vision Service", version="1.0.0")

    @app.get("/health")
    async def unconfigured_health() -> dict[str, str]:
        return {"status": "unconfigured", "service": "jola-vision"}

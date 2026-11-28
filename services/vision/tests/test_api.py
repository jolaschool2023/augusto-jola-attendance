from __future__ import annotations

import base64
import json
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from app.providers.stub import StubProvider
from app.security import sign

SECRET = "test-secret-that-is-longer-than-thirty-two-characters"


@pytest.fixture()
def client() -> TestClient:
    settings = Settings(
        shared_secret=SECRET,
        provider="stub",
        models_dir=Path("models"),
        max_image_bytes=8 * 1024 * 1024,
        timestamp_skew_seconds=300,
        log_level="WARNING",
    )
    return TestClient(create_app(settings=settings, provider=StubProvider()))


def encode_image(size: int = 512) -> str:
    return base64.b64encode(bytes((index * 37) % 256 for index in range(size))).decode()


def signed_request(client: TestClient, path: str, payload: dict, secret: str = SECRET):
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    timestamp = str(int(time.time()))
    signature = sign(secret, timestamp, raw)
    headers = {
        "content-type": "application/json",
        "x-jola-timestamp": timestamp,
        "x-jola-signature": signature,
    }
    return client.post(path, content=raw, headers=headers)


def test_health_is_public(client: TestClient) -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["provider"] == "stub"


def test_signed_enrollment_returns_template(client: TestClient) -> None:
    response = signed_request(client, "/v1/enroll", {"image_base64": encode_image()})
    assert response.status_code == 200, response.text
    body = response.json()
    assert len(body["embedding"]) == 128
    assert body["algorithm"] == "stub"
    assert 0.0 <= body["quality"] <= 1.0


def test_unsigned_request_is_rejected(client: TestClient) -> None:
    response = client.post("/v1/enroll", json={"image_base64": encode_image()})
    assert response.status_code == 401


def test_tampered_signature_is_rejected(client: TestClient) -> None:
    response = signed_request(
        client, "/v1/enroll", {"image_base64": encode_image()}, secret="wrong-secret"
    )
    assert response.status_code == 401


def test_replayed_request_is_rejected(client: TestClient) -> None:
    payload = {"image_base64": encode_image()}
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    timestamp = str(int(time.time()))
    headers = {
        "content-type": "application/json",
        "x-jola-timestamp": timestamp,
        "x-jola-signature": sign(SECRET, timestamp, raw),
    }
    first = client.post("/v1/enroll", content=raw, headers=headers)
    second = client.post("/v1/enroll", content=raw, headers=headers)
    assert first.status_code == 200
    assert second.status_code == 401
    assert second.json()["detail"]["code"] == "REPLAYED_REQUEST"


def test_matching_candidate_is_returned(client: TestClient) -> None:
    image = encode_image()
    enrollment = signed_request(client, "/v1/enroll", {"image_base64": image}).json()
    response = signed_request(
        client,
        "/v1/identify",
        {
            "image_base64": image,
            "candidates": [{"ref": "participant-1", "embedding": enrollment["embedding"]}],
            "threshold": 0.5,
            "margin": 0.05,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["decision"] == "MATCH"
    assert body["candidate_ref"] == "participant-1"
    assert body["score"] == pytest.approx(1.0, abs=1e-5)


def test_ambiguous_candidates_are_uncertain(client: TestClient) -> None:
    image = encode_image()
    enrollment = signed_request(client, "/v1/enroll", {"image_base64": image}).json()
    response = signed_request(
        client,
        "/v1/identify",
        {
            "image_base64": image,
            "candidates": [
                {"ref": "participant-1", "embedding": enrollment["embedding"]},
                {"ref": "participant-2", "embedding": enrollment["embedding"]},
            ],
            "threshold": 0.5,
            "margin": 0.05,
        },
    )
    assert response.status_code == 200
    assert response.json()["decision"] == "UNCERTAIN"


def test_unrelated_capture_does_not_match(client: TestClient) -> None:
    enrolled = signed_request(client, "/v1/enroll", {"image_base64": encode_image(512)}).json()
    response = signed_request(
        client,
        "/v1/identify",
        {
            "image_base64": encode_image(1024),
            "candidates": [{"ref": "participant-1", "embedding": enrolled["embedding"]}],
            "threshold": 0.99,
            "margin": 0.05,
        },
    )
    assert response.status_code == 200
    assert response.json()["decision"] == "NO_MATCH"


def test_tiny_capture_reports_no_face(client: TestClient) -> None:
    tiny = base64.b64encode(b"x" * 75).decode()
    response = signed_request(client, "/v1/enroll", {"image_base64": tiny})
    assert response.status_code == 422
    assert response.json()["code"] == "NO_FACE"


def test_invalid_base64_is_rejected(client: TestClient) -> None:
    response = signed_request(client, "/v1/enroll", {"image_base64": "!" * 120})
    assert response.status_code == 422
    assert response.json()["code"] == "INVALID_IMAGE"

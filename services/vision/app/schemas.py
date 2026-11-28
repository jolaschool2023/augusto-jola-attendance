"""Request and response models for the vision API."""

from __future__ import annotations

from pydantic import BaseModel, Field


class EnrollRequest(BaseModel):
    image_base64: str = Field(min_length=100, max_length=12_000_000)


class CandidateModel(BaseModel):
    ref: str = Field(min_length=1, max_length=128)
    embedding: list[float] = Field(min_length=32, max_length=4096)


class IdentifyRequest(BaseModel):
    image_base64: str = Field(min_length=100, max_length=12_000_000)
    candidates: list[CandidateModel] = Field(default_factory=list, max_length=5000)
    threshold: float = Field(default=0.45, ge=0.1, le=0.99)
    margin: float = Field(default=0.05, ge=0.0, le=0.5)


class EnrollResponse(BaseModel):
    embedding: list[float]
    quality: float
    algorithm: str
    algorithm_version: str


class IdentifyResponse(BaseModel):
    decision: str
    candidate_ref: str | None = None
    score: float | None = None
    second_best_score: float | None = None
    quality: float | None = None

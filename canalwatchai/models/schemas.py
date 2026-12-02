"""Pydantic request/response models for CanalWatchAI controllers."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class BankShiftForecastRequest(BaseModel):
    coordinates: list[list[float]] = Field(min_length=2, max_length=2)
    name: str = "Bank transect"


class ModelTrainRequest(BaseModel):
    region_id: str
    analysis_id: str | None = None


class SMSPreviewRequest(BaseModel):
    region_id: str
    template_id: Literal["screening_review", "bank_watch", "field_verification"] = "screening_review"
    language: Literal["bn", "en"] = "bn"
    zone_code: str | None = Field(default=None, max_length=80)
    custom_note: str | None = Field(default=None, max_length=240)


class SMSSendRequest(BaseModel):
    region_id: str
    to_number: str = Field(min_length=8, max_length=24)
    body: str = Field(min_length=1, max_length=640)

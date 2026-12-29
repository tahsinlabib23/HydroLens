"""MVC Controller: the chat assistant (canalwatchai/assistant.py)."""
from __future__ import annotations

from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from .. import assistant, rbac

router = APIRouter(prefix="/api/v1/assistant", tags=["assistant"])


class Turn(BaseModel):
    role: Literal["user", "model"]
    text: str = Field(max_length=6000)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=assistant.MAX_CHARS)
    history: list[Turn] = Field(default_factory=list, max_length=40)
    lang: Literal["en", "bn"] = "en"
    place_id: str = Field(default="", max_length=120)


@router.get("/status")
def status() -> dict[str, Any]:
    return {"enabled": assistant.enabled()}


@router.post("/chat")
def chat(payload: ChatRequest, request: Request, actor: dict[str, Any] = Depends(rbac.resolve_actor)) -> dict[str, Any]:
    if not payload.message.strip():
        raise HTTPException(422, "Write a question first.")
    try:
        if not assistant.enabled():
            raise assistant.AssistantError("not_configured", 503)
        assistant.take_turn(request.client.host if request.client else "unknown", rbac.is_official(actor))
        return assistant.chat(payload.message.strip(), [t.model_dump() for t in payload.history], payload.lang, payload.place_id)
    except assistant.AssistantError as exc:
        raise HTTPException(exc.status, exc.code) from exc

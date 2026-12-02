from __future__ import annotations

from typing import Any
from urllib.parse import urljoin

from . import settings
from .ivr_prompts import PROMPTS, TWILIO_AUDIO_SETTINGS


def configured() -> bool:
    return bool(settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN
                and settings.TWILIO_FROM_NUMBER and settings.TWILIO_ALLOWED_TO
                and settings.PUBLIC_BASE_URL.startswith("https://"))


def validate_webhook(url: str, form: dict[str, str], signature: str | None) -> bool:
    if not configured() or not signature:
        return False
    from twilio.request_validator import RequestValidator
    return RequestValidator(settings.TWILIO_AUTH_TOKEN).validate(url, form, signature)


def append_prompt(target: Any, prompt_id: str) -> None:
    text = PROMPTS[prompt_id]
    audio_url = getattr(settings, TWILIO_AUDIO_SETTINGS[prompt_id])
    if audio_url.startswith("https://"):
        target.play(audio_url)
    else:
        target.say(text, language="bn-IN")


def voice_xml(region: dict[str, Any], action_url: str) -> str:
    from twilio.twiml.voice_response import Gather, VoiceResponse
    response = VoiceResponse()
    append_prompt(response, "welcome")
    gather = Gather(num_digits=1, action=action_url, method="POST", timeout=8)
    append_prompt(gather, "main_menu")
    response.append(gather)
    append_prompt(response, "no_selection")
    return str(response)


def send_alert(to_number: str, region_id: str, region_label: str) -> dict[str, str]:
    if not configured():
        raise RuntimeError("Twilio is disabled until HTTPS webhook URL, account credentials, caller ID, and an allowlist are configured.")
    if to_number not in settings.TWILIO_ALLOWED_TO:
        raise PermissionError("Destination is not in TWILIO_ALLOWED_TO.")
    from twilio.rest import Client
    callback = urljoin(settings.PUBLIC_BASE_URL.rstrip("/") + "/", "api/v1/telephony/status")
    call = Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN).calls.create(
        to=to_number, from_=settings.TWILIO_FROM_NUMBER,
        url=urljoin(settings.PUBLIC_BASE_URL.rstrip("/") + "/", f"api/v1/telephony/voice/{region_id}"),
        status_callback=callback, status_callback_method="POST")
    return {"call_sid": call.sid, "status": call.status, "notice": f"Voice call initiated for {region_label}. Configure an HTTPS prompt for locally appropriate Bengali voice."}

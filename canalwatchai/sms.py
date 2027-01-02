"""Provider-ready SMS alert adapter and Bangla/English draft previewer."""
from __future__ import annotations

import math
import re
from typing import Any

import httpx

from . import settings

TEMPLATES: dict[str, dict[str, str]] = {
    "screening_review": {
        "bn": (
            "HydroLens প্রাথমিক পর্যবেক্ষণ ({region}): স্যাটেলাইট চিত্রে পরিবর্তনের "
            "সম্ভাব্য চিহ্ন পাওয়া গেছে{zone_part}। এটি চূড়ান্ত সতর্কতা নয়; অনুগ্রহ করে মাঠ পর্যায়ে যাচাই করুন।"
        ),
        "en": (
            "HydroLens preliminary screen ({region}): satellite comparison flagged "
            "candidate surface change{zone_part}. Not an official warning; please verify in the field."
        ),
    },
    "bank_watch": {
        "bn": (
            "HydroLens নদীতীর তথ্য ({region}): ঐতিহাসিক ও সাম্প্রতিক চিত্রে পাড়ের পরিবর্তন "
            "পর্যালোচনার জন্য চিহ্নিত হয়েছে{zone_part}। সরকারি সতর্কতার জন্য FFWC/BWDB দেখুন।"
        ),
        "en": (
            "HydroLens bankline notice ({region}): historical/recent imagery flagged for "
            "bank review{zone_part}. Check official FFWC/BWDB bulletins for flood warnings."
        ),
    },
    "field_verification": {
        "bn": (
            "HydroLens মাঠ যাচাই অনুরোধ ({region}): অনুগ্রহ করে সম্ভাব্য স্থানটি{zone_part} "
            "সরেজমিনে দেখে ছবি ও সময়সহ পর্যবেক্ষণ জমা দিন।"
        ),
        "en": (
            "HydroLens field-check request ({region}): please inspect the flagged site{zone_part} "
            "and submit a timestamped observation for review."
        ),
    },
}


def configured() -> bool:
    provider = settings.SMS_PROVIDER
    if not provider or not settings.SMS_ALLOWED_TO:
        return False
    if provider == "twilio":
        return bool(settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN and settings.SMS_SENDER_ID)
    if provider == "http_json":
        return bool(settings.SMS_API_URL.startswith("https://") and settings.SMS_API_KEY and settings.SMS_SENDER_ID)
    return False


def provider_status() -> dict[str, Any]:
    return {
        "name": "SMS gateway adapter",
        "status": "available" if configured() else "preview_only_needs_gateway_credentials",
        "configured": configured(),
        "provider": settings.SMS_PROVIDER or "unconfigured",
        "allowlisted_destinations": len(settings.SMS_ALLOWED_TO),
        "sender_id_configured": bool(settings.SMS_SENDER_ID),
        "notice": (
            "Provider-ready SMS adapter is configured for allowlisted destinations only."
            if configured()
            else "Bangla/English SMS draft preview works locally. Live SMS dispatch stays disabled until SMS_PROVIDER, gateway credentials, SMS_SENDER_ID, and SMS_ALLOWED_TO are configured in .env."
        ),
    }


def _sms_segments(text: str) -> tuple[str, int]:
    is_ascii = all(ord(ch) < 128 for ch in text)
    encoding = "GSM-7/ASCII" if is_ascii else "UCS-2 (Unicode/Bangla)"
    single_limit = 160 if is_ascii else 70
    multi_limit = 153 if is_ascii else 67
    if len(text) <= single_limit:
        return encoding, 1
    return encoding, math.ceil(len(text) / multi_limit)


def render_preview(
    region_label: str,
    region_label_bn: str | None = None,
    *,
    template_id: str = "screening_review",
    language: str = "bn",
    zone_code: str | None = None,
    custom_note: str | None = None,
) -> dict[str, Any]:
    tmpl = TEMPLATES.get(template_id, TEMPLATES["screening_review"])
    lang = "en" if language == "en" else "bn"
    zone_clean = (zone_code or "").strip()
    zone_part = f" ({zone_clean})" if zone_clean else ""
    if lang == "bn":
        region = region_label_bn or region_label
    else:  # one "·" or long dash would turn the whole English SMS into Unicode, which costs about twice as many parts
        region = re.sub(r"[·–—]", "-", region_label)
    body = tmpl[lang].format(region=region, zone_part=zone_part)
    note_clean = (custom_note or "").strip()
    if note_clean:
        body = f"{body} {note_clean}"
    encoding, segments = _sms_segments(body)
    return {
        "template_id": template_id if template_id in TEMPLATES else "screening_review",
        "language": lang,
        "body": body,
        "character_count": len(body),
        "encoding": encoding,
        "estimated_segments": segments,
        "live_dispatch_configured": configured(),
        "notice": "Preview draft only. Does not transmit an SMS and is not an official FFWC/BMD warning.",
    }


def send_sms(to_number: str, body: str) -> dict[str, Any]:
    if not configured():
        raise RuntimeError(
            "SMS gateway is disabled until SMS_PROVIDER, credentials, SMS_SENDER_ID, and SMS_ALLOWED_TO are set in .env."
        )
    if to_number not in settings.SMS_ALLOWED_TO:
        raise PermissionError("Destination number is not in SMS_ALLOWED_TO.")
    cleaned = body.strip()
    if not cleaned or len(cleaned) > 640:
        raise ValueError("SMS body must be between 1 and 640 characters.")

    if settings.SMS_PROVIDER == "twilio":
        from twilio.rest import Client
        message = Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN).messages.create(
            to=to_number,
            from_=settings.SMS_SENDER_ID,
            body=cleaned,
        )
        return {
            "provider": "twilio",
            "message_id": message.sid,
            "status": message.status,
            "to": to_number,
        }

    if settings.SMS_PROVIDER == "http_json":
        headers = {
            "Authorization": f"Bearer {settings.SMS_API_KEY}",
            "Content-Type": "application/json",
        }
        payload = {
            "sender_id": settings.SMS_SENDER_ID,
            "to": to_number,
            "message": cleaned,
        }
        response = httpx.post(settings.SMS_API_URL, json=payload, headers=headers, timeout=15.0)
        response.raise_for_status()
        data = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
        return {
            "provider": "http_json",
            "status": str(data.get("status") or "accepted"),
            "message_id": str(data.get("id") or data.get("message_id") or ""),
            "to": to_number,
        }

    raise RuntimeError(f"Unsupported SMS_PROVIDER: {settings.SMS_PROVIDER}")

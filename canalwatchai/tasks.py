from __future__ import annotations

import logging
import os

from celery import Celery

from . import settings
from .analysis import run_analysis_and_persist
from .database import update_job


logger = logging.getLogger("canalwatchai.worker")
broker = settings.CELERY_BROKER_URL or "redis://127.0.0.1:6379/0"
celery_app = Celery("canalwatchai", broker=broker, backend=os.getenv("CELERY_RESULT_BACKEND") or broker)
celery_app.conf.update(task_acks_late=True, worker_prefetch_multiplier=1,
                       task_track_started=True, task_serializer="json", result_serializer="json",
                       accept_content=["json"], timezone="Asia/Dhaka", enable_utc=True)


@celery_app.task(name="canalwatchai.run_analysis", acks_late=True)
def run_analysis_task(job_id: str, analysis_id: str, request_data: dict, region: dict) -> dict:
    update_job(job_id, state="running", progress=8, message="Reading selected satellite scenes")
    try:
        outcome = run_analysis_and_persist(analysis_id, region["id"], region, request_data)
        update_job(job_id, state="complete", progress=100,
                   message="Screening complete; results need field review",
                   result={"analysis_id": analysis_id, "summary": outcome["result"].get("metrics", {})})
        return {"analysis_id": analysis_id, "state": "complete"}
    except Exception as exc:
        logger.exception("Analysis job %s failed", job_id)
        update_job(job_id, state="failed", progress=100, message="Analysis failed",
                   error=f"{type(exc).__name__}: {str(exc)[:1200]}")
        raise

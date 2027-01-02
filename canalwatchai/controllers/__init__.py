"""MVC Controllers registry for CanalWatchAI."""
from __future__ import annotations

from fastapi import FastAPI

from . import (
    areas_controller,
    assistant_controller,
    auth_controller,
    basemap_controller,
    feeds_controller,
    forecast_controller,
    intelligence_controller,
    media_controller,
    ml_controller,
    open_data_controller,
    ops_controller,
    pages_controller,
    telephony_controller,
)


def register_controllers(app: FastAPI) -> None:
    app.include_router(areas_controller.router)
    app.include_router(assistant_controller.router)
    app.include_router(auth_controller.router)
    app.include_router(basemap_controller.router)
    app.include_router(feeds_controller.router)
    app.include_router(forecast_controller.router)
    app.include_router(intelligence_controller.router)
    app.include_router(media_controller.router)
    app.include_router(ml_controller.router)
    app.include_router(open_data_controller.router)
    app.include_router(ops_controller.router)
    app.include_router(telephony_controller.router)
    app.include_router(pages_controller.router)

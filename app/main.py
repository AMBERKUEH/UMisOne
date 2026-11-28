import logging
import sqlite3
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException
from starlette.middleware.cors import CORSMiddleware
from starlette.responses import FileResponse
from starlette.staticfiles import StaticFiles

from .auth_routes import router as auth_router
from .concierge import router as concierge_router
from .config import ROOT, cors_origins
from .social import router as social_router
from .db import check_schema, db
from .middleware import ApiBoundary
from .rental_routes import router as rental_router
from .trip_routes import router as trip_router

log = logging.getLogger("trip_planner")


@asynccontextmanager
async def lifespan(app):
    check_schema()
    yield


def create_app():
    api = FastAPI(title="SIXT Trip Planner", version="1.0.0", lifespan=lifespan,
                  docs_url=None, redoc_url=None)
    api.add_middleware(CORSMiddleware, allow_origins=cors_origins(), allow_credentials=False,
                       allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
                       allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
                       expose_headers=["X-Request-ID", "Retry-After"])
    api.add_middleware(ApiBoundary)
    for router in (auth_router, trip_router, rental_router, concierge_router, social_router):
        api.include_router(router)

    api.mount("/assets", StaticFiles(directory=ROOT / "web"), name="web-assets")

    @api.get("/", include_in_schema=False)
    def home():
        return FileResponse(ROOT / "web" / "original.html")

    @api.get("/application", include_in_schema=False)
    def application():
        return FileResponse(ROOT / "web" / "index.html")

    @api.exception_handler(HTTPException)
    async def expected(request, exc):
        return JSONResponse({"detail": exc.detail, "request_id": request.state.request_id},
                            status_code=exc.status_code, headers=exc.headers)

    @api.exception_handler(RequestValidationError)
    async def invalid(request, exc):
        fields = [{"field": ".".join(map(str, err["loc"])), "code": err["type"]} for err in exc.errors()]
        return JSONResponse({"detail": "Invalid request", "fields": fields, "request_id": request.state.request_id},
                            status_code=422)

    @api.exception_handler(sqlite3.IntegrityError)
    async def conflict(request, exc):
        return JSONResponse({"detail": "Operation conflicts with stored data", "request_id": request.state.request_id},
                            status_code=409)

    @api.exception_handler(sqlite3.OperationalError)
    async def unavailable(request, exc):
        log.error("Database operation failed request_id=%s error=%s", request.state.request_id,
                  getattr(exc, "sqlite_errorname", type(exc).__name__))
        return JSONResponse({"detail": "Database operation unavailable", "request_id": request.state.request_id},
                            status_code=503, headers={"Retry-After": "5"})

    @api.exception_handler(Exception)
    async def unexpected(request: Request, exc):
        # Provider exceptions can contain request payloads; keep them out of logs.
        request_id = getattr(request.state, "request_id", "unavailable")
        log.error("Request failed request_id=%s exception_type=%s", request_id, type(exc).__name__)
        return JSONResponse({"detail": "Internal server error", "request_id": request_id}, status_code=500,
                            headers={"X-Request-ID": request_id, "Cache-Control": "no-store",
                                     "X-Content-Type-Options": "nosniff"})

    @api.get("/health", tags=["operations"])
    def health():
        with db() as conn:
            latest = conn.execute("SELECT filename FROM schema_migrations ORDER BY filename DESC LIMIT 1").fetchone()
        return {"database": "ready", "migration": latest["filename"]}

    return api


app = create_app()

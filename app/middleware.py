import hashlib
import logging
import sqlite3
import time
from uuid import uuid4

from fastapi.concurrency import run_in_threadpool
from sqlalchemy import Integer, String, delete
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse

from .config import cors_origins, positive_int
from .db import engine

log = logging.getLogger("trip_planner")
MAX_BODY = 65536


class Base(DeclarativeBase):
    pass


class RateWindow(Base):
    __tablename__ = "rate_windows"
    bucket: Mapped[str] = mapped_column(String, primary_key=True)
    window: Mapped[int] = mapped_column(Integer, primary_key=True)
    hits: Mapped[int] = mapped_column(Integer, nullable=False)


def rate_limit(ip: str, path: str, method: str) -> int:
    now = int(time.time())
    window = now // 60
    fingerprint = hashlib.sha256(ip.encode()).hexdigest()
    buckets = [(f"api/{fingerprint}", positive_int("REQUESTS_PER_MINUTE", 120))]
    if path.startswith("/auth/"):
        buckets.append((f"auth/{fingerprint}", positive_int("AUTH_REQUESTS_PER_MINUTE", 12)))
    if method == "POST" and path.rstrip("/").endswith("/messages"):
        buckets.append((f"llm/{fingerprint}", positive_int("PLANNER_REQUESTS_PER_MINUTE", 8)))
    with Session(engine()) as session, session.begin():
        # DBAPI is explicitly in autocommit mode; acquire the writer once for all counters.
        session.connection().exec_driver_sql("BEGIN IMMEDIATE")
        session.execute(delete(RateWindow).where(RateWindow.window < window - 1))
        for bucket, limit in buckets:
            statement = insert(RateWindow).values(bucket=bucket, window=window, hits=1)
            statement = statement.on_conflict_do_update(index_elements=["bucket", "window"],
                set_={"hits": RateWindow.hits + 1}, where=RateWindow.hits < limit).returning(RateWindow.hits)
            if session.execute(statement).scalar_one_or_none() is None:
                return 60 - now % 60
    return 0


class ApiBoundary:
    def __init__(self, app):
        self.app = app
        self.origins = frozenset(cors_origins())

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        request_id = uuid4().hex
        scope.setdefault("state", {})["request_id"] = request_id

        async def secured_send(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = request_id
                headers["X-Content-Type-Options"] = "nosniff"
                headers["X-Frame-Options"] = "DENY"
                headers["Referrer-Policy"] = "no-referrer"
                headers["Cache-Control"] = "no-store"
                headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
                headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'"
                if scope["path"] in ("/", "/application") or scope["path"].startswith("/assets/"):
                    headers["Content-Security-Policy"] = (
                        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                        "img-src 'self' data: blob: https:; connect-src 'self'; "
                        "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
                    )
                if scope.get("scheme") == "https":
                    headers["Strict-Transport-Security"] = "max-age=31536000"
                if scope["path"] in ("/", "/assets/original.html"):
                    headers["Content-Security-Policy"] = (
                        "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' "
                        "https://cdn.tailwindcss.com https://cdnjs.cloudflare.com https://cdn.jsdelivr.net; "
                        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
                        "font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https:; "
                        "connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
                    )
            await send(message)

        async def reject(status, detail, headers=None):
            result = JSONResponse({"detail": detail, "request_id": request_id}, status_code=status, headers=headers)
            origin = Headers(scope=scope).get("origin")
            if origin in self.origins:
                result.headers["Access-Control-Allow-Origin"] = origin
                result.headers["Access-Control-Expose-Headers"] = "X-Request-ID, Retry-After"
                result.headers["Vary"] = "Origin"
            await result(scope, receive, secured_send)

        try:
            retry = await run_in_threadpool(rate_limit, (scope.get("client") or ("local",))[0],
                                            scope["path"], scope["method"])
        except (sqlite3.Error, SQLAlchemyError):
            log.error("Database unavailable request_id=%s", request_id)
            return await reject(503, "Database unavailable", {"Retry-After": "5"})
        if retry:
            return await reject(429, "Request limit reached", {"Retry-After": str(retry)})
        raw_length = Headers(scope=scope).get("content-length")
        if raw_length and (not raw_length.isascii() or not raw_length.isdigit() or len(raw_length) > 12):
            return await reject(400, "Invalid Content-Length")
        if raw_length and int(raw_length) > MAX_BODY:
            return await reject(413, "Request body exceeds 64 KiB")
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body.extend(message.get("body", b""))
            if len(body) > MAX_BODY:
                return await reject(413, "Request body exceeds 64 KiB")
            if not message.get("more_body", False):
                break
        available = True

        async def replay():
            nonlocal available
            if available:
                available = False
                return {"type": "http.request", "body": bytes(body), "more_body": False}
            return await receive()

        await self.app(scope, replay, secured_send)

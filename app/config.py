import os
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")


def database_path() -> Path:
    return (ROOT / os.getenv("DATABASE_PATH", "data/trips.sqlite3")).resolve()


def positive_int(name: str, default: int) -> int:
    value = int(os.getenv(name, str(default)))
    if value < 1:
        raise ValueError(f"{name} must be a positive integer")
    return value


def cors_origins() -> list[str]:
    origins = [v.strip() for v in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if v.strip()]
    for origin in origins:
        if origin == "null":
            continue
        url = urlsplit(origin)
        if url.scheme not in {"https", "http"} or not url.hostname or url.path or url.query or url.fragment or url.username or url.password:
            raise ValueError("CORS_ORIGINS must contain explicit HTTP(S) origins without paths")
    return origins

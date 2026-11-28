import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "test.sqlite3"))
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:5173")
    monkeypatch.setenv("REQUESTS_PER_MINUTE", "1000")
    monkeypatch.setenv("AUTH_REQUESTS_PER_MINUTE", "500")
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    from app.db import migrate
    from app.main import create_app

    migrate()
    with TestClient(create_app()) as test_client:
        yield test_client

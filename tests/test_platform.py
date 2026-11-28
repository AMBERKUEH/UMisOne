from concurrent.futures import ThreadPoolExecutor

from app.db import db, migrate


def test_migration_is_repeatable(client):
    with ThreadPoolExecutor(max_workers=2) as executor:
        list(executor.map(lambda _: migrate(), range(2)))
    with db() as conn:
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
        assert conn.execute("SELECT count(*) FROM schema_migrations").fetchone()[0] >= 4


def test_concurrent_first_migration(tmp_path, monkeypatch):
    for attempt in range(4):
        monkeypatch.setenv("DATABASE_PATH", str(tmp_path / f"fresh-{attempt}.sqlite3"))
        with ThreadPoolExecutor(max_workers=4) as executor:
            list(executor.map(lambda _: migrate(), range(4)))
        with db() as conn:
            assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


def test_health_and_request_metadata(client):
    result = client.get("/health")
    assert result.status_code == 200
    assert result.json()["database"] == "ready"
    assert result.headers["x-content-type-options"] == "nosniff"
    assert result.headers["x-request-id"]
    with db() as conn:
        assert conn.execute("SELECT SUM(hits) FROM rate_windows").fetchone()[0] > 0


def test_origin_and_size(client):
    allowed = client.options("/trips", headers={"Origin": "http://localhost:5173",
                              "Access-Control-Request-Method": "POST"})
    assert allowed.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert allowed.headers["x-request-id"]
    denied = client.get("/health", headers={"Origin": "https://untrusted.invalid"})
    assert "access-control-allow-origin" not in denied.headers
    response = client.post("/auth/login", content=b"x" * 70000, headers={"Origin": "http://localhost:5173"})
    assert response.status_code == 413
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_throttling(client, monkeypatch):
    monkeypatch.setenv("REQUESTS_PER_MINUTE", "2")
    assert client.get("/health").status_code == 200
    assert client.get("/health").status_code == 200
    result = client.get("/health")
    assert result.status_code == 429
    assert int(result.headers["retry-after"]) > 0

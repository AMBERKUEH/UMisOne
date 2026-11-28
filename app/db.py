"""Connection lifecycle and checksum-verified, transactional SQL migrations."""
import hashlib
import sqlite3
import time
from contextlib import contextmanager
from functools import lru_cache
from pathlib import Path

from sqlalchemy import URL, create_engine, event
from sqlalchemy.pool import NullPool

from .config import ROOT, database_path


@lru_cache(maxsize=8)
def _engine(path: Path):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    engine = create_engine(URL.create("sqlite+pysqlite", database=str(path)), poolclass=NullPool,
                           connect_args={"timeout": 5, "check_same_thread": False, "isolation_level": None})

    @event.listens_for(engine, "connect")
    def initialize(conn, _):
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA synchronous=FULL")
        conn.execute("PRAGMA busy_timeout=5000")

    return engine


def engine():
    return _engine(database_path())


@contextmanager
def db(write: bool = False):
    handle = engine().raw_connection()
    conn = handle.driver_connection
    try:
        conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield conn
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        handle.close()


def migration_sources():
    for path in sorted((ROOT / "migrations").glob("*.sql")):
        # Ignore checkout line-ending differences when hashing SQL source.
        sql = path.read_text(encoding="utf-8-sig")
        yield path.name, hashlib.sha256(sql.encode()).hexdigest(), sql


def migrate():
    handle = engine().raw_connection()
    try:
        # SQLite can bypass busy_timeout for journal mode changes on a fresh
        # database. Competing migration processes must finish this negotiation.
        deadline = time.monotonic() + 5
        while True:
            try:
                handle.driver_connection.execute("PRAGMA journal_mode=WAL").fetchone()
                break
            except sqlite3.OperationalError as exc:
                if (getattr(exc, "sqlite_errorcode", 0) & 255) not in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED) or time.monotonic() >= deadline:
                    raise
                time.sleep(0.05)
    finally:
        handle.close()
    with db(write=True) as conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS schema_migrations(
            filename TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)""")
        sources = list(migration_sources())
        known = {name: checksum for name, checksum, _ in sources}
        for row in conn.execute("SELECT * FROM schema_migrations"):
            if known.get(row["filename"]) != row["checksum"]:
                raise RuntimeError(f"Applied migration missing or modified: {row['filename']}")
        for filename, checksum, sql in sources:
            if conn.execute("SELECT 1 FROM schema_migrations WHERE filename=?", (filename,)).fetchone():
                continue
            statement = ""
            for ch in sql:
                statement += ch
                if ch == ";" and sqlite3.complete_statement(statement):
                    conn.execute(statement)
                    statement = ""
            if statement.strip():
                conn.execute(statement)
            conn.execute("INSERT INTO schema_migrations(filename,checksum) VALUES(?,?)", (filename, checksum))


def check_schema():
    expected = {name: checksum for name, checksum, _ in migration_sources()}
    with db() as conn:
        actual = dict(conn.execute("SELECT filename,checksum FROM schema_migrations").fetchall())
    if not expected or actual != expected:
        raise RuntimeError("Run python -m app.db to apply pending migrations")


if __name__ == "__main__":
    migrate()
    check_schema()
    print(f"Schema ready: {database_path()}")

"""Database-backed bearer sessions, password verification and first-admin setup."""

import argparse
import getpass
import hashlib
import hmac
import secrets
import sqlite3
import time
import jwt
from threading import BoundedSemaphore
from uuid import uuid4

from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import EmailStr, TypeAdapter

from app.db import db

ACCESS_SECONDS = 15 * 60
SESSION_SECONDS = 30 * 24 * 60 * 60
USER_FIELDS = "id, email, name, role, created_at"
bearer_auth = HTTPBearer(auto_error=False)
_SCRYPT_N = 2**15
_SCRYPT_R = 8
_SCRYPT_P = 3
# Each derivation uses about 32 MiB. Bound aggregate work per server process.
_password_slots = BoundedSemaphore(2)


def _derive(password: str, salt: bytes) -> bytes:
    try:
        password_bytes = password.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise HTTPException(422, "Password contains invalid Unicode") from exc
    if not _password_slots.acquire(timeout=1):
        raise HTTPException(503, "Password verification is busy", headers={"Retry-After": "1"})
    try:
        return hashlib.scrypt(password_bytes, salt=salt, n=_SCRYPT_N, r=_SCRYPT_R,
                              p=_SCRYPT_P, dklen=32, maxmem=64 * 1024 * 1024)
    finally:
        _password_slots.release()


def hash_password(password: str) -> str:
    if not 12 <= len(password) <= 128:
        raise ValueError("Password length must be between 12 and 128 characters")
    salt = secrets.token_bytes(16)
    digest = _derive(password, salt)
    return f"scrypt$1${salt.hex()}${digest.hex()}"


def _verify(password: str, stored: str | None) -> bool:
    # Unknown addresses incur the same expensive password check.
    salt, expected = bytes(16), bytes(32)
    if stored:
        algorithm, version, salt_hex, digest_hex = stored.split("$")
        if (algorithm, version) != ("scrypt", "1"):
            return False
        salt, expected = bytes.fromhex(salt_hex), bytes.fromhex(digest_hex)
    return hmac.compare_digest(_derive(password, salt), expected) and stored is not None


def unauthorized(detail: str = "Invalid or expired credentials") -> HTTPException:
    return HTTPException(401, detail, headers={"WWW-Authenticate": "Bearer"})


def load_user(conn: sqlite3.Connection, user_id: str) -> dict:
    row = conn.execute(f"SELECT {USER_FIELDS} FROM users WHERE id = ?", (user_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "User not found")
    return dict(row)


def insert_user(conn: sqlite3.Connection, email: str, password_hash: str,
                name: str | None, role: str) -> dict:
    user_id = str(uuid4())
    try:
        conn.execute(
            "INSERT INTO users (id, email, password_hash, name, role, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (user_id, email.casefold(), password_hash, name, role, int(time.time())),
        )
    except sqlite3.IntegrityError as exc:
        if exc.sqlite_errorname != "SQLITE_CONSTRAINT_UNIQUE":
            raise
        raise HTTPException(409, "Email address already registered") from exc
    return load_user(conn, user_id)


def _digest(raw: str) -> str:
    if not raw.isascii():
        raise unauthorized()
    return hashlib.sha256(raw.encode("ascii")).hexdigest()


def _issue_pair(conn: sqlite3.Connection, session_id: str, user_id: str, now: int,
                refresh_until: int, *, create: bool) -> dict:
    refresh = secrets.token_urlsafe(48)
    access_until = min(refresh_until, now + ACCESS_SECONDS)
    key = conn.execute("SELECT secret FROM jwt_signer WHERE id=1").fetchone()[0]
    access = jwt.encode({"sub": user_id, "sid": session_id, "iat": now, "exp": access_until,
                         "iss": "sixt-trip-planner", "aud": "trip-web", "jti": str(uuid4())},
                        key, algorithm="HS256")
    if create:
        conn.execute(
            "INSERT INTO auth_sessions (id, user_id, access_digest, access_until, refresh_until) "
            "VALUES (?, ?, ?, ?, ?)", (session_id, user_id, _digest(access), access_until, refresh_until),
        )
    else:
        conn.execute("UPDATE auth_sessions SET access_digest = ?, access_until = ? WHERE id = ?",
                     (_digest(access), access_until, session_id))
    conn.execute("INSERT INTO refresh_tokens (digest, session_id) VALUES (?, ?)", (_digest(refresh), session_id))
    return {"access_token": access, "refresh_token": refresh, "token_type": "bearer", "expires_in": access_until - now}


def login(email: str, password: str) -> dict:
    with db() as conn:
        user = conn.execute("SELECT id, password_hash FROM users WHERE email = ?", (email.casefold(),)).fetchone()
    if not _verify(password, user["password_hash"] if user else None):
        raise unauthorized("Invalid email or password")
    with db(write=True) as conn:
        # A simultaneous password reset must invalidate this credential exchange.
        valid = conn.execute("SELECT 1 FROM users WHERE id = ? AND password_hash = ?",
                             (user["id"], user["password_hash"])).fetchone()
        if not valid:
            raise unauthorized()
        now = int(time.time())
        conn.execute("DELETE FROM auth_sessions WHERE refresh_until <= ?", (now,))
        return _issue_pair(conn, str(uuid4()), user["id"], now, now + SESSION_SECONDS, create=True)


def refresh_session(raw_refresh: str) -> dict:
    digest = _digest(raw_refresh)
    with db(write=True) as conn:
        now = int(time.time())
        session = conn.execute(
            "SELECT s.*, t.used_at FROM refresh_tokens t JOIN auth_sessions s ON s.id = t.session_id "
            "WHERE t.digest = ? AND s.revoked_at IS NULL AND s.refresh_until > ?", (digest, now),
        ).fetchone()
        if session is None:
            raise unauthorized()
        if session["used_at"] is None:
            conn.execute("UPDATE refresh_tokens SET used_at = ? WHERE digest = ?", (now, digest))
            return _issue_pair(conn, session["id"], session["user_id"], now, session["refresh_until"], create=False)
        conn.execute("UPDATE auth_sessions SET revoked_at = ? WHERE id = ?", (now, session["id"]))
    # Raise after commit so a replay permanently revokes the whole session.
    raise unauthorized()


def current_user(credentials: HTTPAuthorizationCredentials | None = Depends(bearer_auth)) -> dict:
    if not credentials:
        raise unauthorized()
    with db() as conn:
        # Existing opaque access tokens remain valid only until their original DB expiry.
        if "." in credentials.credentials:
            try:
                key = conn.execute("SELECT secret FROM jwt_signer WHERE id=1").fetchone()[0]
                claims = jwt.decode(credentials.credentials, key, algorithms=["HS256"],
                                    issuer="sixt-trip-planner", audience="trip-web",
                                    options={"require": ["exp", "iat", "sid", "sub", "jti"]})
            except jwt.InvalidTokenError as exc:
                raise unauthorized() from exc
        else:
            claims = None
        user = conn.execute(
            "SELECT u.id, u.email, u.name, u.role, u.created_at, s.id AS session_id "
            "FROM auth_sessions s JOIN users u ON s.user_id = u.id "
            "WHERE s.access_digest = ? AND s.revoked_at IS NULL AND s.access_until > ?",
            (_digest(credentials.credentials), int(time.time())),
        ).fetchone()
    if user is None or (claims and (claims["sub"] != user["id"] or claims["sid"] != user["session_id"])):
        raise unauthorized()
    return dict(user)


def require_admin(user: dict = Depends(current_user)) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Administrator role required")
    return user


def _check_scope(actor: dict, target_id: str) -> None:
    if actor["id"] != target_id and actor["role"] != "admin":
        raise HTTPException(403, "Access denied")


def _active_actor(conn: sqlite3.Connection, actor: dict) -> dict:
    # Recheck the session while holding the write lock before privileged changes.
    row = conn.execute(
        "SELECT u.id, u.role FROM users u JOIN auth_sessions s ON u.id = s.user_id "
        "WHERE s.id = ? AND s.revoked_at IS NULL AND s.access_until > ?",
        (actor["session_id"], int(time.time())),
    ).fetchone()
    if row is None:
        raise unauthorized()
    return dict(row)


def _protect_last_admin(conn: sqlite3.Connection, user: dict) -> None:
    if user["role"] == "admin" and not conn.execute(
        "SELECT 1 FROM users WHERE role = 'admin' AND id <> ? LIMIT 1", (user["id"],)
    ).fetchone():
        raise HTTPException(409, "At least one administrator must remain")


def register(email: str, password: str, name: str | None) -> dict:
    encoded = hash_password(password)
    with db(write=True) as conn:
        return insert_user(conn, email, encoded, name, "user")


def logout(actor: dict) -> None:
    with db(write=True) as conn:
        conn.execute("UPDATE auth_sessions SET revoked_at = ? WHERE id = ?", (int(time.time()), actor["session_id"]))


def list_users(limit: int, offset: int) -> list[dict]:
    with db() as conn:
        return [dict(row) for row in conn.execute(
            f"SELECT {USER_FIELDS} FROM users ORDER BY created_at, id LIMIT ? OFFSET ?", (limit, offset)
        )]


def create_user(email: str, password: str, name: str | None, role: str, actor: dict) -> dict:
    encoded = hash_password(password)
    with db(write=True) as conn:
        require_admin(_active_actor(conn, actor))
        return insert_user(conn, email, encoded, name, role)


def get_user(user_id: str, actor: dict) -> dict:
    _check_scope(actor, user_id)
    with db() as conn:
        return load_user(conn, user_id)


def update_user(user_id: str, changes: dict, actor: dict) -> dict:
    _check_scope(actor, user_id)
    if changes.keys() - {"role", "email", "name", "password"}:
        raise HTTPException(422, "Unsupported user field")
    if not changes or any(value is None for key, value in changes.items() if key != "name"):
        raise HTTPException(422, "Supply at least one change. Only name may be null.")
    if "email" in changes:
        changes["email"] = str(changes["email"]).casefold()
    if "password" in changes:
        changes["password_hash"] = hash_password(changes.pop("password"))
    with db(write=True) as conn:
        actor = _active_actor(conn, actor)
        _check_scope(actor, user_id)
        target = load_user(conn, user_id)
        if "role" in changes:
            require_admin(actor)
            if changes["role"] != "admin":
                _protect_last_admin(conn, target)
        # Every column name is validated against the field allowlist above.
        assignments = ", ".join(f"{column} = ?" for column in changes)
        try:
            conn.execute(f"UPDATE users SET {assignments} WHERE id = ?", (*changes.values(), user_id))
        except sqlite3.IntegrityError as exc:
            if exc.sqlite_errorname != "SQLITE_CONSTRAINT_UNIQUE":
                raise
            raise HTTPException(409, "Email address already registered") from exc
        if {"role", "password_hash", "email"}.intersection(changes):
            conn.execute("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ?", (int(time.time()), user_id))
        return load_user(conn, user_id)


def delete_user(user_id: str, actor: dict) -> None:
    with db(write=True) as conn:
        _check_scope(_active_actor(conn, actor), user_id)
        _protect_last_admin(conn, load_user(conn, user_id))
        try:
            conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        except sqlite3.IntegrityError as exc:
            raise HTTPException(409, "This user has linked records") from exc


def bootstrap_admin(email: str, password: str, name: str | None = None) -> dict:
    email = str(TypeAdapter(EmailStr).validate_python(email))
    encoded = hash_password(password)
    with db(write=True) as conn:
        if conn.execute("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1").fetchone():
            raise ValueError("An administrator already exists")
        return insert_user(conn, email, encoded, name, "admin")


def main() -> None:
    parser = argparse.ArgumentParser(description="Create the first administrator in a migrated database")
    parser.add_argument("--email", required=True)
    args = parser.parse_args()
    password = getpass.getpass("Administrator password (12-128 characters): ")
    if password != getpass.getpass("Confirm password: "):
        parser.exit(1, "Passwords differ.\n")
    try:
        user = bootstrap_admin(args.email, password)
    except (ValueError, HTTPException) as exc:
        parser.exit(1, f"{exc}\n")
    print(f"Created administrator {user['email']}")


if __name__ == "__main__":
    main()

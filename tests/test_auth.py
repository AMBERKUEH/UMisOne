import hashlib

import pytest

from app.auth import bootstrap_admin
from app.db import db


def credentials(email="person@example.org"):
    return {"email": email, "password": "correct horse on a Sunday"}


def bearer(tokens):
    return {"Authorization": "Bearer " + tokens["access_token"]}


def test_register_login_and_revoke(client):
    account = credentials()
    assert client.post("/auth/register", json={**account, "role": "admin"}).status_code == 422
    created = client.post("/auth/register", json=account)
    assert created.status_code == 201
    user = created.json()
    assert user["role"] == "user"
    assert "password_hash" not in user
    assert client.post("/auth/register", json={**account, "email": account["email"].upper()}).status_code == 409
    assert client.post("/auth/login", json={**account, "password": "incorrect"}).status_code == 401
    tokens = client.post("/auth/login", json=account).json()
    assert client.get("/users/me", headers=bearer(tokens)).json()["id"] == user["id"]
    with db() as conn:
        stored = conn.execute("SELECT password_hash FROM users WHERE id = ?", (user["id"],)).fetchone()[0]
        session = conn.execute("SELECT access_digest FROM auth_sessions WHERE user_id = ?", (user["id"],)).fetchone()
    assert stored.startswith("scrypt$") and account["password"] not in stored
    assert session[0] == hashlib.sha256(tokens["access_token"].encode()).hexdigest()
    assert client.post("/auth/logout", headers=bearer(tokens)).status_code == 204
    assert client.get("/users/me", headers=bearer(tokens)).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]}).status_code == 401


def test_refresh_rotation_and_replay_revokes_only_affected_session(client):
    account = credentials()
    client.post("/auth/register", json=account)
    first = client.post("/auth/login", json=account).json()
    second = client.post("/auth/login", json=account).json()
    payload = {"refresh_token": first["refresh_token"]}
    renewed = client.post("/auth/refresh", json=payload).json()
    assert renewed["refresh_token"] != first["refresh_token"]
    assert client.get("/users/me", headers=bearer(renewed)).status_code == 200
    assert client.post("/auth/refresh", json=payload).status_code == 401
    assert client.get("/users/me", headers=bearer(renewed)).status_code == 401
    assert client.post("/auth/refresh", json={"refresh_token": renewed["refresh_token"]}).status_code == 401
    assert client.get("/users/me", headers=bearer(second)).status_code == 200


def test_expired_access_can_refresh_until_session_deadline(client):
    account = credentials()
    client.post("/auth/register", json=account)
    first = client.post("/auth/login", json=account).json()
    with db(write=True) as conn:
        conn.execute("UPDATE auth_sessions SET access_until = 0")
    assert client.get("/users/me", headers=bearer(first)).status_code == 401
    renewed = client.post("/auth/refresh", json={"refresh_token": first["refresh_token"]}).json()
    with db(write=True) as conn:
        conn.execute("UPDATE auth_sessions SET access_until = 0, refresh_until = 0")
    assert client.post("/auth/refresh", json={"refresh_token": renewed["refresh_token"]}).status_code == 401


def test_user_crud_role_boundaries_and_password_reset(client):
    admin = credentials("admin@example.org")
    root = bootstrap_admin(**admin)
    with pytest.raises(ValueError, match="already exists"):
        bootstrap_admin(**credentials("second@example.org"))
    admin_headers = bearer(client.post("/auth/login", json=admin).json())
    assert client.get("/users").status_code == 401
    assert client.get("/users", headers=admin_headers).json() == [root]
    account = credentials()
    created = client.post("/users", json={**account, "name": "River"}, headers=admin_headers)
    assert created.status_code == 201
    uid = created.json()["id"]
    user_headers = bearer(client.post("/auth/login", json=account).json())
    assert client.get("/users", headers=user_headers).status_code == 403
    assert client.get("/users/" + root["id"], headers=user_headers).status_code == 403
    assert client.patch("/users/" + uid, json={"role": "admin"}, headers=user_headers).status_code == 403
    assert client.patch("/users/" + uid, json={"name": "Lake"}, headers=user_headers).json()["name"] == "Lake"
    assert client.get("/users/" + uid, headers=admin_headers).json()["name"] == "Lake"
    assert client.delete("/users/" + root["id"], headers=admin_headers).status_code == 409
    assert client.patch("/users/" + root["id"], json={"role": "user"}, headers=admin_headers).status_code == 409
    assert client.patch("/users/" + uid, json={"password": "another strong password"}, headers=admin_headers).status_code == 200
    assert client.get("/users/me", headers=user_headers).status_code == 401
    assert client.post("/auth/login", json=account).status_code == 401
    assert client.delete("/users/" + uid, headers=admin_headers).status_code == 204
    assert client.get("/users/" + uid, headers=admin_headers).status_code == 404

from uuid import uuid4

import jwt


def test_app_entrypoint_and_asset_isolation(client):
    page = client.get("/")
    assert page.status_code == 200
    assert "/assets/original-api.js" in page.text
    assert "script-src 'self'" in page.headers["content-security-policy"]
    account = client.get("/application")
    assert account.status_code == 200
    assert "/assets/app.js" in account.text
    assert "'unsafe-eval'" not in account.headers["content-security-policy"]
    assert client.get("/assets/app.js").is_success
    assert client.get("/assets/.env").status_code == 404
    assert client.get("/.env").status_code == 404


def test_jwt_subject_and_session_revocation(client):
    credentials = {"email": f"{uuid4().hex}@example.org", "password": uuid4().hex}
    user = client.post("/auth/register", json=credentials).json()
    tokens = client.post("/auth/login", json=credentials).json()
    access = tokens["access_token"]
    claims = jwt.decode(access, options={"verify_signature": False})
    assert claims["sub"] == user["id"] and claims["aud"] == "trip-web"
    forged = jwt.encode(claims, "invalid-test-key-which-is-long-enough", algorithm="HS256")
    assert client.get("/users/me", headers={"Authorization": "Bearer " + forged}).status_code == 401
    headers = {"Authorization": "Bearer " + access}
    assert client.get("/users/me", headers=headers).status_code == 200
    assert client.post("/auth/logout", headers=headers).status_code == 204
    assert client.get("/users/me", headers=headers).status_code == 401

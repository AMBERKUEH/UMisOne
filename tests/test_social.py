import base64
import io
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

from PIL import Image

from app.auth import bootstrap_admin


def login(client, name, admin=False):
    data = {"email": name + "@example.org", "password": "long local test password"}
    if admin:
        bootstrap_admin(**data)
    else:
        client.post("/auth/register", json=data).raise_for_status()
    token = client.post("/auth/login", json=data).json()["access_token"]
    return {"Authorization": "Bearer " + token}


def destination(client, admin):
    return client.post("/destinations", headers=admin, json={
        "name": "Delft", "country": "Netherlands", "description": "Canals and ceramics",
        "nearby_origins": ["Rotterdam"],
    }).json()["id"]


def test_rewards_only_charge_and_claim_once(client):
    admin = login(client, "admin", True)
    user = login(client, "traveler")
    dest = destination(client, admin)
    assert client.get("/social/me").status_code == 401
    state = client.get("/social/me", headers=user)
    assert state.status_code == 200
    assert state.json()["balance"] == 0
    assert client.put("/social/claims/explore", headers=user).status_code == 409
    assert client.put("/social/gear/visor", headers=user).status_code == 409
    assert client.patch("/social/avatar", headers=user, json={"hat": "visor"}).status_code == 403
    client.post("/social/visits/" + dest, headers=user).raise_for_status()
    assert client.put("/social/gear/visor?expected_price=1", headers=user).status_code == 409
    with ThreadPoolExecutor(2) as threads:
        for result in threads.map(lambda _: client.put("/social/claims/explore", headers=user), range(2)):
            assert result.json()["balance"] == 100
        for result in threads.map(lambda _: client.put("/social/gear/visor", headers=user), range(2)):
            assert result.json()["balance"] == 0
    avatar = {"handle": "CanalDriver", "suit": "green", "hat": "visor", "back": "none", "speech": "Bring a bike."}
    assert client.patch("/social/avatar", headers=user, json=avatar).json()["avatar"] == avatar
    assert client.get("/social/me", headers=user).json()["avatar"] == avatar
    assert client.patch("/social/catalog/visor", headers=user, json={"price": 300}).status_code == 403
    client.patch("/social/catalog/visor", headers=admin, json={"price": 300, "active": False}).raise_for_status()
    gear = client.get("/social/me", headers=user).json()["gear"]
    assert next(item for item in gear if item["id"] == "visor")["owned"] is True
    assert not any(item["id"] == "visor" for item in client.get("/social/me", headers=admin).json()["gear"])


def test_private_trip_story_photo_and_votes(client):
    admin = login(client, "admin", True)
    user = login(client, "author")
    dest = destination(client, admin)
    trip = client.post("/trips", headers=user, json={
        "origin": "Rotterdam", "party_size": 3, "preferences": "private medical requirements",
    }).json()
    client.patch("/trips/" + trip["id"], headers=user, json={"destination_id": dest}).raise_for_status()
    stream = io.BytesIO()
    Image.new("RGB", (25, 15), "red").save(stream, "JPEG")
    photo = base64.b64encode(stream.getvalue()).decode("ascii")
    body = {"request_id": str(uuid4()), "destination_id": dest, "caption": "The canal walk.",
            "photo": photo, "trip_id": trip["id"]}
    assert client.post("/social/stories", headers=admin, json=body).status_code == 404
    invalid = {**body, "photo": base64.b64encode(b"not a photo").decode()}
    assert client.post("/social/stories", headers=user, json=invalid).status_code == 422
    response = client.post("/social/stories", headers=user, json=body)
    response.raise_for_status()
    story = response.json()
    assert story["trip_summary"] == {"origin": "Rotterdam", "party_size": 3}
    assert story["id"] == client.post("/social/stories", headers=user, json=body).json()["id"]
    assert client.post("/social/stories", headers=user, json={**body, "caption": "Different"}).status_code == 409
    path = "/social/stories/" + str(story["id"])
    assert client.get(path, headers=admin).json()["caption"] == body["caption"]
    assert client.get(path + "/photo", headers=admin).json()["data_url"].startswith("data:image/jpeg;base64,")
    assert client.put(path + "/vote", headers=user, json={"value": True}).status_code == 403
    for _ in range(2):
        assert client.put(path + "/vote", headers=admin, json={"value": True}).json()["votes"] == 1
    feed = client.get("/social/stories", params={"destination_id": dest}, headers=admin)
    assert len(feed.json()) == 1 and "private medical" not in feed.text and trip["id"] not in feed.text
    match = {"request_id": str(uuid4())}
    copied = client.post(path + "/match", headers=admin, json=match)
    copied.raise_for_status()
    own_trip = copied.json()
    assert own_trip["id"] != trip["id"] and own_trip["preferences"] == ""
    assert (own_trip["origin"], own_trip["party_size"], own_trip["destination_id"]) == ("Rotterdam", 3, dest)
    assert client.post(path + "/match", headers=admin, json=match).json()["id"] == own_trip["id"]
    assert client.get("/trips/" + own_trip["id"], headers=user).status_code == 404
    assert client.put(path + "/vote", headers=admin, json={"value": False}).json()["votes"] == 0
    client.put("/social/claims/photo", headers=user).raise_for_status()
    assert client.delete(path, headers=user).status_code == 204
    assert client.get("/social/stories", headers=admin).json() == []
    assert client.put("/social/claims/photo", headers=user).json()["balance"] == 150

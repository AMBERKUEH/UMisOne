from uuid import uuid4
import json

from app.db import db


def test_concierge_explains_capabilities_and_preserves_trip(client):
    credentials = {"email": uuid4().hex + "@example.org", "password": uuid4().hex}
    client.post("/auth/register", json=credentials).raise_for_status()
    access = client.post("/auth/login", json=credentials).json()["access_token"]
    headers = {"Authorization": "Bearer " + access}
    trip = client.post("/trips", json={"origin": "Munich", "party_size": 3}, headers=headers).json()
    url = "/trips/" + trip["id"] + "/concierge"
    assert client.get(url).status_code == 401
    first = client.post(url, headers=headers, json={"content": "What can you do?", "request_id": str(uuid4())})
    assert first.status_code == 200, first.text
    assert "Pay on Arrival" in first.json()["message"]
    assert first.json()["facts"]["pickup"] == "Munich"
    assert first.json()["facts"]["party_size"] == 3
    assert client.get(url, headers=headers).json()["history"][-1]["role"] == "assistant"
    assert client.get("/bookings", headers=headers).json() == []


def test_concierge_rejects_unknown_offer_without_creating_booking(client):
    credentials = {"email": uuid4().hex + "@example.org", "password": uuid4().hex}
    client.post("/auth/register", json=credentials).raise_for_status()
    access = client.post("/auth/login", json=credentials).json()["access_token"]
    headers = {"Authorization": "Bearer " + access}
    trip = client.post("/trips", json={}, headers=headers).json()
    url = "/trips/" + trip["id"] + "/concierge"
    response = client.post(url, headers=headers, json={"content": "I want it", "offer_id": "unseen"})
    assert response.status_code == 409
    assert client.get("/bookings", headers=headers).json() == []


def test_expired_dates_are_removed_before_reusing_a_conversation(client):
    credentials = {"email": uuid4().hex + "@example.org", "password": uuid4().hex}
    client.post("/auth/register", json=credentials).raise_for_status()
    access = client.post("/auth/login", json=credentials).json()["access_token"]
    headers = {"Authorization": "Bearer " + access}
    trip = client.post("/trips", json={"origin": "Berlin", "party_size": 2}, headers=headers).json()
    owner = client.get("/users/me", headers=headers).json()["id"]
    with db(write=True) as conn:
        conn.execute("INSERT INTO concierge_state(trip_id,user_id,facts) VALUES(?,?,?)",
                     (trip["id"], owner, json.dumps({"pickup": "Berlin", "pickup_date": "2020-01-01",
                                                     "return_date": "2020-01-04", "pickup_selection_id": "expired"})))
    state = client.get("/trips/" + trip["id"] + "/concierge", headers=headers).json()
    assert state["facts"]["pickup"] == "Berlin"
    assert "pickup_date" not in state["facts"]
    assert "pickup_selection_id" not in state["facts"]
    assert state["search_id"] is None

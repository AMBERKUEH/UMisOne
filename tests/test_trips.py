"""HTTP tests use real SQLite. Set RUN_LIVE_LLM=1 to enable the billable gateway test."""
import os
import time
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app import trips
from app.auth import bootstrap_admin
from app.db import db


def login(client, email="planner@example.org", admin=False):
    credentials = {"email": email, "password": "a long password for local tests"}
    if admin:
        bootstrap_admin(**credentials)
    else:
        assert client.post("/auth/register", json=credentials).status_code == 201
    result = client.post("/auth/login", json=credentials)
    assert result.status_code == 200
    return {"Authorization": "Bearer " + result.json()["access_token"]}


def test_trip_crud_and_ownership(client):
    owner = login(client)
    stranger = login(client, "other@example.org")
    created = client.post("/trips", headers=owner, json={})
    assert created.status_code == 201
    trip = created.json()
    path = "/trips/" + trip["id"]
    assert trip["revision"] == 0 and trip["messages"] == [] and trip["suggestions"] == []
    assert client.get("/trips", headers=owner).json()[0]["id"] == trip["id"]
    assert client.get("/trips", headers=stranger).json() == []
    for verb, payload in (("GET", None), ("PATCH", {"origin": "Berlin"}), ("DELETE", None)):
        assert client.request(verb, path, headers=stranger, json=payload).status_code == 404
    assert client.post(path + "/messages", headers=stranger, json={"content": "Hello"}).status_code == 404
    assert client.patch(path, headers=owner, json={"party_size": 0}).status_code == 422
    update = client.patch(path, headers=owner, json={"party_size": 5, "origin": "Munich", "expected_revision": 0})
    assert update.json()["revision"] == 1
    assert client.patch(path, headers=owner, json={"party_size": 7, "expected_revision": 0}).status_code == 409
    assert client.get(path, headers=owner).json()["party_size"] == 5
    assert client.delete(path, headers=owner).status_code == 204
    assert client.get(path, headers=owner).status_code == 404


def test_destination_crud_and_constraints(client):
    admin = login(client, "catalog@example.org", admin=True)
    user = login(client)
    record = {"name": "Füssen", "country": "Germany", "description": "Town on the Lech.",
              "nearby_origins": ["Munich", "München"]}
    assert client.post("/destinations", headers=user, json=record).status_code == 403
    assert client.post("/destinations", headers=admin, json={**record, "latitude": 48}).status_code == 422
    created = client.post("/destinations", headers=admin, json=record)
    assert created.status_code == 201
    path = "/destinations/" + created.json()["id"]
    assert client.get("/destinations", headers=user).json() == [created.json()]
    assert client.post("/destinations", headers=admin, json=record).status_code == 409
    updated = client.patch(path, headers=admin, json={"latitude": 47.57, "longitude": 10.70})
    assert updated.json()["latitude"] == 47.57
    assert client.patch(path, headers=admin, json={"longitude": None}).status_code == 422
    assert client.get(path, headers=user).json()["longitude"] == 10.70
    assert client.delete(path, headers=admin).status_code == 204
    assert client.get(path, headers=user).status_code == 404


def test_grounded_candidates_and_missing_credentials(client):
    admin = login(client, "catalog@example.org", admin=True)
    user = login(client)
    dest = client.post("/destinations", headers=admin, json={
        "name": "Tegernsee", "country": "Germany", "description": "A lakeside town.",
        "nearby_origins": ["Munich", "München"],
    }).json()
    other = client.post("/destinations", headers=admin, json={
        "name": "Bath", "country": "United Kingdom", "description": "A city in Somerset.",
        "nearby_origins": ["Bristol"],
    }).json()
    trip = client.post("/trips", headers=user, json={"origin": "MÜNCHEN", "party_size": 5}).json()
    assert trip["suggestions"] == [dest]
    with db() as conn:
        suggestions = trips.recommendations(conn, trip, [other["id"], "unknown"])
    assert [item["id"] for item in suggestions] == [dest["id"]]
    path = "/trips/" + trip["id"]
    message = {"content": "Two more friends are joining.", "request_id": str(uuid4())}
    assert client.post(path + "/messages", headers=user, json=message).status_code == 503
    assert client.get(path, headers=user).json() == trip
    with db() as conn:
        assert conn.execute("SELECT count(*) FROM trip_message_leases").fetchone()[0] == 0
    moved = client.patch(path, headers=user, json={"origin": "Lisbon"})
    assert moved.json()["suggestions"] == []


def test_saved_destination_tracks_origin_and_catalog(client):
    admin = login(client, "catalog@example.org", admin=True)
    user = login(client)
    listing = client.post("/destinations", headers=admin, json={
        "name": "Tegernsee", "country": "Germany", "description": "Town on the shore of Tegernsee.",
        "nearby_origins": ["Munich", "München"],
    }).json()
    selected = {"destination_id": listing["id"]}
    trip = client.post("/trips", headers=user, json={"origin": "Munich", "party_size": 5}).json()
    path = "/trips/" + trip["id"]
    catalog_path = "/destinations/" + listing["id"]
    assert trip["destination_id"] is None
    assert client.patch(path, headers=user, json={"destination_id": str(uuid4())}).status_code == 404
    assert client.patch(path, headers=user, json={"origin": "Berlin", **selected}).status_code == 422
    assert client.get(path, headers=user).json()["origin"] == "Munich"
    assert client.patch(path, headers=user, json=selected).json()["destination_id"] == listing["id"]
    assert client.get(path, headers=user).json()["destination_id"] == listing["id"]
    assert client.patch(path, headers=user, json={"party_size": 7}).json()["destination_id"] == listing["id"]
    assert client.patch(path, headers=user, json={"origin": "MÜNCHEN"}).json()["destination_id"] == listing["id"]
    assert client.patch(path, headers=user, json={"origin": "Berlin"}).json()["destination_id"] is None
    client.patch(path, headers=user, json={"origin": "Munich", **selected}).raise_for_status()
    assert client.patch(path, headers=user, json={"destination_id": None}).json()["destination_id"] is None
    picked = client.patch(path, headers=user, json=selected).json()
    client.patch(catalog_path, headers=admin, json={"nearby_origins": ["München"]}).raise_for_status()
    cleared = client.get(path, headers=user).json()
    assert cleared["destination_id"] is None and cleared["revision"] == picked["revision"] + 1
    picked = client.patch(path, headers=user, json={"origin": "München", **selected}).json()
    client.delete(catalog_path, headers=admin).raise_for_status()
    cleared = client.get(path, headers=user).json()
    assert cleared["destination_id"] is None and cleared["revision"] == picked["revision"] + 1


@pytest.mark.parametrize("text", ["broken", "[]", "{}", None])
def test_invalid_interpretation(text):
    with pytest.raises(HTTPException) as failure:
        trips.parse_interpretation(text)
    assert failure.value.status_code == 502


@pytest.mark.skipif(os.getenv("RUN_LIVE_LLM") != "1", reason="Two billable SIXT gateway calls; explicitly opt in.")
def test_live_conversation(request, monkeypatch):
    key = os.getenv("LLM_API_KEY")
    assert key and os.getenv("LLM_MODEL"), "Configure LLM_API_KEY and LLM_MODEL first."
    client = request.getfixturevalue("client")
    monkeypatch.setenv("LLM_API_KEY", key)
    admin = login(client, "catalog@example.org", admin=True)
    dest = client.post("/destinations", headers=admin, json={
        "name": "Tegernsee", "country": "Germany", "description": "A lakeside town in Bavaria.",
        "nearby_origins": ["Munich", "München"],
    }).json()
    user = login(client)
    trip_id = client.post("/trips", headers=user, json={}).json()["id"]
    path = "/trips/" + trip_id + "/messages"
    first = client.post(path, headers=user, json={"content": "There are five of us in Munich."})
    assert first.status_code == 200, first.text
    assert first.json()["party_size"] == 5 and first.json()["suggestions"] == [dest]
    selection = client.patch("/trips/" + trip_id, headers=user, json={"destination_id": dest["id"]})
    selection.raise_for_status()
    time.sleep(1.2)
    message = {"content": "Actually, two more friends are joining.", "request_id": str(uuid4()),
               "expected_revision": selection.json()["revision"]}
    second = client.post(path, headers=user, json=message)
    assert second.status_code == 200, second.text
    result = second.json()
    assert result["party_size"] == 7 and result["origin"] == first.json()["origin"]
    assert result["destination_id"] == dest["id"]
    assert result["suggestions"] == [dest] and len(result["messages"]) == 4
    assert client.post(path, headers=user, json=message).json() == result
    assert client.post(path, headers=user, json={**message, "content": "Other"}).status_code == 409
    page = client.get(path, headers=user, params={"limit": 2}).json()
    assert page == result["messages"][2:]
    assert client.get(path, headers=user, params={"before": page[0]["id"]}).json() == result["messages"][:2]


def test_busy_trip_rejects_second_write(client):
    user = login(client)
    trip = client.post("/trips", headers=user, json={}).json()
    with db(write=True) as conn:
        conn.execute("INSERT INTO trip_message_leases VALUES(?, 'active', unixepoch()+120)", (trip["id"],))
    path = "/trips/" + trip["id"]
    assert client.post(path + "/messages", headers=user, json={"content": "Hi"}).status_code == 409
    assert client.patch(path, headers=user, json={"origin": "Munich"}).status_code == 409
    assert client.delete(path, headers=user).status_code == 409

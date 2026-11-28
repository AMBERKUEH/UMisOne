"""Opt-in regression for Match on a trip with previous Munich suggestions."""
import os
import time
from uuid import uuid4

import pytest

from app.db import db


@pytest.mark.skipif(os.getenv("RUN_LIVE_MATCH") != "1", reason="Uses the real gateway and city lookup.")
def test_match_changes_an_existing_trip(request, monkeypatch):
    key = os.environ["LLM_API_KEY"]
    with db() as conn:
        listings = [dict(row) for row in conn.execute("SELECT * FROM destinations WHERE country='DE' LIMIT 60")]
    client = request.getfixturevalue("client")
    monkeypatch.setenv("LLM_API_KEY", key)
    with db(write=True) as conn:
        for row in listings:
            conn.execute("""INSERT INTO destinations(id,name,country,description,latitude,longitude,nearby_origins)
                            VALUES(:id,:name,:country,:description,:latitude,:longitude,:nearby_origins)""", row)
    credentials = {"email": uuid4().hex + "@example.org", "password": uuid4().hex}
    client.post("/auth/register", json=credentials).raise_for_status()
    token = client.post("/auth/login", json=credentials).json()["access_token"]
    headers = {"Authorization": "Bearer " + token}
    trip = client.post("/trips", json={"origin":"Munich","party_size":3}, headers=headers).json()
    path = "/trips/" + trip["id"]
    for prompt in ("3 people muncih to berlin", "We are 3 people starting in Zurich. Suggest a lake day trip."):
        response = client.post(path + "/messages", json={"content":prompt}, headers=headers)
        assert response.status_code == 200, response.text
        current = response.json()
        assert current["party_size"] == 3
        if "berlin" in prompt:
            assert current["origin"].lower() == "munich"
            assert current["suggestions"][0]["name"] == "Berlin"
            assert current["destination_id"] == current["suggestions"][0]["id"]
            time.sleep(1.15)
        else:
            assert current["origin"].lower() in {"zurich","zürich"}
            assert current["destination_id"] is None
            assert current["suggestions"] and all(row["country"]=="CH" for row in current["suggestions"])

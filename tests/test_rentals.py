"""HTTP/SQLite checks. RUN_LIVE_SIXT=1 verifies real, unreserved stage drafts."""
import os
from datetime import date, timedelta

import pytest
from fastapi import HTTPException

from app import rentals, sixt
from app.db import db


def login(client, email):
    credentials = {"email": email, "password": "local only passphrase for tests"}
    assert client.post("/auth/register", json=credentials).status_code == 201
    tokens = client.post("/auth/login", json=credentials).json()
    return {"Authorization": "Bearer " + tokens["access_token"]}


def test_rental_resources_are_private(client):
    owner = login(client, "rental-owner@example.org")
    other = login(client, "rental-other@example.org")
    trip = client.post("/trips", headers=owner, json={"party_size": 4}).json()["id"]
    path = f"/trips/{trip}/rental-searches"
    assert client.get("/bookings", headers=owner).json() == []
    assert client.get("/bookings").status_code == 401
    assert client.get(path, headers=owner).json() == []
    assert client.get(path, headers=other).status_code == 404
    assert client.post(path + "/locations", headers=other, json={"query": "Munich"}).status_code == 404
    assert client.post("/bookings", headers=owner, json={"search_id": "unknown", "offer_id": "unknown"}).status_code == 404
    assert client.delete("/bookings/unknown", headers=owner).status_code == 404


def test_operator_agreement_is_explicit(client):
    owner = login(client, "rental-agreement@example.org")
    path = "/bookings/unknown"
    assert client.post(path + "/confirm", headers=owner, json={}).status_code == 422
    confirm = {"confirmed": False, "summary_revision": 1, "agreed_total_price": "1.00 EUR", "consent_ids": []}
    assert client.post(path + "/confirm", headers=owner, json=confirm).status_code == 422
    cancel = {"confirmed": False, "quote_revision": 1, "agreed_amount": 0, "agreed_currency": "EUR",
              "last_name": "Driver", "email": "driver@example.org"}
    assert client.post(path + "/cancel", headers=owner, json=cancel).status_code == 422
    assert client.post(path + "/confirm", headers=owner, json={**confirm, "confirmed": "yes"}).status_code == 422


@pytest.mark.skipif(os.getenv("RUN_LIVE_SIXT") != "1", reason="Opt in to a real SIXT stage draft and summary.")
@pytest.mark.parametrize('query', ['Munich Airport', 'Zurich Airport'])
def test_live_stage_search_draft_and_summary(client, monkeypatch, query):
    # Pin this opt-in smoke test to the public stage. No contact details are sent.
    monkeypatch.setenv("SIXT_MCP_URL", sixt.STAGE_URL)
    owner = login(client, "rental-live@example.org")
    other = login(client, "rental-outsider@example.org")
    trip = client.post("/trips", headers=owner, json={"party_size": 3}).json()["id"]
    path = f"/trips/{trip}/rental-searches"

    def post(path, body=None, status=200):
        response = client.post(path, headers=owner, json=body)
        assert response.status_code == status, response.text
        return response.json()

    locations = post(path + "/locations", {"query": query, "language": "en"}, 201)
    branch = next(s["location"] for s in locations["result"]["suggestions"] if s["location"].get("is_sixt_branch"))
    selected = post(path + "/selections", {"source_id": locations["id"], "location_id": branch["location_id"]}, 201)
    start = date.today() + timedelta(days=17)
    # Local selection IDs belong to this trip. The service supplies upstream IDs and capacity.
    offers = post(path + "/offers", {"pickup_selection_id": selected["id"], "return_selection_id": selected["id"],
                  "pickup_date": str(start), "return_date": str(start + timedelta(days=3)), "show_cheapest_only": True}, 201)
    assert offers["arguments"]["min_passengers_count"] == 3
    offer = next(o for o in offers["result"]["offers"] if o["passengers_count"] >= 3)
    choice = {"search_id": offers["id"], "offer_id": offer["offer_id"]}
    assert client.post("/bookings", headers=other, json=choice).status_code == 404
    draft = post("/bookings", choice, 201)
    assert post("/bookings", choice, 201)["id"] == draft["id"]
    booking = "/bookings/" + draft["id"]
    assert client.get(booking, headers=other).status_code == 404
    post(booking + "/summary", status=409)
    mileage = post(booking + "/mileage-options")
    if mileage["step"] == "mileage":
        plan = next((p for p in mileage["result"]["mileage_plans"] if p.get("is_selected")), mileage["result"]["mileage_plans"][0])
        post(booking + "/mileage", {"plan_number": plan["plan_number"]})
    packages = post(booking + "/protection-options")["result"].get("packages", [])
    base = next((p for p in packages if p.get("price") == 0), None)
    post(booking + "/protection", {"packages": [base["id"]] if base else []})
    post(booking + "/extras-options")
    summary = post(booking + "/summary")
    assert summary["state"] == "draft" and summary["result"]["total_price"]
    assert isinstance(summary["result"]["terms"], list)
    change = client.patch("/trips/" + trip, headers=owner, json={"party_size": offer["passengers_count"] + 1})
    assert change.status_code == 200
    owner_id = client.get("/users/me", headers=owner).json()["id"]
    with db() as conn, pytest.raises(HTTPException) as blocked:
        rentals.check_capacity(conn, owner_id, rentals.booking(conn, owner_id, draft["id"]))
    assert blocked.value.status_code == 409 and "party size" in blocked.value.detail
    assert client.get(booking, headers=owner).json()["state"] == "draft"
    with db() as conn:
        assert conn.execute("SELECT count(*) FROM booking_events WHERE booking_id=?", (draft["id"],)).fetchone()[0] >= 5
    assert client.patch(booking, headers=owner, json={"label": "Smoke test"}).json()["label"] == "Smoke test"
    assert client.delete(booking, headers=owner).status_code == 204

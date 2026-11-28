"""Trip planning, conversation history and destination catalog HTTP endpoints."""
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.auth import current_user, require_admin
from app import trips


router = APIRouter(tags=["Trip planning"])
User = Annotated[dict, Depends(current_user)]
Admin = Annotated[dict, Depends(require_admin)]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]


@router.post("/trips", status_code=201)
def create_trip(data: trips.TripFacts, user: User):
    return trips.create_trip(data, user["id"])


@router.get("/trips")
def list_trips(user: User, limit: Limit = 50, offset: Offset = 0):
    return trips.list_trips(user["id"], limit, offset)


@router.get("/trips/{trip_id}")
def get_trip(trip_id: str, user: User):
    return trips.get_trip(trip_id, user["id"])


@router.patch("/trips/{trip_id}")
def edit_trip(trip_id: str, data: trips.TripPatch, user: User):
    return trips.edit_trip(trip_id, data, user["id"])


@router.delete("/trips/{trip_id}", status_code=204)
def delete_trip(trip_id: str, user: User, expected_revision: Annotated[int | None, Query(ge=0)] = None):
    trips.delete_trip(trip_id, user["id"], expected_revision)
    return Response(status_code=204)


@router.post("/trips/{trip_id}/messages")
def add_message(trip_id: str, data: trips.Message, user: User):
    return trips.send_message(trip_id, user["id"], data)


@router.get("/trips/{trip_id}/messages")
def get_messages(trip_id: str, user: User, limit: Limit = 50,
                 before: Annotated[int | None, Query(ge=1)] = None):
    """Return the latest page oldest-first. Pass its first id as before for the previous page."""
    return trips.get_messages(trip_id, user["id"], limit, before)


@router.get("/destinations")
def list_destinations(user: User, limit: Limit = 50, offset: Offset = 0):
    return trips.list_destinations(limit, offset)


@router.get("/destinations/{dest_id}")
def get_destination(dest_id: str, user: User):
    return trips.get_destination(dest_id)


@router.post("/destinations", status_code=201)
def create_destination(data: trips.Destination, user: Admin):
    return trips.create_destination(data)


@router.patch("/destinations/{dest_id}")
def edit_destination(dest_id: str, data: trips.DestinationPatch, user: Admin):
    return trips.edit_destination(dest_id, data)


@router.delete("/destinations/{dest_id}", status_code=204)
def delete_destination(dest_id: str, user: Admin):
    trips.delete_destination(dest_id)
    return Response(status_code=204)

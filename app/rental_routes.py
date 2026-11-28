"""REST endpoints for the trip's SIXT searches and the owner's bookings."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator

from . import rentals as service
from .auth import current_user


router = APIRouter(tags=["SIXT rentals"])
Owner = Annotated[dict, Depends(current_user)]
Text = Annotated[str, Field(min_length=1, max_length=250)]
Clock = Annotated[str, Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")]
Limit = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0)]
SEARCH = "/trips/{trip_id}/rental-searches"
BOOK = "/bookings/{booking_id}"


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Location(Input):
    query: Text
    language: str = Field(default="en", min_length=2, max_length=35)
    purpose: Literal["pickup", "return"] | None = None


class Selection(Input):
    source_id: Text
    location_id: Text


class OfferSearch(Input):
    pickup_selection_id: Text
    return_selection_id: Text
    pickup_date: date
    return_date: date
    pickup_time: Clock = "10:00"
    return_time: Clock = "10:00"
    driver_age: int | None = Field(None, ge=18, le=120)
    min_bags_count: int | None = Field(None, ge=0, le=100)
    transmission_type: Literal["manual", "automatic"] | None = None
    show_electric_only: bool | None = None
    show_cheapest_only: bool = False

    @model_validator(mode="after")
    def ordered_dates(self):
        if self.pickup_date < date.today() or (self.return_date, self.return_time) <= (self.pickup_date, self.pickup_time):
            raise ValueError("Use current or future rental dates, with return after pickup.")
        return self


class Draft(Input):
    search_id: Text
    offer_id: Text


class Label(Input):
    label: str = Field(max_length=120)


class Mileage(Input):
    plan_number: Text


class Protection(Input):
    packages: list[Text] = Field(max_length=1)


class Extra(Input):
    charge_code: Text
    quantity: int = Field(ge=0, le=99)


class Extras(Input):
    product_options: list[Extra] = Field(max_length=100)


class Driver(Input):
    first_name: Text | None = None
    last_name: Text | None = None
    email: EmailStr | None = None
    phone_number: str | None = Field(None, pattern=r"^\+[0-9 ()-]{5,30}$")
    date_of_birth: date | None = None
    street: Text | None = None
    city: Text | None = None
    zip_code: Text | None = None
    country_code: str | None = Field(None, pattern=r"^[A-Z]{2}$")
    tax_id: Text | None = None
    company: Text | None = None


class Confirm(Input):
    confirmed: bool = Field(strict=True)
    summary_revision: int = Field(ge=0)
    agreed_total_price: Text
    consent_ids: list[Text] = Field(max_length=100)


class Lookup(Input):
    last_name: Text
    email: EmailStr


class Cancel(Lookup):
    confirmed: bool = Field(strict=True)
    quote_revision: int = Field(ge=0)
    agreed_amount: Decimal = Field(ge=0, max_digits=20, decimal_places=6, allow_inf_nan=False)
    agreed_currency: str = Field(pattern=r"^[A-Z]{3}$")


@router.post(SEARCH + "/locations", status_code=201)
async def locations(trip_id: str, body: Location, user: Owner):
    return await service.suggest_locations(user["id"], trip_id, body.query, body.language, body.purpose)


@router.post(SEARCH + "/selections", status_code=201)
async def select_location(trip_id: str, body: Selection, user: Owner):
    return await service.select_location(user["id"], trip_id, body.source_id, body.location_id)


@router.post(SEARCH + "/offers", status_code=201)
async def offers(trip_id: str, body: OfferSearch, user: Owner):
    return await service.search_offers(user["id"], trip_id, body.pickup_selection_id, body.return_selection_id,
                                       body.model_dump(mode="json", exclude={"pickup_selection_id", "return_selection_id"}, exclude_none=True))


@router.get(SEARCH)
def list_searches(trip_id: str, user: Owner, limit: Limit = 25, offset: Offset = 0):
    return service.list_searches(user["id"], trip_id, limit, offset)


@router.get(SEARCH + "/{search_id}")
def get_search(trip_id: str, search_id: str, user: Owner):
    return service.get_search(user["id"], trip_id, search_id)


@router.post("/bookings", status_code=201)
async def new_booking(body: Draft, user: Owner):
    return await service.create_booking(user["id"], body.search_id, body.offer_id)


@router.get("/bookings")
def list_bookings(user: Owner, limit: Limit = 25, offset: Offset = 0):
    return service.list_bookings(user["id"], limit, offset)


@router.get(BOOK)
def get_booking(booking_id: str, user: Owner):
    return service.get_booking(user["id"], booking_id)


@router.patch(BOOK)
def update_booking(booking_id: str, body: Label, user: Owner):
    return service.update_booking(user["id"], booking_id, body.label)


@router.delete(BOOK, status_code=204)
def remove_booking(booking_id: str, user: Owner):
    service.remove_booking(user["id"], booking_id)
    return Response(status_code=204)


@router.post(BOOK + "/mileage-options")
async def mileage_options(booking_id: str, user: Owner):
    return await service.advance(user["id"], booking_id, "mileage-options", {})


@router.post(BOOK + "/mileage")
async def set_mileage(booking_id: str, body: Mileage, user: Owner):
    return await service.advance(user["id"], booking_id, "mileage", body.model_dump())


@router.post(BOOK + "/protection-options")
async def protection_options(booking_id: str, user: Owner):
    return await service.advance(user["id"], booking_id, "protection-options", {})


@router.post(BOOK + "/protection")
async def set_protection(booking_id: str, body: Protection, user: Owner):
    return await service.advance(user["id"], booking_id, "protection", body.model_dump())


@router.post(BOOK + "/extras-options")
async def extras_options(booking_id: str, user: Owner):
    return await service.advance(user["id"], booking_id, "extras-options", {})


@router.post(BOOK + "/extras")
async def set_extras(booking_id: str, body: Extras, user: Owner):
    return await service.advance(user["id"], booking_id, "extras", body.model_dump())


@router.post(BOOK + "/driver")
async def configure_driver(booking_id: str, body: Driver, user: Owner):
    args = body.model_dump(mode="json", exclude_none=True)
    if not args:
        raise HTTPException(422, "Provide at least one driver field.")
    return await service.advance(user["id"], booking_id, "driver", args)


@router.post(BOOK + "/summary")
async def booking_summary(booking_id: str, user: Owner):
    return await service.advance(user["id"], booking_id, "summary", {})


@router.post(BOOK + "/confirm")
async def confirm_booking(booking_id: str, body: Confirm, user: Owner):
    if not body.confirmed:
        raise HTTPException(422, "Confirmation requires explicit agreement.")
    return await service.advance(user["id"], booking_id, "confirm", body.model_dump())


@router.post(BOOK + "/lookup")
async def lookup(booking_id: str, body: Lookup, user: Owner):
    return await service.advance(user["id"], booking_id, "lookup", body.model_dump())


@router.post(BOOK + "/cancellation-quote")
async def cancellation_quote(booking_id: str, body: Lookup, user: Owner):
    return await service.advance(user["id"], booking_id, "cancellation-quote", body.model_dump())


@router.post(BOOK + "/cancel")
async def cancel(booking_id: str, body: Cancel, user: Owner):
    if not body.confirmed:
        raise HTTPException(422, "Cancellation requires explicit agreement.")
    return await service.advance(user["id"], booking_id, "cancel", body.model_dump())

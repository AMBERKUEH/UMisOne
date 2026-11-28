"""Owner-scoped SIXT searches and durable booking transitions."""

import json
import time
from decimal import Decimal, InvalidOperation
from uuid import uuid4

from fastapi import HTTPException
from starlette.concurrency import run_in_threadpool

from . import sixt
from .db import db


def conflict(message):
    raise HTTPException(409, message)


def now():
    return int(time.time())


def record(row, *json_fields):
    if row is None:
        raise HTTPException(404, "Resource not found.")
    item = dict(row)
    for key in json_fields:
        item[key] = json.loads(item[key])
    return item


def trip(conn, owner, trip_id):
    return record(conn.execute("SELECT * FROM trips WHERE id=? AND user_id=?", (trip_id, owner)).fetchone())


def search(conn, owner, sid, trip_id=None):
    row = conn.execute(
        """SELECT s.* FROM rental_searches s JOIN trips t ON t.id=s.trip_id
           WHERE t.user_id=? AND s.id=? AND (? IS NULL OR t.id=?)""",
        (owner, sid, trip_id, trip_id),
    ).fetchone()
    return record(row, "arguments", "result")


async def run_search(owner, tid, kind, tool, args, party_size=None):
    result = await sixt.call(tool, args)
    sid = str(uuid4())
    with db(write=True) as conn:
        current = trip(conn, owner, tid)
        if party_size is not None and current["party_size"] != party_size:
            conflict("Party size changed during the search. Request offers again.")
        conn.execute("INSERT INTO rental_searches VALUES(?,?,?,?,?,?,?)", (
            sid, tid, kind, args["language"], json.dumps(args), json.dumps(result), now(),
        ))
        return search(conn, owner, sid)


def location_ids(obj):
    """Both city suggestions and nearby branches can nest location records."""
    if isinstance(obj, dict):
        for key, value in obj.items():
            if key == "location_id" and isinstance(value, str):
                yield value
            else:
                yield from location_ids(value)
    elif isinstance(obj, list):
        for value in obj:
            yield from location_ids(value)


def booking(conn, owner, bid):
    row = conn.execute("SELECT * FROM bookings WHERE user_id=? AND id=?", (owner, bid)).fetchone()
    return record(row, "result")


def public(item):
    result = {key: value for key, value in item.items() if key not in {"lease", "lease_until", "user_id", "provider_id"}}
    result["provider_booking_id"] = item["provider_id"]
    return result


def event(conn, bid, revision, tool, result):
    conn.execute("INSERT INTO booking_events(booking_id,revision,tool,result) VALUES(?,?,?,?)",
                 (bid, revision, tool, json.dumps(result)))


def claim_offer(owner, sid, offer_id, token):
    with db(write=True) as conn:
        found = search(conn, owner, sid)
        party = trip(conn, owner, found["trip_id"])["party_size"]
        existing = conn.execute("SELECT id FROM bookings WHERE search_id=? AND offer_id=? AND user_id=?",
                                (sid, offer_id, owner)).fetchone()
        if existing:
            return found, party, public(booking(conn, owner, existing["id"]))
        claimed = conn.execute(
            """INSERT INTO rental_draft_leases VALUES(?,?,?,?) ON CONFLICT(search_id,offer_id)
               DO UPDATE SET token=excluded.token,lease_until=excluded.lease_until
               WHERE rental_draft_leases.lease_until<=?""", (sid, offer_id, token, now()+65, now()))
        if not claimed.rowcount:
            conflict("This offer is being drafted. Retry once that operation completes.")
        return found, party, None


async def create_booking(owner, sid, offer_id):
    token = str(uuid4())
    found, party, existing = await run_in_threadpool(claim_offer, owner, sid, offer_id, token)
    if existing:
        return existing
    try:
        return await draft_from_offer(owner, sid, offer_id, found, party, token)
    finally:
        with db(write=True) as conn:
            conn.execute("DELETE FROM rental_draft_leases WHERE search_id=? AND offer_id=? AND token=?",
                         (sid, offer_id, token))


async def draft_from_offer(owner, sid, offer_id, found, party, token):
    if found["kind"] != "offers":
        conflict("Choose an offer from an offer search.")
    if party != found["arguments"]["min_passengers_count"]:
        conflict("Party size changed. Request fresh offers.")
    offer = next((item for item in found["result"].get("offers", []) if item.get("offer_id") == offer_id), None)
    if not offer:
        raise HTTPException(422, "Choose an offer_id from this search.")
    matrix = offer.get("offer_matrix_id") or found["result"].get("offer_matrix_id")
    if not matrix:
        raise HTTPException(502, "SIXT omitted the offer matrix identifier.")
    args = {"offer_matrix_id": matrix, "offer_id": offer_id, "language": found["language"]}
    currency = offer.get("price_total", {}).get("display_amount", {}).get("currency_code")
    if currency:
        args["currency"] = currency
    result = await sixt.call("CreateBooking", args)
    if not result.get("booking_id"):
        raise HTTPException(502, "SIXT omitted the draft booking identifier.")
    bid = str(uuid4())
    with db(write=True) as conn:
        search(conn, owner, sid)
        if not conn.execute("SELECT 1 FROM rental_draft_leases WHERE search_id=? AND offer_id=? AND token=?",
                            (sid, offer_id, token)).fetchone():
            conflict("Another request has claimed this offer.")
        if trip(conn, owner, found["trip_id"])["party_size"] != party:
            conflict("Party size changed. Request fresh offers.")
        conn.execute(
            """INSERT INTO bookings(id,user_id,trip_id,search_id,offer_id,provider_id,currency,language,
                    state,step,result,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'draft','mileage-options',?,?,?)""",
            (bid, owner, found["trip_id"], sid, offer_id, result["booking_id"], result.get("currency", currency),
             found["language"], json.dumps(result), now(), now()),
        )
        event(conn, bid, 0, "CreateBooking", result)
        return public(booking(conn, owner, bid))


# Each step exposes the choices returned by the preceding provider call.
# The two final operations first commit their intent, then make exactly one call.
STEPS = {
    "mileage-options": ("GetMileagePlans", {"mileage-options", "mileage"}, "mileage"),
    "mileage": ("ConfigureMileagePlan", {"mileage"}, "protection-options"),
    "protection-options": ("GetProtectionPackages", {"protection-options", "protection"}, "protection"),
    "protection": ("ConfigureAddOns", {"protection"}, "extras-options"),
    "extras-options": ("GetAddOns", {"extras-options", "extras"}, "extras"),
    "extras": ("ConfigureAddOns", {"extras"}, "summary"),
    "driver": ("ConfigureDriver", {"summary", "confirm"}, "summary"),
    "summary": ("GetBookingSummary", {"summary", "extras", "confirm"}, "confirm"),
    "confirm": ("ConfirmBooking", {"confirm"}, "lookup"),
    "lookup": ("GetBooking", {"lookup", "cancellation-quote", "cancel"}, "cancellation-quote"),
    "cancellation-quote": ("CancelBooking", {"cancellation-quote", "cancel"}, "cancel"),
    "cancel": ("CancelBooking", {"cancel"}, "done"),
}


def confirmation(item, args):
    summary = item["result"]
    revision = args.pop("summary_revision")
    if revision != item["revision"] or args["agreed_total_price"] != summary.get("total_price"):
        conflict("Read the latest summary and agree to its displayed total.")
    if summary.get("missing_driver_fields"):
        conflict("Complete the missing driver fields and request a new summary.")
    if summary.get("payment_required_at_booking") and not summary.get("payment_method_on_profile"):
        conflict("Add the requested payment method to the SIXT profile and refresh the summary.")
    terms = summary.get("terms")
    if not isinstance(terms, list):
        conflict("SIXT omitted the terms. Refresh the summary before confirming.")
    accepted = set(args["consent_ids"])
    choices = {t.get("consent_id") for t in terms if t.get("confirmation") != "none"}
    required = {t.get("consent_id") for t in terms if t.get("confirmation") != "none"
                and (t.get("required") or t.get("confirmation") == "required")}
    sms = {t.get("consent_id") for t in terms if t.get("type") in ("no_text_message", "text_message_v2")}
    if not required <= accepted <= choices or len(accepted & sms) > 1:
        conflict("Select the required terms and at most one text message option from the latest summary.")


def check_capacity(conn, owner, item):
    if not item["trip_id"] or not item["search_id"]:
        conflict("This draft's trip was removed. Request fresh offers for a current trip.")
    party = trip(conn, owner, item["trip_id"])["party_size"]
    saved = search(conn, owner, item["search_id"], item["trip_id"])
    offers = saved["result"].get("offers", [])
    selected = next((offer for offer in offers if offer.get("offer_id") == item["offer_id"]), {})
    seats = selected.get("passengers_count")
    if type(seats) is not int or seats < 1:
        seats = saved["arguments"]["min_passengers_count"]
    if not party or party > seats:
        conflict("The current party size exceeds the verified capacity or is missing. Request fresh offers.")


def validate_args(item, action, args):
    previous = item["result"]
    if action == "mileage" and args["plan_number"] not in {x["plan_number"] for x in previous.get("mileage_plans", [])}:
        conflict("Choose a displayed mileage plan.")
    if action == "protection" and not set(args["packages"]) <= {x["id"] for x in previous.get("packages", [])}:
        conflict("Choose a displayed protection package.")
    if action == "extras" and not {x["charge_code"] for x in args["product_options"]} <= {x["charge_code"] for x in previous.get("addons", [])}:
        conflict("Choose displayed extras.")
    if action == "confirm":
        confirmation(item, args)
    if action == "cancellation-quote":
        args["confirmed"] = False
    if action == "cancel":
        cost = previous.get("cancellation_cost") or {}
        try:
            amount = Decimal(str(cost["amount"]))
        except (KeyError, TypeError, InvalidOperation):
            conflict("SIXT did not provide a cancellation amount. Request a new quote.")
        if (args.pop("quote_revision") != item["revision"] or not isinstance(cost, dict)
                or args["agreed_amount"] != amount or args["agreed_currency"] != cost.get("currency")
                or previous.get("can_cancel", previous.get("can_be_cancelled", True)) is False):
            conflict("Agree to the amount and currency from the current cancellation quote.")
        args["agreed_amount"] = float(args["agreed_amount"])


def start_action(owner, bid, action, args, token):
    with db(write=True) as conn:
        item = booking(conn, owner, bid)
        terminal = {"confirm": "confirmed", "cancel": "cancelled"}
        if action in terminal and item["state"] == terminal[action]:
            return item, True
        if item["lease"] and item["lease_until"] > now():
            conflict("Another booking operation is in progress.")
        states = {"confirmed"} if action in {"lookup", "cancellation-quote", "cancel"} else {"draft"}
        if action == "lookup":
            states.add("cancellation_unknown")
        if item["state"] not in states or item["step"] not in STEPS[action][1]:
            conflict(f"Booking is {item['state']}. The current step is {item['step']}.")
        if action == "confirm":
            check_capacity(conn, owner, item)
        validate_args(item, action, args)
        state = {"confirm": "confirming", "cancel": "cancelling"}.get(action, item["state"])
        conn.execute("UPDATE bookings SET lease=?,lease_until=?,state=? WHERE id=?", (token, now()+65, state, bid))
        return item, False


def recover_interrupted(owner):
    with db(write=True) as conn:
        conn.execute(
            """UPDATE bookings SET state=CASE state WHEN 'confirming' THEN 'confirmation_unknown'
                           ELSE 'cancellation_unknown' END,
                      step=CASE state WHEN 'confirming' THEN 'contact-sixt' ELSE 'lookup' END,
                      lease=NULL,lease_until=NULL,updated_at=?
               WHERE user_id=? AND state IN ('confirming','cancelling') AND lease_until<=?""",
            (now(), owner, now()),
        )


def is_cancelled(result):
    return (any(result.get(key) is True for key in ("cancelled", "canceled", "is_cancelled", "is_canceled"))
            or str(result.get("status", "")).lower() in {"cancelled", "canceled"})


class NotReady(HTTPException):
    """SIXT explicitly asked for a draft step without issuing a reservation."""


async def advance(owner, bid, action, arguments):
    args = dict(arguments)
    token = str(uuid4())
    await run_in_threadpool(recover_interrupted, owner)
    item, finished = await run_in_threadpool(start_action, owner, bid, action, args, token)
    if finished:
        return public(item)
    tool, _, step = STEPS[action]
    args["language"] = item["language"]
    if action in {"lookup", "cancellation-quote", "cancel"}:
        args["reservation_id"] = item["reservation_id"]
    else:
        args["booking_id"] = item["provider_id"]
        if item["currency"]:
            args["currency"] = item["currency"]
    state = item["state"]
    reservation = item["reservation_id"]
    unknown = {"confirm": "confirmation_unknown", "cancel": "cancellation_unknown"}
    try:
        result = await sixt.call(tool, args)
        if action == "mileage-options" and (result.get("auto_selected") or result.get("next_step") == "GetProtectionPackages"):
            step = "protection-options"
        if action == "confirm":
            reservation = result.get("reservation_id") or result.get("reservation_number")
            if not reservation:
                if result.get("next_step") in ("GetBookingSummary", "ConfigureDriver"):
                    raise NotReady(409, {"message": "SIXT requires another booking step.", "provider": result})
                raise HTTPException(502, "SIXT did not return a reservation identifier. Verify with SIXT.")
            state = "confirmed"
        if action == "cancel":
            if not is_cancelled(result) and result.get("success") is not True:
                raise HTTPException(502, "SIXT did not verify the cancellation. Check with SIXT.")
            state = "cancelled"
        if action == "lookup" and is_cancelled(result):
            state, step = "cancelled", "done"
        elif action == "lookup" and state == "cancellation_unknown":
            step = "lookup"
    except BaseException as exc:
        # An interrupted final call could have committed remotely. It must never be replayed.
        failure_state = state if isinstance(exc, NotReady) else unknown.get(action, state)
        retry_step = {"confirm": "summary", "cancel": "cancellation-quote"}.get(action, item["step"])
        if failure_state in {"confirmation_unknown", "cancellation_unknown"}:
            retry_step = "lookup" if reservation else "contact-sixt"
        with db(write=True) as conn:
            conn.execute("UPDATE bookings SET state=?,step=?,lease=NULL,lease_until=NULL WHERE id=? AND lease=?",
                         (failure_state, retry_step, bid, token))
        raise
    with db(write=True) as conn:
        rev = item["revision"] + 1
        updated = conn.execute(
            """UPDATE bookings SET state=?,step=?,revision=?,reservation_id=?,result=?,lease=NULL,
                      lease_until=NULL,updated_at=? WHERE id=? AND lease=?""",
            (state, step, rev, reservation, json.dumps(result), now(), bid, token),
        )
        if updated.rowcount != 1:
            conflict("A newer operation holds this booking.")
        event(conn, bid, rev, tool, result)
        return public(booking(conn, owner, bid))


async def suggest_locations(owner, trip_id, query, language, purpose):
    with db() as conn:
        trip(conn, owner, trip_id)
    args = {"query": query, "language": language, "vehicle_type": 1}
    if purpose:
        args["location_purpose"] = {"pickup": 1, "return": 2}[purpose]
    return await run_search(owner, trip_id, "locations", "SuggestLocations", args)


async def select_location(owner, trip_id, source_id, location_id):
    with db() as conn:
        source = search(conn, owner, source_id, trip_id)
    if source["kind"] not in ("locations", "selection") or location_id not in location_ids(source["result"]):
        raise HTTPException(422, "Choose a location_id from the suggestions or nearby branches.")
    args = {"language": source["language"], "location_id": location_id, "vehicle_type": 1}
    if purpose := source["arguments"].get("location_purpose"):
        args["location_purpose"] = purpose
    return await run_search(owner, trip_id, "selection", "SelectLocation", args)


async def search_offers(owner, trip_id, pickup_id, return_id, args):
    with db() as conn:
        party = trip(conn, owner, trip_id)["party_size"]
        pickup = search(conn, owner, pickup_id, trip_id)
        dropoff = search(conn, owner, return_id, trip_id)
    if not party:
        conflict("Set the trip party_size before requesting offers.")
    for selected in (pickup, dropoff):
        result = selected["result"]
        if (selected["kind"] != "selection" or not result.get("location_selection_id")
                or result.get("is_serviceable") is False or result.get("is_branch") is False):
            conflict("Select a serviceable branch for pickup and return.")
    if pickup["arguments"].get("location_purpose") == 2 or (
        pickup["id"] != dropoff["id"] and dropoff["arguments"].get("location_purpose") == 1
    ):
        conflict("Use selections matching the pickup and return purposes.")
    args.update(pickup_location_selection_id=pickup["result"]["location_selection_id"],
                return_location_selection_id=dropoff["result"]["location_selection_id"],
                language=pickup["language"], vehicle_type=1, min_passengers_count=party)
    return await run_search(owner, trip_id, "offers", "GetOffers", args, party)


def list_searches(owner, trip_id, limit, offset):
    with db() as conn:
        trip(conn, owner, trip_id)
        rows = conn.execute("SELECT id,kind,language,created_at FROM rental_searches WHERE trip_id=? "
                            "ORDER BY created_at DESC,rowid DESC LIMIT ? OFFSET ?", (trip_id, limit, offset))
        return [dict(row) for row in rows]


def get_search(owner, trip_id, search_id):
    with db() as conn:
        return search(conn, owner, search_id, trip_id)


def list_bookings(owner, limit, offset):
    recover_interrupted(owner)
    with db() as conn:
        rows = conn.execute("SELECT id,trip_id,search_id,label,state,step,revision,reservation_id,updated_at "
                            "FROM bookings WHERE user_id=? ORDER BY updated_at DESC,rowid DESC LIMIT ? OFFSET ?",
                            (owner, limit, offset))
        return [dict(row) for row in rows]


def get_booking(owner, booking_id):
    recover_interrupted(owner)
    with db() as conn:
        return public(booking(conn, owner, booking_id))


def update_booking(owner, booking_id, label):
    with db(write=True) as conn:
        booking(conn, owner, booking_id)
        conn.execute("UPDATE bookings SET label=?,updated_at=? WHERE id=?", (label, now(), booking_id))
        return public(booking(conn, owner, booking_id))


def remove_booking(owner, booking_id):
    with db(write=True) as conn:
        item = booking(conn, owner, booking_id)
        if item["state"] not in ("draft", "cancelled") or (item["lease"] and item["lease_until"] > now()):
            conflict("Only idle drafts and cancelled bookings may be deleted locally.")
        conn.execute("DELETE FROM bookings WHERE id=?", (booking_id,))

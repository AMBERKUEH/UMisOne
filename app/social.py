"""Authenticated driver community and virtual rewards."""
import base64
import binascii
import hashlib
import io
import json
from typing import Annotated
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, ConfigDict, Field

from .auth import current_user, require_admin
from .db import db
from .trips import details, owned_trip, recommendations, save_facts, save_suggestions

router = APIRouter(prefix="/social", tags=["Driver community"])
User = Annotated[dict, Depends(current_user)]
Admin = Annotated[dict, Depends(require_admin)]
MISSIONS = {
    "explore": ("Visit a destination plaza", 100, "visits"),
    "photo": ("Publish a trip photo", 150, "photos"),
    "plan": ("Save a trip with a destination", 100, "plans"),
    "share": ("Share a trip plan with the community", 150, "shares"),
    "book": ("Confirm a rental reservation", 200, "confirmed"),
}
FREE = {"suit": {"orange", "blue", "green", "black"}, "hat": {"none", "cap"}, "back": {"none"}}


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Profile(Input):
    handle: str = Field(default="", min_length=1, max_length=24)
    speech: str = Field(default="", max_length=90)
    suit: str = Field(default="orange", max_length=20)
    hat: str = Field(default="cap", max_length=20)
    back: str = Field(default="none", max_length=20)


class CatalogChange(Input):
    label: str = Field(default="", min_length=1, max_length=60)
    active: bool = True
    price: int = Field(default=1, ge=1, le=100000)


class Story(Input):
    destination_id: str = Field(min_length=1, max_length=150)
    caption: str = Field(min_length=1, max_length=600)
    trip_id: str | None = Field(default=None, min_length=1, max_length=150)
    photo: str | None = Field(default=None, min_length=1, max_length=57000)
    request_id: UUID


class Vote(Input):
    value: bool


class Match(Input):
    request_id: UUID


def profile(conn, uid):
    row = conn.execute("SELECT handle,suit,hat,back,speech FROM driver_profiles WHERE user_id=?", (uid,)).fetchone()
    return dict(row) if row else {"handle": "Driver " + uid[:6], "suit": "orange", "hat": "cap",
                                  "back": "none", "speech": ""}


def wallet(conn, uid):
    return conn.execute("""SELECT coalesce((SELECT sum(amount) FROM driver_claims WHERE user_id=?),0)
        - coalesce((SELECT sum(price_paid) FROM driver_gear WHERE user_id=?),0)""", (uid, uid)).fetchone()[0]


def activity(conn, uid):
    return dict(conn.execute("""SELECT
        (SELECT count(*) FROM driver_visits WHERE user_id=:uid) AS visits,
        (SELECT count(*) FROM trips WHERE user_id=:uid AND destination_id IS NOT NULL) AS plans,
        (SELECT count(*) FROM bookings WHERE user_id=:uid AND state='confirmed') AS confirmed,
        (SELECT count(*) FROM driver_stories WHERE user_id=:uid AND photo IS NOT NULL) AS photos,
        (SELECT count(*) FROM driver_stories WHERE user_id=:uid AND trip_summary IS NOT NULL) AS shares
        """, {"uid": uid}).fetchone())


def state(conn, uid):
    avatar = profile(conn, uid)
    counts = activity(conn, uid)
    claims = dict(conn.execute("SELECT mission,amount FROM driver_claims WHERE user_id=?", (uid,)).fetchall())
    missions = [{"id": key, "label": title, "amount": claims.get(key, amount), "eligible": counts[counter] > 0,
                 "claimed": key in claims} for key, (title, amount, counter) in MISSIONS.items()]
    gear = []
    for row in conn.execute("""SELECT g.id,g.label,g.slot,g.value,g.price,g.active,p.price_paid
        FROM gear_catalog g LEFT JOIN driver_gear p ON p.gear_id=g.id AND p.user_id=?
        WHERE g.active OR p.user_id IS NOT NULL ORDER BY g.price,g.id""", (uid,)):
        gear.append({**dict(row), "owned": row["price_paid"] is not None,
                     "equipped": avatar[row["slot"]] == row["value"]})
    return {"avatar": avatar, "activity": counts, "missions": missions, "balance": wallet(conn, uid), "gear": gear}


@router.get("/me")
def me(user: User):
    with db() as conn:
        return state(conn, user["id"])


@router.patch("/avatar")
def update_profile(body: Profile, user: User):
    uid = user["id"]
    changes = body.model_dump(exclude_unset=True)
    with db(write=True) as conn:
        for slot in FREE.keys() & changes.keys():
            value = changes[slot]
            if value not in FREE[slot] and not conn.execute("""SELECT 1 FROM driver_gear p
                JOIN gear_catalog g ON g.id=p.gear_id WHERE p.user_id=? AND g.slot=? AND g.value=?""",
                (uid, slot, value)).fetchone():
                raise HTTPException(403, "Unlock this gear in the shop first.")
        avatar = profile(conn, uid) | changes
        conn.execute("""INSERT INTO driver_profiles(user_id,handle,suit,hat,back,speech)
            VALUES(:uid,:handle,:suit,:hat,:back,:speech) ON CONFLICT(user_id) DO UPDATE SET
            handle=excluded.handle,suit=excluded.suit,hat=excluded.hat,back=excluded.back,speech=excluded.speech""",
            {**avatar, "uid": uid})
        return state(conn, uid)


def require_destination(conn, destination_id):
    if not conn.execute("SELECT 1 FROM destinations WHERE id=?", (destination_id,)).fetchone():
        raise HTTPException(404, "Destination not found.")


@router.post("/visits/{destination_id}")
def visit(destination_id: str, user: User):
    with db(write=True) as conn:
        require_destination(conn, destination_id)
        conn.execute("INSERT OR IGNORE INTO driver_visits VALUES(?,?)", (user["id"], destination_id))
        return {"visited": True}


@router.put("/claims/{mission}")
def claim(mission: str, user: User):
    if mission not in MISSIONS:
        raise HTTPException(404, "Mission not found.")
    uid = user["id"]
    with db(write=True) as conn:
        if not conn.execute("SELECT 1 FROM driver_claims WHERE user_id=? AND mission=?", (uid, mission)).fetchone():
            _, amount, counter = MISSIONS[mission]
            if not activity(conn, uid)[counter]:
                raise HTTPException(409, "Complete this mission before claiming its coins.")
            conn.execute("INSERT INTO driver_claims VALUES(?,?,?)", (uid, mission, amount))
        return state(conn, uid)


@router.put("/gear/{gear_id}")
def acquire(gear_id: str, user: User, expected_price: Annotated[int | None, Query(ge=1, le=100000)] = None):
    uid = user["id"]
    with db(write=True) as conn:
        if not conn.execute("SELECT 1 FROM driver_gear WHERE user_id=? AND gear_id=?", (uid, gear_id)).fetchone():
            item = conn.execute("SELECT price FROM gear_catalog WHERE id=? AND active=1", (gear_id,)).fetchone()
            if not item:
                raise HTTPException(404, "Gear is unavailable.")
            if expected_price is not None and expected_price != item["price"]:
                raise HTTPException(409, "The price has changed. Reopen rewards to see the current price.")
            if wallet(conn, uid) < item["price"]:
                raise HTTPException(409, "Earn more coins to unlock this gear.")
            conn.execute("INSERT INTO driver_gear VALUES(?,?,?)", (uid, gear_id, item["price"]))
        return state(conn, uid)


@router.patch("/catalog/{gear_id}")
def configure(gear_id: str, body: CatalogChange, user: Admin):
    with db(write=True) as conn:
        item = conn.execute("SELECT * FROM gear_catalog WHERE id=?", (gear_id,)).fetchone()
        if not item:
            raise HTTPException(404, "Gear not found.")
        updated = dict(item) | body.model_dump(exclude_unset=True)
        conn.execute("UPDATE gear_catalog SET label=:label,price=:price,active=:active WHERE id=:id", updated)
        return updated


def normalize_photo(value):
    if value is None:
        return None
    try:
        original = base64.b64decode(value, validate=True)
        with Image.open(io.BytesIO(original), formats=["JPEG"]) as image:
            if image.width > 1024 or image.height > 1024:
                raise ValueError("Invalid dimensions")
            image.load()
            output = io.BytesIO()
            # Fresh pixels discard GPS coordinates, camera metadata and embedded thumbnails.
            clean = Image.new("RGB", image.size)
            clean.paste(image.convert("RGB"))
            clean.save(output, "JPEG", quality=80, optimize=True)
            return output.getvalue()
    except (ValueError, binascii.Error, UnidentifiedImageError, OSError, Image.DecompressionBombError):
        raise HTTPException(422, "Upload a JPEG preview up to 1024 pixels wide and tall.") from None


STORIES = """SELECT s.id,s.caption,s.created_at,s.destination_id,s.trip_summary,d.name AS destination_name,d.country,
    coalesce(p.handle,'Driver ' || substr(s.user_id,1,6)) AS handle,
    coalesce(p.suit,'orange') AS suit,coalesce(p.hat,'cap') AS hat,coalesce(p.back,'none') AS back,
    s.user_id=:uid AS mine,s.photo IS NOT NULL AS has_photo,
    (SELECT count(*) FROM driver_votes v WHERE v.story_id=s.id) AS votes,
    EXISTS(SELECT 1 FROM driver_votes v WHERE v.story_id=s.id AND v.user_id=:uid) AS voted
    FROM driver_stories s JOIN destinations d ON d.id=s.destination_id
    LEFT JOIN driver_profiles p ON p.user_id=s.user_id"""


def public_story(row):
    item = dict(row)
    for flag in ("mine", "has_photo", "voted"):
        item[flag] = bool(item[flag])
    item["trip_summary"] = json.loads(item["trip_summary"]) if item["trip_summary"] else None
    return item


def story_by_id(conn, sid, uid):
    row = conn.execute(STORIES + " WHERE s.id=:sid", {"sid": sid, "uid": uid}).fetchone()
    if not row:
        raise HTTPException(404, "Story not found.")
    return public_story(row)


@router.get("/stories")
def feed(user: User, destination_id: Annotated[str | None, Query(max_length=150)] = None,
         before: Annotated[int | None, Query(ge=1)] = None, limit: Annotated[int, Query(ge=1, le=50)] = 20):
    with db() as conn:
        filters = []
        if destination_id:
            filters.append("s.destination_id=:destination")
        if before:
            filters.append("s.id<:before")
        query = STORIES + (" WHERE " + " AND ".join(filters) if filters else "") + " ORDER BY s.id DESC LIMIT :limit"
        return [public_story(row) for row in conn.execute(query, {"uid": user["id"], "before": before,
                "limit": limit, "destination": destination_id})]


@router.post("/stories", status_code=201)
def publish(body: Story, user: User):
    uid = user["id"]
    digest = hashlib.sha256(body.model_dump_json().encode()).hexdigest()
    photo = normalize_photo(body.photo)
    with db(write=True) as conn:
        existing = conn.execute("SELECT id,request_hash FROM driver_stories WHERE user_id=? AND request_id=?",
                                (uid, str(body.request_id))).fetchone()
        if existing:
            if existing["request_hash"] != digest:
                raise HTTPException(409, "This publishing request already contains a different story.")
            return story_by_id(conn, existing["id"], uid)
        require_destination(conn, body.destination_id)
        summary = None
        if body.trip_id:
            trip = owned_trip(conn, body.trip_id, uid)
            if trip["destination_id"] != body.destination_id:
                raise HTTPException(409, "Choose the saved destination for this trip.")
            summary = json.dumps({"origin": trip["origin"], "party_size": trip["party_size"]})
        cursor = conn.execute("""INSERT INTO driver_stories
            (user_id,destination_id,caption,trip_summary,photo,request_id,request_hash) VALUES(?,?,?,?,?,?,?)""",
            (uid, body.destination_id, body.caption, summary, photo, str(body.request_id), digest))
        return story_by_id(conn, cursor.lastrowid, uid)


@router.get("/stories/{sid}")
def get_story(sid: int, user: User):
    with db() as conn:
        return story_by_id(conn, sid, user["id"])


@router.get("/stories/{sid}/photo")
def story_photo(sid: int, user: User):
    with db() as conn:
        row = conn.execute("SELECT photo FROM driver_stories WHERE id=? AND photo IS NOT NULL", (sid,)).fetchone()
        if not row:
            raise HTTPException(404, "Photo not found.")
        return {"data_url": "data:image/jpeg;base64," + base64.b64encode(row["photo"]).decode("ascii")}


@router.post("/stories/{sid}/match", status_code=201)
def match_story(sid: int, body: Match, user: User):
    uid = user["id"]
    # Derive the new plan ID from this reader and their retry token within this story.
    tid = str(uuid5(NAMESPACE_URL, f"sixt-world/match/{uid}/{sid}/{body.request_id}"))
    with db(write=True) as conn:
        story = story_by_id(conn, sid, uid)
        if not story["trip_summary"]:
            raise HTTPException(409, "This story has no shared trip plan.")
        if not conn.execute("SELECT 1 FROM trips WHERE id=? AND user_id=?", (tid, uid)).fetchone():
            conn.execute("INSERT INTO trips(id,user_id) VALUES(?,?)", (tid, uid))
            facts = {**story["trip_summary"], "destination_id": story["destination_id"], "preferences": ""}
            save_facts(conn, tid, facts, explicit_destination=True)
            save_suggestions(conn, tid, recommendations(conn, facts, []))
        return details(conn, owned_trip(conn, tid, uid))


@router.put("/stories/{sid}/vote")
def vote(sid: int, body: Vote, user: User):
    uid = user["id"]
    with db(write=True) as conn:
        story = story_by_id(conn, sid, uid)
        if story["mine"]:
            raise HTTPException(403, "You can vote on other drivers’ stories.")
        if body.value:
            conn.execute("INSERT OR IGNORE INTO driver_votes VALUES(?,?)", (uid, sid))
        else:
            conn.execute("DELETE FROM driver_votes WHERE user_id=? AND story_id=?", (uid, sid))
        return story_by_id(conn, sid, uid)


@router.delete("/stories/{sid}", status_code=204)
def remove(sid: int, user: User):
    with db(write=True) as conn:
        story = story_by_id(conn, sid, user["id"])
        if not story["mine"] and user["role"] != "admin":
            raise HTTPException(403, "You can only delete your own stories.")
        conn.execute("DELETE FROM driver_stories WHERE id=?", (sid,))
        return Response(status_code=204)

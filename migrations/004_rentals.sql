CREATE TABLE rental_searches (
    id TEXT PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('locations','selection','offers')),
    language TEXT NOT NULL,
    arguments TEXT NOT NULL CHECK(json_valid(arguments)),
    result TEXT NOT NULL CHECK(json_valid(result)),
    created_at INTEGER NOT NULL
);
CREATE INDEX rental_search_trip ON rental_searches(trip_id, created_at);

CREATE TABLE rental_draft_leases (
    search_id TEXT NOT NULL REFERENCES rental_searches(id) ON DELETE CASCADE,
    offer_id TEXT NOT NULL,
    token TEXT NOT NULL,
    lease_until INTEGER NOT NULL,
    PRIMARY KEY(search_id, offer_id)
);

CREATE TABLE bookings (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    trip_id TEXT REFERENCES trips(id) ON DELETE SET NULL,
    search_id TEXT REFERENCES rental_searches(id) ON DELETE SET NULL,
    offer_id TEXT NOT NULL,
    provider_id TEXT NOT NULL UNIQUE,
    reservation_id TEXT UNIQUE,
    currency TEXT,
    language TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    state TEXT NOT NULL CHECK(state IN ('draft','confirming','confirmation_unknown','confirmed',
                                        'cancelling','cancellation_unknown','cancelled')),
    step TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 0,
    lease TEXT,
    lease_until INTEGER,
    result TEXT NOT NULL CHECK(json_valid(result)),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX bookings_owner ON bookings(user_id, updated_at);
CREATE UNIQUE INDEX bookings_chosen_offer ON bookings(search_id,offer_id);
CREATE TABLE booking_events (
    id INTEGER PRIMARY KEY,
    booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    tool TEXT NOT NULL,
    result TEXT NOT NULL CHECK(json_valid(result)),
    UNIQUE(booking_id, revision)
);

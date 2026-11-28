CREATE TABLE trips (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    origin TEXT,
    party_size INTEGER CHECK (party_size BETWEEN 1 AND 1000),
    preferences TEXT NOT NULL DEFAULT '',
    revision INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX trips_owner ON trips(user_id, updated_at DESC);

CREATE TABLE destinations (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(name)) BETWEEN 1 AND 120),
    country TEXT NOT NULL COLLATE NOCASE CHECK(length(trim(country)) BETWEEN 1 AND 100),
    description TEXT NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 1600),
    latitude REAL CHECK(latitude BETWEEN -90 AND 90),
    longitude REAL CHECK(longitude BETWEEN -180 AND 180),
    nearby_origins TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(nearby_origins) AND json_type(nearby_origins)='array'),
    CHECK((latitude IS NULL) = (longitude IS NULL)),
    UNIQUE(name, country)
);

CREATE TABLE trip_messages (
    id INTEGER PRIMARY KEY,
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK(role IN ('user','assistant')),
    content TEXT NOT NULL,
    request_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(trip_id, request_id, role)
);
CREATE INDEX trip_messages_by_trip ON trip_messages(trip_id, id);

CREATE TABLE trip_suggestions (
    trip_id TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    destination_id TEXT NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    PRIMARY KEY(trip_id, destination_id)
);

CREATE TABLE trip_message_leases (
    trip_id TEXT PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    token TEXT NOT NULL,
    expires_at INTEGER NOT NULL
);

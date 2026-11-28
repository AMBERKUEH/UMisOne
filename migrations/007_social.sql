CREATE TABLE driver_profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    handle TEXT NOT NULL CHECK(length(trim(handle)) BETWEEN 1 AND 24),
    suit TEXT NOT NULL DEFAULT 'orange',
    hat TEXT NOT NULL DEFAULT 'cap',
    back TEXT NOT NULL DEFAULT 'none',
    speech TEXT NOT NULL DEFAULT '' CHECK(length(speech) <= 90)
);

CREATE TABLE gear_catalog (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    slot TEXT NOT NULL CHECK(slot IN ('hat','suit','back')),
    value TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price BETWEEN 1 AND 100000),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
    UNIQUE(slot,value)
);
-- Digital avatar cosmetics supplied by this application.
INSERT INTO gear_catalog(id,label,slot,value,price) VALUES
  ('visor','Aero visor','hat','visor',100),
  ('crown','Gold crown','hat','crown',200),
  ('pack','Turbo pack','back','pack',250),
  ('platinum','Platinum suit','suit','purple',150);

CREATE TABLE driver_gear (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    gear_id TEXT NOT NULL REFERENCES gear_catalog(id) ON DELETE RESTRICT,
    price_paid INTEGER NOT NULL CHECK(price_paid > 0),
    PRIMARY KEY(user_id,gear_id)
);
CREATE TABLE driver_claims (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mission TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount > 0),
    PRIMARY KEY(user_id,mission)
);
CREATE TABLE driver_visits (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    destination_id TEXT NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
    PRIMARY KEY(user_id,destination_id)
);
CREATE TABLE driver_stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    destination_id TEXT NOT NULL REFERENCES destinations(id) ON DELETE CASCADE,
    caption TEXT NOT NULL CHECK(length(trim(caption)) BETWEEN 1 AND 600),
    trip_summary TEXT CHECK(trip_summary IS NULL OR json_valid(trip_summary)),
    photo BLOB,
    request_id TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(user_id,request_id)
);
CREATE INDEX driver_stories_destination ON driver_stories(destination_id,id DESC);
CREATE TABLE driver_votes (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    story_id INTEGER NOT NULL REFERENCES driver_stories(id) ON DELETE CASCADE,
    PRIMARY KEY(user_id,story_id)
);
CREATE INDEX driver_votes_story ON driver_votes(story_id);

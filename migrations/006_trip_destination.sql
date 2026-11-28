ALTER TABLE trips ADD COLUMN destination_id TEXT REFERENCES destinations(id) ON DELETE SET NULL;
CREATE INDEX trips_selected_destination ON trips(destination_id) WHERE destination_id IS NOT NULL;

-- Foreign key actions and catalog edits can clear a selection outside a normal trip edit.
CREATE TRIGGER trip_selection_revision AFTER UPDATE OF destination_id ON trips
WHEN OLD.destination_id IS NOT NEW.destination_id AND OLD.revision = NEW.revision
BEGIN
    UPDATE trips SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
    WHERE id = NEW.id;
END;

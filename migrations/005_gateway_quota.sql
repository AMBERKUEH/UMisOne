CREATE TABLE gateway_usage (
    id INTEGER PRIMARY KEY,
    sent_at REAL NOT NULL,
    budget INTEGER NOT NULL CHECK(budget > 0)
);
CREATE INDEX gateway_usage_expiry ON gateway_usage(sent_at);

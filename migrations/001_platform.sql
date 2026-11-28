CREATE TABLE rate_windows (
    bucket TEXT NOT NULL,
    window INTEGER NOT NULL,
    hits INTEGER NOT NULL CHECK(hits >= 1),
    PRIMARY KEY(bucket,window)
) WITHOUT ROWID;
CREATE INDEX rate_windows_expiry ON rate_windows(window);

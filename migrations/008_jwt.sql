CREATE TABLE jwt_signer (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    secret BLOB NOT NULL CHECK(length(secret) = 48)
);
INSERT INTO jwt_signer(id, secret) VALUES(1, randomblob(48));

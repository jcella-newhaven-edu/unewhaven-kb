BEGIN;

-- Today's search-miss labels per client, so each client counts once per label and can add only a
-- few labels a day. Client hashes use a key held only in app memory and are kept for one day.
CREATE TABLE IF NOT EXISTS search_no_result_clients (
    query_date date NOT NULL,
    client_hash bytea NOT NULL CHECK (octet_length(client_hash) = 32),
    query text NOT NULL CHECK (char_length(query) BETWEEN 2 AND 64),
    PRIMARY KEY (query_date, client_hash, query)
);

COMMIT;

BEGIN;

CREATE TABLE IF NOT EXISTS search_no_result_daily (
    query_date date NOT NULL,
    query text NOT NULL CHECK (char_length(query) BETWEEN 2 AND 64),
    hits integer NOT NULL DEFAULT 1 CHECK (hits BETWEEN 1 AND 1000000),
    PRIMARY KEY (query_date, query)
);

COMMIT;

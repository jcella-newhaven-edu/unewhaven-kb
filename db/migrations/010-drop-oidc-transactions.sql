BEGIN;

-- Sign-in now keeps its in-progress state in an encrypted cookie, so this table is unused.
DROP INDEX IF EXISTS admin_oidc_transactions_expires_at;
DROP TABLE IF EXISTS admin_oidc_transactions;

COMMIT;

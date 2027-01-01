# Database migrations

`db/schema.sql` is the complete schema. This directory holds schema changes made after it, for databases that already exist.

To change the schema:

1. Add a file here named `NNN-description.sql`: three digits from `001` to `998` (the database image installs the schema as `000` and the seed as `999`), then lowercase letters, digits and hyphens. Use the next number after the highest one here (the next is `025`), so a new file never has the name of one an existing database already ran and runs after the migrations it may depend on. Nothing checks for a repeated number, so look before choosing one.
2. Make it idempotent and safe to run again, like `db/schema.sql`: `CREATE ... IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE`, constraints added in a guarded `DO` block, and data changes that leave rows already in shape alone. Wrap it in `BEGIN;` and `COMMIT;`.
3. Make the same change in `db/schema.sql`, so fresh databases get it.

A fresh database runs `db/schema.sql`, then every `*.sql` file here in name order, then the seed. An existing database runs the files here in name order, as described in the README. Only `*.sql` files run, so this file is ignored.

Keep this file. Git doesn't store empty directories, and `db/Dockerfile` and the database tests expect this directory to exist.

The migrations up to `024` were folded into `db/schema.sql` before the first production database was created, so production starts from `db/schema.sql` alone. A database created before then must have run all of them, up to `024-article-audience.sql`, before it uses this version; the dev database, the only one that existed, has. The next number stays `025`, so a new file never has the name of one the dev database already ran.

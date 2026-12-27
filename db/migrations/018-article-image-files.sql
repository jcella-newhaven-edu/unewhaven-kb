-- Image bytes move from article_images.content to files in the image store, and each row records the
-- stored bytes' size, SHA-256 and pixel size. Existing rows keep their content until the app moves it
-- at startup; their size and checksum are filled in here. Same definition as in db/schema.sql.
BEGIN;

ALTER TABLE article_images
    ADD COLUMN IF NOT EXISTS byte_size integer CHECK (byte_size BETWEEN 1 AND 5242880),
    ADD COLUMN IF NOT EXISTS sha256 bytea CHECK (octet_length(sha256) = 32),
    ADD COLUMN IF NOT EXISTS width integer CHECK (width > 0),
    ADD COLUMN IF NOT EXISTS height integer CHECK (height > 0);

-- The length check on content stays, and passes for NULL.
ALTER TABLE article_images ALTER COLUMN content DROP NOT NULL;

UPDATE article_images
SET byte_size = octet_length(content), sha256 = sha256(content)
WHERE content IS NOT NULL AND (byte_size IS NULL OR sha256 IS NULL);

DO $image_files$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'article_images'::regclass AND conname = 'article_images_bytes_known'
    ) THEN
        ALTER TABLE article_images ADD CONSTRAINT article_images_bytes_known
            CHECK (content IS NOT NULL OR (byte_size IS NOT NULL AND sha256 IS NOT NULL));
    END IF;
END;
$image_files$;

COMMIT;

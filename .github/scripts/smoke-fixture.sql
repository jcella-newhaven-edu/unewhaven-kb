-- An old URL for the seeded article, so the smoke test can check its permanent redirect.
INSERT INTO article_slug_redirects (old_slug, article_slug)
VALUES ('ci-old-reset-password', 'cloud-dev-reset-password')
ON CONFLICT (old_slug) DO NOTHING;

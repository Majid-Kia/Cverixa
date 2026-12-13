-- A scan is one moment of discovery. Listings were stamped with the time each row was saved, which
-- ordered the listings of one scan by save order instead of by anything shown to the owner. Listings
-- found by the same scan now share that scan's start time. "createdAt" still holds when each row was saved.
UPDATE "JobListing" AS listing
SET "discoveredAt" = scan."startedAt"
FROM "JobScan" AS scan
WHERE listing."firstScanId" = scan."id";

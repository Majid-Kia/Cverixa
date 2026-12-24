-- Freshness and language of listings.
-- Preferences: how old a posting may be, and whether only English postings are kept.
ALTER TABLE "JobSearchPreferences" ADD COLUMN "maxPostingAgeDays" INTEGER NOT NULL DEFAULT 30;
ALTER TABLE "JobSearchPreferences" ADD COLUMN "englishOnly" BOOLEAN NOT NULL DEFAULT true;

-- Listings: when the source stopped listing the posting, the language it is written in and a
-- language other than English it requires. "language" stays NULL for existing listings until the
-- application has read their text, which it does the next time the Job Scanner is opened or runs.
ALTER TABLE "JobListing" ADD COLUMN "closedAt" TIMESTAMP(3);
ALTER TABLE "JobListing" ADD COLUMN "language" TEXT;
ALTER TABLE "JobListing" ADD COLUMN "languageRequirement" TEXT;

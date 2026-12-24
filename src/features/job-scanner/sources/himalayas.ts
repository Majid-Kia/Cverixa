import { z } from "zod";
import { countryName } from "../countries";
import { searchTerms } from "../text";
import type { AutomaticSource, SourceJob } from "./types";

/**
 * Himalayas remote jobs API (https://himalayas.app/api): a free public JSON
 * API that needs no key, with a search by keyword and country sorted by
 * recency. Its terms ask for a visible link to the job on Himalayas, for jobs
 * to be shown only in the application that fetched them, and for expired jobs
 * to be removed. Each listing therefore links to its Himalayas page (where the
 * application link is), nothing is passed on, and postings past their expiry
 * date are dropped.
 *
 * The search is broad: a query for "Frontend Engineer" returns thousands of loosely related
 * postings (full-stack, "developer" as well as "engineer"), newest first, so most results are
 * filtered out by title afterwards and only the newest pages are worth reading.
 *
 * Results come 20 to a page and the search takes one country at a time. With
 * up to three target countries each is searched on its own, which finds the
 * most; with more, the newest results worldwide are read and filtered by
 * country afterwards.
 */
const configSchema = z.object({
  /** Result pages of 20 postings read per search, newest first. */
  maxPages: z.coerce.number().int().min(1).max(5).default(3),
});
type Config = z.infer<typeof configSchema>;

/** Searches per scan. The owner's titles are reduced to the distinct ones first. */
const MAX_TERMS = 6;
const MAX_COUNTRIES = 3;
const MAX_REQUESTS = 24;
/** Countries named in a listing's location; a posting open to forty countries names these and counts the rest. */
const MAX_NAMED_COUNTRIES = 4;

/** "Remote - Germany, Austria, Belgium, Denmark and 36 more countries", the owner's countries first. */
function remoteLocation(restrictions: string[], preferred: Set<string>): string {
  if (restrictions.length === 0) return "Remote - Worldwide";
  if (restrictions.length <= MAX_NAMED_COUNTRIES) return `Remote - ${restrictions.join(", ")}`;
  const isPreferred = (name: string) => preferred.has(name.toLowerCase());
  const named = [...restrictions.filter(isPreferred), ...restrictions.filter((name) => !isPreferred(name))].slice(
    0,
    MAX_NAMED_COUNTRIES,
  );
  return `Remote - ${named.join(", ")} and ${restrictions.length - named.length} more countries`;
}

const responseSchema = z.object({
  jobs: z.array(
    z.object({
      guid: z.string().min(1),
      title: z.string().default(""),
      companyName: z.string().default(""),
      locationRestrictions: z.array(z.string()).nullish(),
      description: z.string().nullish(),
      /** Unix time in seconds. */
      pubDate: z.number().nullish(),
      expiryDate: z.number().nullish(),
    }),
  ),
});

const seconds = (value: number | null | undefined): Date | null => {
  if (!value) return null;
  const date = new Date(value * 1000);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const himalayasSource: AutomaticSource<Config> = {
  id: "himalayas",
  displayName: "Himalayas",
  mode: "automatic",
  verified: true,
  enabledByDefault: true,
  homepage: "https://himalayas.app",
  description:
    "Remote-only job board with a free public search API. Used only when Remote is among your work arrangements; a listing is kept when the countries it is open to include one of yours.",
  attribution: "Source: Himalayas. Listings link to the job on himalayas.app, as its API terms require.",
  allowedHosts: ["himalayas.app"],
  // Answers are cached at the source for about 15 minutes; reading more often returns the same data.
  limits: { maxRequestsPerScan: MAX_REQUESTS, minIntervalMinutes: 60, timeoutMs: 30_000 },
  configSchema,
  defaultConfig: { maxPages: 3 },
  unavailableReason: (query) =>
    query.workArrangements.length > 0 && !query.workArrangements.includes("remote")
      ? "Remote work is not among your work arrangements."
      : null,
  async fetchJobs(query, config, { http }) {
    const terms = searchTerms(query.keywords).slice(0, MAX_TERMS);
    const countries: Array<string | null> =
      query.countries.length > 0 && query.countries.length <= MAX_COUNTRIES ? query.countries : [null];
    const now = Date.now();
    const preferred = new Set(query.countries.map((code) => countryName(code).toLowerCase()));
    const found = new Map<string, SourceJob>();
    let requests = 0;

    search: for (const term of terms) {
      for (const country of countries) {
        for (let page = 1; page <= config.maxPages; page += 1) {
          if (requests >= MAX_REQUESTS) break search;
          const url = new URL("https://himalayas.app/jobs/api/search");
          url.searchParams.set("q", term);
          url.searchParams.set("sort", "recent");
          // Data-labelling gig work listed as engineering roles.
          url.searchParams.set("ai_training", "hide");
          if (country) url.searchParams.set("country", country);
          url.searchParams.set("page", String(page));
          requests += 1;
          const body = responseSchema.parse(await http.getJson(url.toString()));
          let reachedOld = false;
          for (const job of body.jobs) {
            const postedAt = seconds(job.pubDate);
            if (query.postedAfter && postedAt && postedAt < query.postedAfter) reachedOld = true;
            const expires = seconds(job.expiryDate);
            if (expires && expires.getTime() < now) continue;
            const restrictions = (job.locationRestrictions ?? []).filter(Boolean);
            if (found.has(job.guid)) continue;
            found.set(job.guid, {
              // The path of the job on Himalayas: stable, and shorter than the full address.
              externalId: job.guid.replace(/^https?:\/\/[^/]+\//i, "").slice(0, 200),
              url: job.guid,
              title: job.title.trim(),
              company: job.companyName.trim(),
              location: remoteLocation(restrictions, preferred),
              countryHints: restrictions,
              workArrangement: "remote",
              descriptionHtml: job.description ?? "",
              postedAt,
            });
          }
          // Newest first: once a page reaches postings older than the limit, later pages are older still.
          if (body.jobs.length === 0 || reachedOld) break;
        }
      }
    }
    return { jobs: [...found.values()], warnings: [] };
  },
};

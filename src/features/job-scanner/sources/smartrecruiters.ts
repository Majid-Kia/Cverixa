import { z } from "zod";
import type { ListingArrangement } from "../constants";
import { normalizeLanguageHint } from "../language";
import { matchKeywords } from "../text";
import { boards, boardsConfigSchema, collectBoards, type BoardResult, type BoardsConfig } from "./boards";
import { sourceErrorMessage } from "./http";
import type { AutomaticSource, SourceJob } from "./types";

/**
 * SmartRecruiters Posting API: the public, unauthenticated endpoint behind a
 * company's SmartRecruiters career page
 * (https://developers.smartrecruiters.com/docs/posting-api). Like Greenhouse
 * and Ashby it has no search across companies, so the owner lists the
 * companies to follow.
 *
 * The list of a company's postings carries the title, place, language and
 * release date but not the text; the text is one more request per posting. The
 * adapter therefore reads the text only of postings that can pass the owner's
 * filters on what the list already says (title, age, country, language). The
 * others are returned without text and are left out by the same filters in the
 * pipeline, so they are still counted and explained in the scan history.
 */
const PAGE_SIZE = 100;
/** Pages of the list read per company. A company with more open postings is read partially. */
const MAX_PAGES_PER_BOARD = 10;
/** Posting texts read per scan, one request each. */
const MAX_DETAILS_PER_SCAN = 40;

const listSchema = z.object({
  totalFound: z.number().nullish(),
  content: z.array(
    z.object({
      id: z.union([z.string(), z.number()]).transform(String),
      name: z.string().default(""),
      releasedDate: z.string().nullish(),
      company: z.object({ name: z.string().nullish() }).partial().nullish(),
      location: z
        .object({
          city: z.string().nullish(),
          region: z.string().nullish(),
          country: z.string().nullish(),
          remote: z.boolean().nullish(),
          hybrid: z.boolean().nullish(),
          fullLocation: z.string().nullish(),
        })
        .partial()
        .nullish(),
      language: z.object({ code: z.string().nullish() }).partial().nullish(),
    }),
  ),
});

const section = z.object({ title: z.string().nullish(), text: z.string().nullish() }).partial().nullish();
const detailSchema = z.object({
  postingUrl: z.string().nullish(),
  applyUrl: z.string().nullish(),
  jobAd: z
    .object({
      sections: z
        .object({
          companyDescription: section,
          jobDescription: section,
          qualifications: section,
          additionalInformation: section,
        })
        .partial()
        .nullish(),
    })
    .partial()
    .nullish(),
});

type Posting = z.infer<typeof listSchema>["content"][number];

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function arrangement(location: Posting["location"]): ListingArrangement {
  if (location?.remote) return "remote";
  if (location?.hybrid) return "hybrid";
  return "unknown";
}

function describe(detail: z.infer<typeof detailSchema>): string {
  const sections = detail.jobAd?.sections;
  return [
    sections?.companyDescription,
    sections?.jobDescription,
    sections?.qualifications,
    sections?.additionalInformation,
  ]
    .filter((part) => part?.text?.trim())
    .map((part) => `<h2>${part?.title ?? ""}</h2>\n${part?.text ?? ""}`)
    .join("\n");
}

/** Companies that published openings through SmartRecruiters when last checked (December 2026). */
const DEFAULT_BOARDS = boards(
  "Wise",
  ["DeliveryHero", "Delivery Hero"],
  ["Sixt", "SIXT"],
  ["AboutYouGmbH", "About You"],
  "Sportradar",
  "Swissquote",
  "Grab",
  "Experian",
);

export const smartRecruitersSource: AutomaticSource<BoardsConfig> = {
  id: "smartrecruiters",
  displayName: "SmartRecruiters boards",
  mode: "automatic",
  verified: true,
  enabledByDefault: true,
  homepage: "https://www.smartrecruiters.com",
  description:
    "Career pages of companies that hire through SmartRecruiters, read from its public Posting API. You choose which companies to follow.",
  attribution: "Listings link to the company's own posting.",
  allowedHosts: ["api.smartrecruiters.com"],
  limits: { maxRequestsPerScan: 160, minIntervalMinutes: 0, timeoutMs: 30_000 },
  configSchema: boardsConfigSchema,
  defaultConfig: { boards: DEFAULT_BOARDS },
  unavailableReason: (_query, config) =>
    config.boards.length === 0 ? "No company boards are configured for this source." : null,
  async fetchJobs(query, config, { http }) {
    let detailsLeft = MAX_DETAILS_PER_SCAN;
    return collectBoards(config.boards, async (board): Promise<BoardResult> => {
      const company = encodeURIComponent(board.slug);
      const postings: Posting[] = [];
      let complete = false;
      for (let page = 0; page < MAX_PAGES_PER_BOARD; page += 1) {
        const url = `https://api.smartrecruiters.com/v1/companies/${company}/postings?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`;
        const body = listSchema.parse(await http.getJson(url));
        postings.push(...body.content);
        if (body.content.length < PAGE_SIZE || postings.length >= (body.totalFound ?? Infinity)) {
          complete = true;
          break;
        }
      }

      const jobs: SourceJob[] = [];
      const warnings: string[] = [];
      let waiting = 0;
      for (const posting of postings) {
        const title = posting.name.trim();
        const country = (posting.location?.country ?? "").toUpperCase();
        const postedAt = parseDate(posting.releasedDate);
        const language = normalizeLanguageHint(posting.language?.code);
        const job: SourceJob = {
          externalId: `${board.slug}:${posting.id}`,
          url: `https://jobs.smartrecruiters.com/${company}/${encodeURIComponent(posting.id)}`,
          title,
          company: posting.company?.name?.trim() || board.name,
          location:
            posting.location?.fullLocation?.replace(/\s*,\s*,\s*/g, ", ").trim() ||
            [posting.location?.city, posting.location?.region].filter(Boolean).join(", "),
          countryHints: country ? [country] : [],
          workArrangement: arrangement(posting.location),
          descriptionText: "",
          postedAt,
          language,
        };
        // What the list already says decides whether the text is worth a request.
        const wanted =
          matchKeywords(title, query.keywords).length > 0 &&
          (!query.postedAfter || !postedAt || postedAt >= query.postedAfter) &&
          (!query.englishOnly || !language || language === "en") &&
          (query.countries.length === 0 ||
            !country ||
            query.countries.includes(country) ||
            Boolean(posting.location?.remote));
        if (!wanted) {
          jobs.push(job);
          continue;
        }
        if (detailsLeft <= 0) {
          // Left out entirely: a listing without its text could not be classified or scored.
          waiting += 1;
          complete = false;
          continue;
        }
        detailsLeft -= 1;
        try {
          const detail = detailSchema.parse(
            await http.getJson(
              `https://api.smartrecruiters.com/v1/companies/${company}/postings/${encodeURIComponent(posting.id)}`,
            ),
          );
          jobs.push({
            ...job,
            url: detail.postingUrl || job.url,
            applyUrl: detail.applyUrl ?? null,
            descriptionText: undefined,
            descriptionHtml: describe(detail),
          });
        } catch (error) {
          complete = false;
          warnings.push(`"${title.slice(0, 80)}" could not be read: ${sourceErrorMessage(error)}`);
        }
      }
      if (waiting > 0) {
        warnings.push(
          `${waiting} matching posting${waiting === 1 ? " was" : "s were"} left for a later scan: at most ${MAX_DETAILS_PER_SCAN} posting texts are read per scan.`,
        );
      }
      return { jobs, complete, warnings };
    });
  },
};

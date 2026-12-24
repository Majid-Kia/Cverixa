import { describe, expect, it } from "vitest";
import {
  detectLanguage,
  isEnglishOrUndetermined,
  languageName,
  readLanguage,
  requiredLanguages,
} from "@/features/job-scanner/language";
import { postingCutoff, processSourceJob, type ListingFilters } from "@/features/job-scanner/pipeline";
import type { SourceJob } from "@/features/job-scanner/sources/types";
import { searchTerms } from "@/features/job-scanner/text";

const ENGLISH =
  "We are looking for a Senior Frontend Engineer to join our product team in Amsterdam. You will work with designers and backend engineers to build the tools that our customers use every day. You have at least five years of experience with React and TypeScript, and you care about accessibility and performance. We offer a competitive salary, a relocation package and visa sponsorship for candidates who are moving to the Netherlands.";
const DUTCH =
  "Wij zoeken een Senior Frontend Engineer voor ons productteam in Amsterdam. Je werkt samen met ontwerpers en backend engineers aan de tools die onze klanten elke dag gebruiken. Je hebt minimaal vijf jaar ervaring met React en TypeScript en je vindt toegankelijkheid en performance belangrijk. Wij bieden een marktconform salaris, een goede pensioenregeling en de mogelijkheid om gedeeltelijk thuis te werken.";
const GERMAN =
  "Wir suchen einen Senior Frontend Engineer (m/w/d) für unser Produktteam in Berlin. Du arbeitest gemeinsam mit Designern und Backend-Entwicklern an den Werkzeugen, die unsere Kunden jeden Tag nutzen. Du hast mindestens fünf Jahre Erfahrung mit React und TypeScript und legst Wert auf Barrierefreiheit und Performance. Wir bieten ein attraktives Gehalt, flexible Arbeitszeiten und die Möglichkeit, teilweise von zu Hause zu arbeiten.";
const JAPANESE =
  "私たちは東京のプロダクトチームでシニアフロントエンドエンジニアを募集しています。ReactとTypeScriptの経験が5年以上ある方を歓迎します。デザイナーやバックエンドエンジニアと協力して、お客様が毎日使うツールを開発します。";

describe("the language a posting is written in", () => {
  it("tells English from Dutch, German and Japanese", () => {
    expect(detectLanguage(ENGLISH)).toBe("en");
    expect(detectLanguage(DUTCH)).toBe("nl");
    expect(detectLanguage(GERMAN)).toBe("de");
    expect(detectLanguage(JAPANESE)).toBe("ja");
  });

  it("does not take an English company blurb in front of a German posting for an English posting", () => {
    const blurb = "About us: we are a fast growing company with offices in Berlin and Munich and we love what we do.";
    expect(detectLanguage(`${blurb} ${GERMAN} ${GERMAN}`)).toBe("de");
  });

  it("does not guess from a few words, and then goes by what the source says", () => {
    expect(detectLanguage("React role in New York.")).toBe("unknown");
    expect(detectLanguage("React rol in Utrecht.", "nl-NL")).toBe("nl");
    // A posting too short to judge is kept: leaving out a job by mistake costs more than showing one.
    expect(isEnglishOrUndetermined("unknown")).toBe(true);
    expect(isEnglishOrUndetermined("en")).toBe(true);
    expect(isEnglishOrUndetermined("nl")).toBe(false);
    expect(isEnglishOrUndetermined("other")).toBe(false);
  });

  it("goes by the text, not by the label of the source, when there is enough text", () => {
    expect(detectLanguage(ENGLISH, "nl")).toBe("en");
    expect(detectLanguage(DUTCH, "en")).toBe("nl");
  });

  it("names the languages it shows", () => {
    expect(languageName("nl")).toBe("Dutch");
    expect(languageName("other")).toBeNull();
  });
});

describe("languages a posting requires", () => {
  it.each([
    ["Fluent in Dutch and English.", ["Dutch"]],
    ["You speak fluent German (C1) and good English.", ["German"]],
    ["Business-level Japanese is required.", ["Japanese"]],
    ["Dutch language skills are a must.", ["Dutch"]],
    ["Professional proficiency in Dutch", ["Dutch"]],
    ["Languages: English, Dutch", ["Dutch"]],
    ["Native Polish speaker with strong English skills.", ["Polish"]],
  ])("reads %j as a requirement", (sentence, expected) => {
    expect(requiredLanguages(sentence)).toEqual(expected);
  });

  it.each([
    "Fluency in English is required. German is a plus.",
    "Our team speaks English; knowledge of Dutch is nice to have.",
    "Excellent command of English or German.",
    "French, German or Spanish is a plus.",
    "French, German or Spanish is not a requirement.",
    "We work in English. Our offices are in the German capital.",
    "You polish our design system components until they shine.",
  ])("does not read %j as a requirement", (sentence) => {
    expect(requiredLanguages(sentence)).toEqual([]);
  });

  it("reads a requirement stated in the title", () => {
    expect(requiredLanguages("React and TypeScript.", "German-speaking Frontend Engineer")).toEqual(["German"]);
    expect(requiredLanguages("React and TypeScript.", "Frontend Engineer (Dutch speaking)")).toEqual(["Dutch"]);
    expect(requiredLanguages("React and TypeScript.", "Frontend Engineer, Polish market")).toEqual([]);
  });

  it("reports the language and the requirement of a posting together", () => {
    expect(readLanguage({ title: "Frontend Engineer", description: `${ENGLISH} Fluent Dutch is required.` })).toEqual({
      language: "en",
      requirement: "Dutch",
    });
    // A posting in Dutch is left out for its language; no requirement is looked for in it.
    expect(readLanguage({ title: "Frontend Engineer", description: DUTCH })).toEqual({
      language: "nl",
      requirement: null,
    });
  });
});

describe("filtering postings by language and age", () => {
  const filters: ListingFilters = {
    keywords: ["Frontend Engineer"],
    countries: ["NL", "DE"],
    workArrangements: [],
    requireSponsorship: false,
    excludeWorkAuthRequired: false,
    excludeNoSponsorship: false,
    maxPostingAgeDays: 30,
    englishOnly: true,
  };
  const now = new Date("2026-12-01T12:00:00Z");
  const job = (overrides: Partial<SourceJob> = {}): SourceJob => ({
    externalId: "1",
    url: "https://boards.example.com/acme/jobs/1",
    title: "Senior Frontend Engineer",
    company: "Acme BV",
    location: "Amsterdam, Netherlands",
    descriptionText: ENGLISH,
    postedAt: new Date("2026-11-20T09:00:00Z"),
    ...overrides,
  });
  const process = (overrides: Partial<SourceJob>, patch: Partial<ListingFilters> = {}) =>
    processSourceJob(job(overrides), { id: "test", label: "Test" }, { ...filters, ...patch }, now);

  it("keeps a recent posting in English and records its language", () => {
    const result = process({});
    expect(result.kind).toBe("keep");
    if (result.kind !== "keep") return;
    expect(result.candidate).toMatchObject({ language: "en", languageRequirement: null });
  });

  it.each([
    [{ descriptionText: DUTCH }, "not_english"],
    [{ descriptionText: GERMAN, location: "Berlin, Germany" }, "not_english"],
    [{ descriptionText: `${ENGLISH} You are fluent in Dutch and English.` }, "language_required"],
    [{ title: "Dutch-speaking Frontend Engineer" }, "language_required"],
    [{ postedAt: new Date("2026-10-31T09:00:00Z") }, "too_old"],
  ])("leaves out %j because of %s", (overrides, reason) => {
    const result = process(overrides);
    expect(result).toEqual({ kind: "skip", reason });
  });

  it("keeps those postings, with what was read, when the owner turns the filters off", () => {
    const dutch = process({ descriptionText: DUTCH }, { englishOnly: false });
    expect(dutch.kind === "keep" && dutch.candidate.language).toBe("nl");
    const required = process(
      { descriptionText: `${ENGLISH} You are fluent in Dutch and English.` },
      { englishOnly: false },
    );
    expect(required.kind === "keep" && required.candidate.languageRequirement).toBe("Dutch");
    expect(process({ postedAt: new Date("2025-01-01T00:00:00Z") }, { maxPostingAgeDays: 0 }).kind).toBe("keep");
  });

  it("keeps a posting without a date, which cannot be judged", () => {
    expect(process({ postedAt: undefined }).kind).toBe("keep");
    expect(process({ postedAt: new Date("not a date") }).kind).toBe("keep");
  });

  it("counts the limit in whole days back from now", () => {
    expect(postingCutoff(30, now)?.toISOString()).toBe("2026-11-01T12:00:00.000Z");
    expect(postingCutoff(0, now)).toBeNull();
  });
});

describe("titles sent to a source's search", () => {
  it("searches the broadest titles only, without exclusions or punctuation", () => {
    expect(
      searchTerms([
        "Frontend Engineer",
        "Senior Frontend Engineer",
        "frontend developer",
        "React Developer",
        "-React Native",
        "Software Engineer (Frontend)",
      ]),
    ).toEqual(["Frontend Engineer", "React Developer"]);
    expect(searchTerms(["Software Engineer (Frontend)"])).toEqual(["Software Engineer Frontend"]);
    expect(searchTerms(["-Native"])).toEqual([]);
  });
});

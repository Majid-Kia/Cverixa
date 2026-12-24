import { arbeitnowSource } from "./arbeitnow";
import { ashbySource } from "./ashby";
import { demoSource, isDemoSourceEnabled } from "./demo";
import { euresSource, IMPORT_HOSTS, indeedSource, linkedinSource, welcomeToTheJungleSource } from "./external-links";
import { greenhouseSource } from "./greenhouse";
import { himalayasSource } from "./himalayas";
import { leverSource } from "./lever";
import { smartRecruitersSource } from "./smartrecruiters";
import type { AutomaticSource, JobSource, LinkOnlySource } from "./types";

/**
 * Every job source the scanner knows. Adding a source means adding an adapter
 * here; the scan pipeline, settings and history work from this list and have
 * no knowledge of any particular source.
 */
export const AUTOMATIC_SOURCES: AutomaticSource[] = [
  greenhouseSource,
  ashbySource,
  smartRecruitersSource,
  leverSource,
  arbeitnowSource,
  himalayasSource,
  // Invented postings for demos and browser tests; present only when explicitly switched on.
  ...(isDemoSourceEnabled() ? [demoSource] : []),
] as AutomaticSource[];

export const LINK_ONLY_SOURCES: LinkOnlySource[] = [
  linkedinSource,
  indeedSource,
  euresSource,
  welcomeToTheJungleSource,
];

export const JOB_SOURCES: JobSource[] = [...AUTOMATIC_SOURCES, ...LINK_ONLY_SOURCES];

/**
 * Sources that were scanned by an earlier version. Their listings are kept, so their names are too.
 * Remotive was retired when its public feed shrank to a dozen postings.
 */
const RETIRED_SOURCES: Record<string, string> = { remotive: "Remotive" };

/** Source id given to postings the owner imported from a site without an adapter. */
export const MANUAL_SOURCE_ID = "manual";

export function getAutomaticSource(id: string): AutomaticSource | null {
  return AUTOMATIC_SOURCES.find((source) => source.id === id) ?? null;
}

export function sourceLabel(id: string): string {
  if (id === MANUAL_SOURCE_ID) return "Imported";
  return (
    JOB_SOURCES.find((source) => source.id === id)?.displayName ??
    IMPORT_HOSTS.find((host) => host.sourceId === id)?.label ??
    RETIRED_SOURCES[id] ??
    id
  );
}

/** The source a manually imported posting belongs to, from the host of its URL. */
export function sourceIdForHost(hostname: string): string {
  return IMPORT_HOSTS.find((host) => host.pattern.test(hostname))?.sourceId ?? MANUAL_SOURCE_ID;
}

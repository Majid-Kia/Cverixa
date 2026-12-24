import { expect, it } from "vitest";
import { RESUME_TAILORING_MIN_TIMEOUT_MS, resumeTailoringTimeoutMs } from "@/features/resume-tailoring/timeout";

it("gives resume drafting 300 seconds when no timeout is saved and the server default is shorter", () => {
  expect(RESUME_TAILORING_MIN_TIMEOUT_MS).toBe(300_000);
  expect(resumeTailoringTimeoutMs(undefined, 120_000)).toBe(300_000);
});

it("keeps a server default that is longer than the minimum", () => {
  expect(resumeTailoringTimeoutMs(undefined, 600_000)).toBe(600_000);
});

it("uses the timeout saved in AI Settings as it is, shorter or longer", () => {
  expect(resumeTailoringTimeoutMs(60_000, 120_000)).toBe(60_000);
  expect(resumeTailoringTimeoutMs(450_000, 120_000)).toBe(450_000);
});

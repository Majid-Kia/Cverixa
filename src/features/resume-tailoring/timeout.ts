/**
 * Drafting a tailored resume sends the whole profile and returns the longest
 * output of any AI task, so it gets more time than the server default allows
 * other requests.
 */
export const RESUME_TAILORING_MIN_TIMEOUT_MS = 300_000;

/**
 * Time allowed for the resume drafting request. A timeout saved for the
 * provider in AI Settings is used as it is; without one the request gets the
 * server default, raised to the minimum above when the default is shorter.
 */
export function resumeTailoringTimeoutMs(savedTimeoutMs: number | undefined, serverDefaultMs: number): number {
  return savedTimeoutMs ?? Math.max(serverDefaultMs, RESUME_TAILORING_MIN_TIMEOUT_MS);
}

/**
 * True the first time a key is seen since the app started. A helper process that dies at
 * every restart (a GPU process on a failing driver went down 32 times in 34 seconds,
 * Sentry X-DISPATCH-3V) is then filed once and only logged after that.
 */
export function createOncePerSession(): (key: string) => boolean {
  const seen = new Set<string>();
  return (key) => {
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
}

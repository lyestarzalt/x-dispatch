/**
 * What a query says when it reaches the database after the app closed it. On quit (the
 * last window closed, an update restarting the app) the database is closed while a
 * request may still be running, for instance a route waiting on the network; that request
 * then fails with one of these (Sentry X-DISPATCH-AN, BM, BA, 6P). Nothing went wrong for
 * the pilot, so the report is dropped, but only once the database was closed on purpose:
 * the same message before that is a real startup fault and is still filed.
 */
const DB_CLOSED_MESSAGE_PATTERN =
  /Database not initialized\. Call initDb\(\) first|database is not open/;

interface CapturedEvent {
  message?: string;
  exception?: { values?: { value?: string }[] };
}

/** True when the event only says that a query ran after the database was closed for quitting. */
export function isDbClosedEvent(event: CapturedEvent, dbClosedOnPurpose: boolean): boolean {
  if (!dbClosedOnPurpose) return false;
  if (event.message && DB_CLOSED_MESSAGE_PATTERN.test(event.message)) return true;
  return Boolean(
    event.exception?.values?.some(
      (value) => value.value && DB_CLOSED_MESSAGE_PATTERN.test(value.value)
    )
  );
}

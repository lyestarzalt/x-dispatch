import { describe, expect, it } from 'vitest';
import { isDbClosedEvent } from './dbClosedErrors';

const notInitialized = {
  exception: { values: [{ value: 'Database not initialized. Call initDb() first.' }] },
};

describe('isDbClosedEvent', () => {
  it('drops a query that ran after the database was closed for quitting', () => {
    expect(isDbClosedEvent(notInitialized, true)).toBe(true);
    expect(
      isDbClosedEvent({ exception: { values: [{ value: 'database is not open' }] } }, true)
    ).toBe(true);
  });

  it('drops the same failure reported from the window', () => {
    const fromWindow = {
      exception: {
        values: [
          {
            value:
              "Error invoking remote method 'get-airport-data': Error: Database not initialized. Call initDb() first.",
          },
        ],
      },
    };
    expect(isDbClosedEvent(fromWindow, true)).toBe(true);
  });

  it('keeps it while the database was never closed: that is a startup fault', () => {
    expect(isDbClosedEvent(notInitialized, false)).toBe(false);
  });

  it('keeps every other error', () => {
    expect(isDbClosedEvent({ exception: { values: [{ value: 'SQLITE_CORRUPT' }] } }, true)).toBe(
      false
    );
    expect(isDbClosedEvent({}, true)).toBe(false);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import type { FlightSummary, LandingReport } from '@/types/flightRecorder';
import { useFlightRecorderStore } from './flightRecorderStore';

const report = { touchdownRateFpm: -180 } as LandingReport;
const flight = (id: string) => ({ id }) as FlightSummary;

describe('flightRecorderStore landing card', () => {
  beforeEach(() => {
    useFlightRecorderStore.setState({ landing: null });
  });

  it('keeps the landing on the card through the rest of its flight', () => {
    const { applyEvent } = useFlightRecorderStore.getState();
    applyEvent({ type: 'flightStarted', flight: flight('a') });
    applyEvent({ type: 'landing', flightId: 'a', report });
    applyEvent({ type: 'phase', flightId: 'a', phase: 'taxi-in' });
    applyEvent({ type: 'flightEnded', flight: flight('a') });
    expect(useFlightRecorderStore.getState().landing?.flightId).toBe('a');
  });

  // The card no longer hides itself after 45 s, so the next flight is what clears it.
  it('clears the card when the next flight starts', () => {
    const { applyEvent } = useFlightRecorderStore.getState();
    applyEvent({ type: 'landing', flightId: 'a', report });
    applyEvent({ type: 'flightStarted', flight: flight('b') });
    expect(useFlightRecorderStore.getState().landing).toBeNull();
  });
});

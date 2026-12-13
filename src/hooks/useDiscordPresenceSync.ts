import { useEffect } from 'react';
import {
  type PresenceRequest,
  buildPresenceRequest,
  samePresenceRequest,
} from '@/lib/discordPresence/activity';
import { useFlightPlanStore } from '@/stores/flightPlanStore';
import { usePlaneStore } from '@/stores/planeStore';
import { useSettingsStore } from '@/stores/settingsStore';

function currentRequest(): PresenceRequest {
  const { discord } = useSettingsStore.getState();
  const { departure, arrival } = useFlightPlanStore.getState();
  const plane = usePlaneStore.getState();
  return buildPresenceRequest({
    presence: discord.presence,
    flightDetails: discord.flightDetails,
    departureIcao: departure?.icao ?? null,
    arrivalIcao: arrival?.icao ?? null,
    aircraftType: plane.connected ? (plane.state?.icaoType ?? null) : null,
  });
}

/**
 * Main window only. Main keeps the connection to Discord; this tells it what to
 * show, now and whenever the setting, the loaded plan or the aircraft changes.
 */
export function useDiscordPresenceSync(): void {
  useEffect(() => {
    if (window.appAPI.isRemoteClient) return;
    let sent: PresenceRequest | null = null;
    // The plane store changes several times a second; only a different request is sent.
    const push = () => {
      const request = currentRequest();
      if (sent && samePresenceRequest(sent, request)) return;
      sent = request;
      window.appAPI.setDiscordPresence(request);
    };
    push();
    const offSettings = useSettingsStore.subscribe((state, previous) => {
      if (state.discord !== previous.discord) push();
    });
    const offPlan = useFlightPlanStore.subscribe((state, previous) => {
      if (state.departure !== previous.departure || state.arrival !== previous.arrival) push();
    });
    const offPlane = usePlaneStore.subscribe((state, previous) => {
      if (
        state.connected !== previous.connected ||
        state.state?.icaoType !== previous.state?.icaoType
      ) {
        push();
      }
    });
    return () => {
      offSettings();
      offPlan();
      offPlane();
    };
  }, []);
}

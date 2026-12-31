import { useEffect, useMemo, useRef } from 'react';
import type { BasemapTheme } from '@/lib/map/basemapTheme';
import { isMapSeen } from '@/lib/map/mapSeen';
import {
  type AircraftMotion,
  type AircraftReport,
  glidedPosition,
  motionOf,
  sameReport,
} from '@/lib/trafficModels/glide';
import { airlineOfCallsign } from '@/lib/trafficModels/matchModel';
import {
  TRAFFIC_3D_MIN_ZOOM,
  aircraftToModel,
  gearIsDown,
} from '@/lib/trafficModels/trafficAircraft';
import { trafficModelKey } from '@/lib/trafficModels/types';
import { mapWithConcurrency } from '@/lib/utils/async';
import logger from '@/lib/utils/loggerRenderer';
import { METERS_PER_FOOT } from '@/lib/utils/units/constants';
import { useTrafficModelLoader } from '@/queries/useTrafficModels';
import { useAppStore } from '@/stores/appStore';
import { useMapStore } from '@/stores/mapStore';
import { useSolarStore } from '@/stores/solarStore';
import type { NetworkId, NetworkPilot } from '@/types/networkTraffic';
import type { Meters, Milliseconds } from '@/types/units';
import {
  markNetworkPilotsModelled,
  networkTrafficLayerIds,
  setNetworkPilotViewed,
  setNetworkPilotsGliding,
} from '../layers';
import { normalizeIcao } from '../layers/dynamic/aircraftIcons';
import { isMapRemoved } from '../layers/types';
import { stopAircraftView, updateAircraftView, viewAircraft } from '../utils/aircraftView';
import type { MapRef } from './useMapSetup';

/** Models read at once: each is a few milliseconds on the worker, and they arrive in turn. */
const MODELS_AT_ONCE = 4;
/** How often the labels catch up with the gliding models. */
const LABELS_EVERY_MS: Milliseconds = 250;

type Layer = typeof import('../layers/dynamic/NetworkTraffic3DLayer');

/** A pilot's latest position report and the way it is carried on from it. */
interface Tracked {
  report: AircraftReport;
  motion: AircraftMotion;
}

/** The height a pilot is drawn at: null on the ground, as the flat icon has it. */
const altitudeOf = (pilot: NetworkPilot): Meters | null =>
  pilot.onGround ? null : Math.max(0, pilot.altitudeFt * METERS_PER_FOOT);

interface UseNetworkTraffic3DSyncOptions {
  mapRef: MapRef;
  /** The network switched on, or null when neither is. */
  network: NetworkId | null;
  pilots: NetworkPilot[];
  theme: BasemapTheme;
}

/**
 * Draws the active network's pilots as 3D aircraft, from the model packages installed for the
 * pilot's own client, in place of their flat icons once the map is zoomed in: every aircraft at
 * the open airport and close by, and wherever they fly the pilot selected on the map and the
 * one being viewed up close. Between two position reports each is carried on along its
 * heading, its label with it. A pilot whose type the packages lack keeps its icon; with no
 * package installed nothing changes. Either network, the same way: the models go by aircraft
 * type and airline.
 */
export function useNetworkTraffic3DSync({
  mapRef,
  network,
  pilots,
  theme,
}: UseNetworkTraffic3DSyncOptions): void {
  const loader = useTrafficModelLoader();
  const airport = useAppStore((s) => s.selectedAirportData);
  const airportAt = useMemo(
    () => (airport ? { latitude: airport.latitude, longitude: airport.longitude } : null),
    [airport]
  );
  const selectedId = useMapStore((s) =>
    s.networkSelection?.kind === 'pilot' && s.networkSelection.network === network
      ? s.networkSelection.id
      : null
  );
  const view = useMapStore((s) =>
    s.networkPilotView?.network === network ? s.networkPilotView : null
  );
  /**
   * The layer's code, once an aircraft has had a model: three.js comes with the 3D preview's
   * chunk and is not loaded for a pilot with no packages.
   */
  const layerRef = useRef<Layer | null>(null);
  /** Whether any aircraft is drawn, so an empty view costs nothing. */
  const drawing = useRef(false);
  /** Models that could not be read, not asked for again. */
  const unreadable = useRef(new Set<string>());
  /** Each drawn pilot's latest report, kept from one poll to the next. */
  const tracked = useRef(new Map<number, Tracked>());
  /** The view request the camera has answered, so one request starts one flight. */
  const viewStarted = useRef(0);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !network) return;
    let cancelled = false;
    let run = 0;
    // Ended from the card: the camera stops too. The flat icon of the one viewed goes.
    if (!view) stopAircraftView(map);
    layerRef.current?.setTraffic3DCloseView(map, view !== null);
    setNetworkPilotViewed(map, network, view?.id ?? null);
    /** The pilots drawn as models now, for the labels that follow them. */
    let gliding: NetworkPilot[] = [];

    const clear = () => {
      gliding = [];
      if (!drawing.current) return;
      drawing.current = false;
      markNetworkPilotsModelled(map, network, []);
      setNetworkPilotsGliding(map, network, []);
      layerRef.current?.setTraffic3DAircraft(map, [], { latitude: 0, longitude: 0 }, Date.now());
    };

    /** Notes each pilot's report; one that repeats the last keeps the moment it first came. */
    const track = (shown: readonly NetworkPilot[]) => {
      const now = Date.now();
      const next = new Map<number, Tracked>();
      for (const p of shown) {
        const report: AircraftReport = {
          latitude: p.latitude,
          longitude: p.longitude,
          heading: p.headingDeg,
          groundspeedKts: p.groundspeedKts,
          atMs: now,
        };
        const before = tracked.current.get(p.id);
        next.set(
          p.id,
          before && sameReport(before.report, report)
            ? before
            : { report, motion: motionOf(before?.report ?? null, report) }
        );
      }
      tracked.current = next;
    };

    /** Starts the close view once for each request, then keeps it on the pilot's reports. */
    const aimView = (shown: readonly NetworkPilot[]) => {
      layerRef.current?.setTraffic3DCloseView(map, view !== null);
      if (!view) return;
      const pilot = shown.find((p) => p.id === view.id);
      const at = tracked.current.get(view.id);
      if (!pilot || !at) return;
      const target = {
        ...at,
        altitudeM: altitudeOf(pilot),
        drawnAt: (atMs: number) => layerRef.current?.traffic3DPlace(view.id, atMs) ?? null,
      };
      if (viewStarted.current !== view.askedAtMs) {
        viewStarted.current = view.askedAtMs;
        const asked = view.askedAtMs;
        // The pilot took the map back: the card goes back onto the aircraft.
        viewAircraft(map, target, () => {
          const store = useMapStore.getState();
          if (store.networkPilotView?.askedAtMs === asked) store.viewNetworkPilot(null);
        });
      } else {
        updateAircraftView(map, target);
      }
    };

    const update = async (): Promise<void> => {
      const mine = ++run;
      const stale = () => cancelled || mine !== run || isMapRemoved(map);
      if (!map.isStyleLoaded()) {
        map.once('styledata', onChange);
        return;
      }
      const shown = aircraftToModel(pilots, airportAt, [selectedId, view?.id ?? null]);
      track(shown);
      aimView(shown);
      // Positions are measured from the airport, or from the one aircraft drawn without one.
      const around = airportAt ?? shown[0];
      if (!around) return clear();

      const matches = await loader.match(
        shown.map(
          (p) =>
            [normalizeIcao(p.flightPlan?.aircraft ?? ''), airlineOfCallsign(p.callsign)] as const
        )
      );
      if (stale()) return;
      const keys = matches.map((match) => {
        const key = match ? trafficModelKey(match.id, match.painted) : null;
        return key && !unreadable.current.has(key) ? key : null;
      });
      if (keys.every((key) => key === null)) return clear();

      const layer = (layerRef.current ??= await import('../layers/dynamic/NetworkTraffic3DLayer'));
      if (stale()) return;
      layer.setTraffic3DCloseView(map, view !== null);
      const draw = () => {
        const modelled = shown.flatMap((pilot, i) => {
          const key = keys[i];
          const at = tracked.current.get(pilot.id);
          return key && at && layer.hasTraffic3DModel(key) ? [{ pilot, at, model: key }] : [];
        });
        layer.setTraffic3DAircraft(
          map,
          modelled.map(({ pilot, at, model }) => ({
            id: pilot.id,
            model,
            latitude: pilot.latitude,
            longitude: pilot.longitude,
            reportedAtMs: at.report.atMs,
            track: at.motion.track,
            speedMps: at.motion.speedMps,
            altitudeM: altitudeOf(pilot),
            heading: pilot.headingDeg,
            gearDown: gearIsDown(pilot),
          })),
          { latitude: around.latitude, longitude: around.longitude },
          useSolarStore.getState().timeMs
        );
        gliding = modelled.map(({ pilot }) => pilot);
        markNetworkPilotsModelled(
          map,
          network,
          gliding.map((p) => p.id)
        );
        moveLabels();
        drawing.current = modelled.length > 0;
      };
      // What is on the graphics card already moves at once; the rest joins as it is read.
      draw();
      const missing = [
        ...new Set(keys.filter((key): key is string => !!key && !layer.hasTraffic3DModel(key))),
      ];
      if (missing.length === 0) return;
      const [below] = networkTrafficLayerIds(network);
      await mapWithConcurrency(missing, MODELS_AT_ONCE, async (key) => {
        if (stale()) return;
        const model = await loader.load(key);
        if (!model) {
          unreadable.current.add(key);
          return;
        }
        if (!stale()) await layer.addTraffic3DModel(map, key, model, below);
      });
      if (!stale()) draw();
    };

    /** The labels and click targets, where the models have glided to by now. */
    const moveLabels = () => {
      if (isMapRemoved(map) || !map.getStyle()) return;
      const now = Date.now();
      setNetworkPilotsGliding(
        map,
        network,
        gliding.map((p) => {
          const at = tracked.current.get(p.id);
          return at ? { ...p, ...glidedPosition(at.report, at.motion, now) } : p;
        })
      );
    };
    // Nothing to follow while the models are not drawn or nobody sees the map.
    const labels = setInterval(() => {
      if (gliding.length === 0 || !isMapSeen() || map.getZoom() < TRAFFIC_3D_MIN_ZOOM) return;
      moveLabels();
    }, LABELS_EVERY_MS);

    const onChange = () => {
      update().catch((err: unknown) => {
        logger.warn('Traffic aircraft models could not be drawn', err);
      });
    };
    onChange();
    // A basemap change can drop the aircraft, whatever the two basemaps' themes are.
    const keep = () => {
      if (layerRef.current?.traffic3DMissing(map)) onChange();
    };
    map.on('styledata', keep);
    return () => {
      cancelled = true;
      clearInterval(labels);
      map.off('styledata', onChange);
      map.off('styledata', keep);
    };
    // `theme` is here so the aircraft are drawn again for the new basemap.
  }, [mapRef, network, pilots, theme, loader, airportAt, selectedId, view]);

  // Switching the network off, or to the other one, takes the aircraft and the view with it.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return () => {
      drawing.current = false;
      tracked.current = new Map();
      useMapStore.getState().viewNetworkPilot(null);
      if (isMapRemoved(map)) return;
      stopAircraftView(map);
      layerRef.current?.setTraffic3DCloseView(map, false);
      layerRef.current?.removeNetworkTraffic3D(map);
    };
  }, [mapRef, network]);
}

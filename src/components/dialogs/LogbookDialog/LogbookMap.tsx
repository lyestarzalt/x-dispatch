import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  LOGBOOK_PLACES_LAYER_ID,
  LOGBOOK_TRACK_HIT_LAYER_ID,
  addLogbookLayers,
  setLogbookData,
} from '@/components/Map/layers/dynamic/LogbookTracksLayer';
import {
  boundsOfLines,
  logbookBounds,
  logbookMapData,
  trackLine,
} from '@/lib/flightRecorder/logbookGeo';
import { getBasemapTheme } from '@/lib/map/basemapTheme';
import '@/lib/map/maplibreWorker';
import { resolveMapStyleArg } from '@/lib/map/tileUrlToStyle';
import { cn } from '@/lib/utils/helpers';
import { useSettingsStore } from '@/stores/settingsStore';
import type { FlightSummary, TrackPointTuple } from '@/types/flightRecorder';

interface LogbookMapProps {
  flights: FlightSummary[];
  selectedId: string | null;
  /** The selected flight's recorded track, once it has loaded. */
  selectedTrack: TrackPointTuple[] | null;
  onSelectFlight: (flightId: string) => void;
  onPickAirport: (icao: string) => void;
  className?: string;
}

const FIT_PADDING = 56;
const FIT_MAX_ZOOM = 11;

/** Every flight in the logbook on a map of its own; click a line to open the flight. */
export function LogbookMap({
  flights,
  selectedId,
  selectedTrack,
  onSelectFlight,
  onPickAirport,
  className,
}: LogbookMapProps) {
  const styleUrl = useSettingsStore((s) => s.map.mapStyleUrl);
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const handlers = useRef({ onSelectFlight, onPickAirport });
  useEffect(() => {
    handlers.current = { onSelectFlight, onPickAirport };
  }, [onSelectFlight, onPickAirport]);
  /** What the camera last framed, so a refreshed list does not move a map the pilot has panned. */
  const framed = useRef<string | null>(null);

  const selectedLine = useMemo(
    () => (selectedTrack && selectedTrack.length > 1 ? trackLine(selectedTrack) : null),
    [selectedTrack]
  );
  const data = useMemo(
    () => logbookMapData(flights, selectedId, selectedLine),
    [flights, selectedId, selectedLine]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const map = new maplibregl.Map({
      container,
      style: resolveMapStyleArg(styleUrl),
      center: [5, 40],
      zoom: 2.5,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    mapRef.current = map;
    map.on('load', () => {
      addLogbookLayers(map, getBasemapTheme(styleUrl));
      setReady(true);
    });
    map.on('click', LOGBOOK_TRACK_HIT_LAYER_ID, (event) => {
      const id = event.features?.[0]?.properties?.id;
      if (typeof id === 'string') handlers.current.onSelectFlight(id);
    });
    map.on('click', LOGBOOK_PLACES_LAYER_ID, (event) => {
      const icao = event.features?.[0]?.properties?.icao;
      if (typeof icao === 'string') handlers.current.onPickAirport(icao);
    });
    for (const layer of [LOGBOOK_TRACK_HIT_LAYER_ID, LOGBOOK_PLACES_LAYER_ID]) {
      map.on('mouseenter', layer, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layer, () => {
        map.getCanvas().style.cursor = '';
      });
    }
    return () => {
      mapRef.current = null;
      framed.current = null;
      setReady(false);
      map.remove();
    };
  }, [styleUrl]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    setLogbookData(map, data);
  }, [ready, data]);

  // Frames the selected flight, or the whole logbook when none is.
  const selected = data.tracks.features.find((f) => f.properties.selected);
  const frameKey = selectedId
    ? `${selectedId}:${selected?.geometry.coordinates.length ?? 0}`
    : `all:${flights.length}`;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || framed.current === frameKey) return;
    const shown = data.tracks.features.find((f) => f.properties.selected);
    const bounds = shown
      ? boundsOfLines([shown.geometry.coordinates as [number, number][]])
      : logbookBounds(data);
    if (!bounds) return;
    framed.current = frameKey;
    map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, duration: 500 });
  }, [ready, frameKey, data]);

  return <div ref={containerRef} className={cn('h-full w-full', className)} />;
}

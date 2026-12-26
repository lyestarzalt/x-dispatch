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
  WORLD_BOUNDS,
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
/** The longitude the map is centred on when the logbook spans the world. */
const WORLD_CENTRE_LON = 10;
/** Airport codes hang under their dots, so the world sits a little high. */
const WORLD_OFFSET: [number, number] = [0, -14];
/** MapLibre draws the world 512 px wide at zoom 0. */
const WORLD_PX_AT_ZOOM_0 = 512;

/** The zoom at which one world is as wide as the map, or null while the map has no width. */
function oneWorldZoom(map: maplibregl.Map): number | null {
  const width = map.getContainer().clientWidth;
  return width > 0 ? Math.max(0, Math.log2(width / WORLD_PX_AT_ZOOM_0)) : null;
}

/** The latitude drawn halfway between two others on the map. */
function middleLatitude(south: number, north: number): number {
  const y =
    (maplibregl.MercatorCoordinate.fromLngLat([0, south]).y +
      maplibregl.MercatorCoordinate.fromLngLat([0, north]).y) /
    2;
  return new maplibregl.MercatorCoordinate(0.5, y).toLngLat().lat;
}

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
    // Never zoomed out past one world: a second copy would draw every flight twice.
    const keepOneWorld = () => {
      const zoom = oneWorldZoom(map);
      if (zoom !== null) map.setMinZoom(zoom);
    };
    keepOneWorld();
    map.on('resize', keepOneWorld);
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
    if (bounds === WORLD_BOUNDS) {
      const zoom = oneWorldZoom(map);
      if (zoom !== null) map.setMinZoom(zoom);
      // One world is wider than the map is tall, so the airports set the latitude shown.
      const airports =
        boundsOfLines([
          data.places.features.map((f) => f.geometry.coordinates as [number, number]),
        ]) ?? WORLD_BOUNDS;
      const center: [number, number] = [
        WORLD_CENTRE_LON,
        middleLatitude(airports[0][1], airports[1][1]),
      ];
      map.easeTo({ center, zoom: zoom ?? 1, offset: WORLD_OFFSET, duration: 500 });
    } else {
      map.fitBounds(bounds, { padding: FIT_PADDING, maxZoom: FIT_MAX_ZOOM, duration: 500 });
    }
  }, [ready, frameKey, data]);

  return <div ref={containerRef} className={cn('h-full w-full', className)} />;
}

import { useCallback, useEffect, useRef } from 'react';
import { trackEvent, useFlightRecorderStream, usePlaneStateStream } from '@/queries';
import { useMapStore } from '@/stores/mapStore';
import { planePositionFrom, usePlaneStore } from '@/stores/planeStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { PLANE_STATE_INTERVAL_MS, type PlaneState } from '@/types/xplane';
import { bringPlaneLayerToTop, removePlaneLayer, updatePlaneLayer } from '../layers';
import type { MapRef } from './useMapSetup';

export interface PlaneTracker {
  isXPlaneConnected: boolean;
  showPlaneTracker: boolean;
  /** The track button: show or hide the ownship on the map. */
  handleTogglePlaneTracker: () => void;
  /** The flight strip's centre button: follow the aircraft, or stop following it. */
  handleCenterPlane: () => void;
}

/**
 * The ownship on the map: the live position stream, the aircraft layer, and follow mode.
 * Position snapshots go to the plane store and reach the layer by subscription, so a
 * snapshot never re-renders the map component; only the connection flag is subscribed here.
 */
export function usePlaneTracker(mapRef: MapRef): PlaneTracker {
  usePlaneStateStream();
  useFlightRecorderStream();
  const isXPlaneConnected = usePlaneStore((s) => s.connected);
  const showPlaneTracker = useMapStore((s) => s.showPlaneTracker);
  const setShowPlaneTracker = useMapStore((s) => s.setShowPlaneTracker);
  const followPlane = useMapStore((s) => s.followPlane);
  const setFollowPlane = useMapStore((s) => s.setFollowPlane);

  // Auto-enable plane tracker ONCE when X-Plane WebSocket first connects. Reported as
  // xplane_connected, not as the user switching the tracker on.
  const hasAutoEnabledRef = useRef(false);
  useEffect(() => {
    if (!isXPlaneConnected || hasAutoEnabledRef.current) return;
    hasAutoEnabledRef.current = true;
    trackEvent('xplane_connected', {});
    if (!window.appAPI.isRemoteClient) window.appAPI.requestAttention();
    if (!showPlaneTracker) setShowPlaneTracker(true);
  }, [isXPlaneConnected, showPlaneTracker, setShowPlaneTracker]);

  // Plane layer sync - push each snapshot straight to the map layer
  const ownshipSize = useSettingsStore((s) => s.graphics.ownshipSize);
  const ownshipColor = useSettingsStore((s) => s.graphics.ownshipColor);
  const ownshipAltitudeCues = useSettingsStore((s) => s.graphics.ownshipAltitudeCues);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!showPlaneTracker || !isXPlaneConnected) {
      removePlaneLayer(map);
      return;
    }

    const style = { size: ownshipSize, color: ownshipColor, altitudeCues: ownshipAltitudeCues };
    // Behind X-Plane the window is hidden: every snapshot would still have the
    // map's workers rebuild the aircraft's data for a map nobody sees.
    const apply = (state: PlaneState | null) => {
      if (document.hidden) return;
      const position = planePositionFrom(state);
      if (!position) return;
      updatePlaneLayer(map, position, style);
      bringPlaneLayerToTop(map);
    };
    const onVisible = () => apply(usePlaneStore.getState().state);
    apply(usePlaneStore.getState().state);
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribe = usePlaneStore.subscribe((s, prev) => {
      if (s.state !== prev.state) apply(s.state);
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [mapRef, showPlaneTracker, isXPlaneConnected, ownshipSize, ownshipColor, ownshipAltitudeCues]);

  // Cleanup plane layer on unmount
  useEffect(() => {
    const map = mapRef.current;
    return () => {
      if (map) {
        removePlaneLayer(map);
      }
    };
  }, [mapRef]);

  const handleTogglePlaneTracker = useCallback(() => {
    if (showPlaneTracker) {
      setShowPlaneTracker(false);
      if (mapRef.current) removePlaneLayer(mapRef.current);
      trackEvent('layer_disabled', { layer: 'plane_tracker' });
    } else {
      setShowPlaneTracker(true);
      trackEvent('layer_enabled', { layer: 'plane_tracker' });
    }
  }, [mapRef, showPlaneTracker, setShowPlaneTracker]);

  // Track programmatic map movements to avoid disabling follow mode
  const isProgrammaticMoveRef = useRef(false);

  const handleCenterPlane = useCallback(() => {
    const planePosition = planePositionFrom(usePlaneStore.getState().state);
    if (!planePosition || !mapRef.current) return;
    // Toggle follow mode
    const newFollowState = !followPlane;
    setFollowPlane(newFollowState);
    // Reported here, not from map state: a map drag also switches follow mode off.
    trackEvent(newFollowState ? 'layer_enabled' : 'layer_disabled', { layer: 'follow_plane' });

    if (newFollowState) {
      // Mark as programmatic to avoid triggering disable
      isProgrammaticMoveRef.current = true;
      mapRef.current.flyTo({
        center: [planePosition.lng, planePosition.lat],
        bearing: planePosition.heading ?? 0,
        zoom: 12,
        duration: 1500,
      });
      // Reset after animation completes
      setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 1600);
    }
  }, [mapRef, followPlane, setFollowPlane]);

  // Follow plane position and heading when follow mode is active. Position
  // snapshots arrive at a fixed rate from the main process; a linear ease
  // of the same length glides the camera between them instead of stepping.
  // A parked aircraft produces identical snapshots, which must not keep the
  // map animating.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !followPlane) return;

    let last: { lng: number; lat: number; heading: number } | null = null;
    const follow = (state: PlaneState | null) => {
      // Hidden behind X-Plane, each move would still load tiles for a map nobody sees.
      if (document.hidden) return;
      const position = planePositionFrom(state);
      if (!position) return;
      const target = { lng: position.lng, lat: position.lat, heading: position.heading ?? 0 };
      if (
        last &&
        last.lng === target.lng &&
        last.lat === target.lat &&
        last.heading === target.heading
      ) {
        return;
      }
      last = target;

      isProgrammaticMoveRef.current = true;
      map.easeTo({
        center: [target.lng, target.lat],
        bearing: target.heading,
        duration: PLANE_STATE_INTERVAL_MS,
        easing: (t) => t,
      });
      isProgrammaticMoveRef.current = false;
    };
    follow(usePlaneStore.getState().state);
    const onVisible = () => follow(usePlaneStore.getState().state);
    document.addEventListener('visibilitychange', onVisible);
    const unsubscribe = usePlaneStore.subscribe((s, prev) => {
      if (s.state !== prev.state) follow(s.state);
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [mapRef, followPlane]);

  // Disable follow mode when user interacts with the map (not programmatic)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const disableFollow = () => {
      // Only disable if this is a user interaction, not programmatic
      if (!isProgrammaticMoveRef.current && followPlane) {
        setFollowPlane(false);
      }
    };

    // User interactions that should disable follow mode
    map.on('dragstart', disableFollow);

    return () => {
      map.off('dragstart', disableFollow);
    };
  }, [mapRef, followPlane, setFollowPlane]);

  return { isXPlaneConnected, showPlaneTracker, handleTogglePlaneTracker, handleCenterPlane };
}

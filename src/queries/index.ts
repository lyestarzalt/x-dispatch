export { QueryProvider } from './QueryProvider';

// X-Plane API hooks (REST via IPC)
export {
  useXPlaneStatus,
  useXPlaneCapabilities,
  useDataref,
  useSetDataref,
  useActivateCommand,
  useStartFlight,
  xplaneKeys,
  type FlightInit,
} from './useXPlaneQuery';

// X-Plane WebSocket hooks (live streaming)
export { usePlaneStateStream } from './useXPlaneWebSocket';

// Flight recorder
export {
  useFlightsQuery,
  useFlightDetailQuery,
  useDeleteFlight,
  useClearFlights,
  useFlightRecorderStream,
  flightKeys,
} from './useFlightsQuery';

// Nav data hooks
export {
  useNavDataQuery,
  useNavDataCounts,
  useSelectedAirportNavData,
  getNavDataCounts,
} from './useNavDataQuery';

// US procedure labels from the FAA chart list
export { useSimulationNotice, useAcknowledgeSimulationNotice } from './useSimulationNotice';
export {
  useFaaChartStatus,
  useFaaAirportCharts,
  useFaaChartPdf,
  useRetryFaaChartPdf,
  useSetFaaChartDownload,
  useDownloadFaaCharts,
  faaChartKeys,
} from './useFaaCharts';

// VATSIM hooks
export { useVatsimQuery } from './useVatsimQuery';
export { useVatsimSectorQuery } from './useVatsimSectorQuery';
export { useVatsimMetarQuery } from './useVatsimMetarQuery';
export {
  useWeatherScanQuery,
  filterByCategory,
  sortBySeverity,
  WEATHER_CATEGORIES,
  type MetarObservation,
  type WeatherCategory,
} from './useWeatherScanQuery';

// App data hooks
export {
  useAppVersion,
  useThirdPartyNotices,
  useXPlanePath,
  useLoadingStatus,
  useAirportMetadata,
  useAirportATC,
  useAirportProcedures,
  useInstallations,
  useActiveInstallation,
  useLogPath,
  useConfigPath,
  useCliFlags,
  appKeys,
} from './useAppQuery';

// Launch dialog hooks
export {
  useAircraftList,
  useWeatherPresets,
  useAircraftImage,
  useAircraftInterior,
  useAircraftModel,
  useLiveryPaint,
  usePrefetchLiveryPaint,
  useHangarScene,
  useApronScenery,
  useRampEquipment,
  launchKeys,
} from './useLaunchQuery';

// Gateway hooks
export { useGatewayReleasePacks, useGatewayUpdateCheck } from './useGatewayQuery';

// Data hooks
export { useDistinctCountries } from './useDistinctCountries';
export { useOceanicTracks } from './useOceanicTracks';

// X-Plane log hook
export { useXplaneLogQuery, xplaneLogKeys, type XPLogReadResult } from './useXplaneLogQuery';

// Usage analytics
export {
  trackEvent,
  useAnalyticsConsent,
  useSetAnalyticsConsent,
  useTrackFeatureOpened,
} from './useAnalytics';
export { useUsageTracking } from './useUsageTracking';
export { crashReportKeys, useCrashReportId } from './useCrashReportId';

// Update check hook
export { useCheckForUpdates, useUpdateStatus } from './useUpdateStatus';

// Detached flight strip window
export { useFlightStripWindowOpen, useFlightStripWindowOptions } from './useFlightStripWindow';

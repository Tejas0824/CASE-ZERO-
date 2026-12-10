import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  AltitudeMode,
  CollisionBehavior,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  GestureHandling,
  Map3D,
  MapMode,
  Marker3D,
  Popover,
  type Map3DCameraChangedEvent,
  type Map3DRef,
} from '@vis.gl/react-google-maps/3d';
import {
  AlertTriangle,
  Box,
  Compass,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Loader2,
  MapPin,
  Minus,
  Navigation,
  Orbit,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Sparkles,
  Square,
  Star,
  X,
} from 'lucide-react';
import {
  HYDERABAD_3D_DEFAULT_CAMERA,
  HYDERABAD_BUNDLED_HUBS,
  HYDERABAD_DEFAULT_CENTER,
  HYDERABAD_DEFAULT_ZOOM,
  HYDERABAD_LANDMARKS,
  HYDERABAD_SEARCH_BOUNDS,
  NEARBY_PLACE_PRESETS,
  buildLandmarkFocusCamera,
  clamp3DRange,
  clamp3DTilt,
  computeRangeStep,
  filterHyderabadCases,
  filterHyderabadLandmarks,
  formatCameraRange,
  formatDistanceKm,
  mapCasesToHyderabadMarkers,
  normalizeHeading,
  sanitizeMapSearchQuery,
  type Hyderabad3DCameraState,
  type HyderabadZoneCategory,
  type ResolvedHyderabadPlace,
} from '../utils/hyderabadMap.ts';
import { computeHaversineMeters } from '../utils/investigation.ts';
import {
  createExternalPlacesSearchController,
  placesQuotaCircuit,
  placesTextSearchCache,
  type BoundedTtlCache,
} from '../utils/placesResilience.ts';
import type { CaseRecordDTO } from '../types/caseZero.ts';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35D6F2] focus-visible:ring-offset-2 focus-visible:ring-offset-[#090B12]';

function detectWebGL2Support(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    return Boolean(gl);
  } catch {
    return false;
  }
}

function isForcedSdkFallback(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('mapsFallback') === '1';
  } catch {
    return false;
  }
}

function toResolvedPlace(
  place: google.maps.places.Place,
  options: {
    id: string;
    specId?: string;
    fallbackName: string;
    source: 'landmark' | 'search' | 'nearby';
    zoneCategory: HyderabadZoneCategory;
    zoneLabel: string;
    accentHex: string;
  },
): ResolvedHyderabadPlace | null {
  const loc = place.location;
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
  const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  return {
    id: options.id,
    specId: options.specId,
    placeId: place.id || options.id,
    name: place.displayName || options.fallbackName,
    formattedAddress: place.formattedAddress || 'Hyderabad, Telangana, India',
    lat,
    lng,
    primaryType: place.primaryTypeDisplayName || options.zoneLabel,
    rating: typeof place.rating === 'number' ? place.rating : null,
    userRatingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : null,
    googleMapsURI: place.googleMapsURI ?? null,
    source: options.source,
    zoneCategory: options.zoneCategory,
    zoneLabel: options.zoneLabel,
    accentHex: options.accentHex,
  };
}

interface Marker3DItemProps {
  place: ResolvedHyderabadPlace;
  isSelected: boolean;
  onSelect: (place: ResolvedHyderabadPlace) => void;
  onClosePopover: () => void;
  onOrbitPlace: (place: ResolvedHyderabadPlace) => void;
  onExploreNearby: (place: ResolvedHyderabadPlace) => void;
  onOpenCaseCode?: (caseCode: string) => void;
}

function Hyderabad3DMarkerItem({
  place,
  isSelected,
  onSelect,
  onClosePopover,
  onOrbitPlace,
  onExploreNearby,
  onOpenCaseCode,
}: Marker3DItemProps) {
  const [anchorEl, setAnchorEl] = useState<google.maps.maps3d.Marker3DInteractiveElement | null>(
    null,
  );

  const handleMarkerRef = useCallback(
    (
      marker:
        | google.maps.maps3d.Marker3DElement
        | google.maps.maps3d.Marker3DInteractiveElement
        | null,
    ) => {
      if (
        marker &&
        typeof google !== 'undefined' &&
        google.maps?.maps3d?.Marker3DInteractiveElement &&
        marker instanceof google.maps.maps3d.Marker3DInteractiveElement
      ) {
        setAnchorEl(marker);
      } else {
        setAnchorEl(null);
      }
    },
    [],
  );

  const elevationMeters = isSelected ? 125 : place.source === 'landmark' ? 85 : 55;

  return (
    <>
      <Marker3D
        ref={handleMarkerRef}
        position={{ lat: place.lat, lng: place.lng, altitude: elevationMeters }}
        altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
        collisionBehavior={
          isSelected || place.source === 'landmark'
            ? CollisionBehavior.REQUIRED
            : CollisionBehavior.OPTIONAL_AND_HIDES_LOWER_PRIORITY
        }
        extruded
        label={place.name}
        title={`${place.name} — ${place.zoneLabel}`}
        zIndex={isSelected ? 60 : place.source === 'landmark' ? 30 : 15}
        onClick={() => onSelect(place)}
      >
        <Pin
          background={place.accentHex}
          borderColor="#060911"
          glyphColor="#060911"
          scale={isSelected ? 1.35 : place.source === 'landmark' ? 1.05 : 0.88}
        />
      </Marker3D>

      {isSelected && anchorEl && (
        <Popover
          open
          anchor={anchorEl}
          onClose={onClosePopover}
          altitudeMode={AltitudeMode.RELATIVE_TO_GROUND}
        >
          <div className="text-[#0F172A] p-1 space-y-2 font-sans max-w-[260px]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                  {place.zoneLabel}
                </p>
                <h3 className="text-sm font-bold text-slate-900 leading-tight">{place.name}</h3>
              </div>
              {place.rating !== null && (
                <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-600 shrink-0 tabular-nums">
                  ★ {place.rating.toFixed(1)}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 leading-snug">{place.formattedAddress}</p>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {place.caseCode && onOpenCaseCode && (
                <button
                  type="button"
                  onClick={() => onOpenCaseCode(place.caseCode!)}
                  className="px-2.5 py-1 rounded bg-[#2563EB] text-white text-[11px] font-semibold cursor-pointer hover:bg-blue-700"
                >
                  Open Dossier
                </button>
              )}
              <button
                type="button"
                onClick={() => onOrbitPlace(place)}
                className="px-2.5 py-1 rounded bg-[#090B12] text-[#35D6F2] text-[11px] font-semibold cursor-pointer hover:bg-slate-800"
              >
                360° Orbit
              </button>
              <button
                type="button"
                onClick={() => onExploreNearby(place)}
                className="px-2.5 py-1 rounded bg-slate-100 text-slate-800 text-[11px] font-semibold cursor-pointer hover:bg-slate-200"
              >
                Nearby
              </button>
              {place.googleMapsURI && (
                <a
                  href={place.googleMapsURI}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-medium text-blue-700 underline ml-auto"
                >
                  Maps
                </a>
              )}
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}

interface Fallback2DMarkerProps {
  place: ResolvedHyderabadPlace;
  isSelected: boolean;
  onSelect: (place: ResolvedHyderabadPlace) => void;
  onCloseInfo: () => void;
  onExploreNearby: (place: ResolvedHyderabadPlace) => void;
  onOpenCaseCode?: (caseCode: string) => void;
}

function Fallback2DMarker({
  place,
  isSelected,
  onSelect,
  onCloseInfo,
  onExploreNearby,
  onOpenCaseCode,
}: Fallback2DMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: place.lat, lng: place.lng }}
        title={place.name}
        zIndex={isSelected ? 40 : place.source === 'landmark' ? 20 : 10}
        onClick={() => onSelect(place)}
      >
        <div className="relative flex flex-col items-center group cursor-pointer select-none">
          <span
            className="relative flex items-center justify-center rounded-full border-2 border-[#090B12] transition-transform duration-200 group-hover:scale-125"
            style={{
              width: isSelected ? 18 : place.source === 'landmark' ? 14 : 11,
              height: isSelected ? 18 : place.source === 'landmark' ? 14 : 11,
              backgroundColor: place.accentHex,
              boxShadow: `0 0 ${isSelected ? 16 : 9}px ${place.accentHex}`,
            }}
          />
          <span
            className={`mt-1 px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap border pointer-events-none ${
              isSelected
                ? 'bg-[#090B12]/95 text-[#F4F5F7] border-[#35D6F2]/70 opacity-100 shadow-lg'
                : 'bg-[#090B12]/85 text-slate-200 border-white/15 opacity-90'
            }`}
          >
            {place.name}
          </span>
        </div>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} onCloseClick={onCloseInfo} maxWidth={260}>
          <div className="text-[#0F172A] p-1 space-y-2 font-sans">
            <p className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
              {place.zoneLabel}
            </p>
            <h3 className="text-sm font-bold text-slate-900 leading-tight">{place.name}</h3>
            <p className="text-xs text-slate-600 leading-snug">{place.formattedAddress}</p>
            <div className="flex flex-wrap gap-1.5">
              {place.caseCode && onOpenCaseCode && (
                <button
                  type="button"
                  onClick={() => onOpenCaseCode(place.caseCode!)}
                  className="px-2.5 py-1 rounded bg-[#2563EB] text-white text-[11px] font-semibold cursor-pointer"
                >
                  Open Dossier
                </button>
              )}
              <button
                type="button"
                onClick={() => onExploreNearby(place)}
                className="px-2.5 py-1 rounded bg-[#090B12] text-[#35D6F2] text-[11px] font-semibold cursor-pointer"
              >
                Explore Nearby
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

function Fallback2DMapStage({
  markers,
  selectedPlace,
  onSelect,
  onCloseInfo,
  onExploreNearby,
  onOpenCaseCode,
  map2dRef,
}: {
  markers: ResolvedHyderabadPlace[];
  selectedPlace: ResolvedHyderabadPlace | null;
  onSelect: (place: ResolvedHyderabadPlace) => void;
  onCloseInfo: () => void;
  onExploreNearby: (place: ResolvedHyderabadPlace) => void;
  onOpenCaseCode?: (caseCode: string) => void;
  map2dRef: React.MutableRefObject<google.maps.Map | null>;
}) {
  const map = useMap('hyderabad-2d-fallback');
  useEffect(() => {
    map2dRef.current = map;
  }, [map, map2dRef]);

  return (
    <GoogleMap
      id="hyderabad-2d-fallback"
      mapId="DEMO_MAP_ID"
      colorScheme="DARK"
      mapTypeId="hybrid"
      defaultCenter={HYDERABAD_DEFAULT_CENTER}
      defaultZoom={HYDERABAD_DEFAULT_ZOOM}
      defaultTilt={45}
      gestureHandling="greedy"
      zoomControl={false}
      mapTypeControl={false}
      streetViewControl
      fullscreenControl
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      style={{ width: '100%', height: '100%' }}
    >
      {markers.map((place) => (
        <Fallback2DMarker
          key={place.placeId}
          place={place}
          isSelected={selectedPlace?.placeId === place.placeId}
          onSelect={onSelect}
          onCloseInfo={onCloseInfo}
          onExploreNearby={onExploreNearby}
          onOpenCaseCode={onOpenCaseCode}
        />
      ))}
    </GoogleMap>
  );
}

function PlacesLibraryBridge({
  onLibraryChange,
}: {
  onLibraryChange: (lib: google.maps.PlacesLibrary | null) => void;
}) {
  const placesLib = useMapsLibrary('places');
  useEffect(() => {
    onLibraryChange(placesLib ?? null);
  }, [placesLib, onLibraryChange]);
  return null;
}

export interface HyderabadMapViewProps {
  cases?: CaseRecordDTO[];
  onSelectCase?: (dossier: CaseRecordDTO) => void;
  onNavigateToOrion?: () => void;
}

interface HyderabadMapWorkspaceProps extends HyderabadMapViewProps {
  sdkAvailable: boolean;
  sdkUnavailableReason: string | null;
  placesLib: google.maps.PlacesLibrary | null;
}

function HyderabadMapWorkspace({
  cases = [],
  onSelectCase,
  onNavigateToOrion,
  sdkAvailable,
  sdkUnavailableReason,
  placesLib,
}: HyderabadMapWorkspaceProps) {
  const map3dRef = useRef<Map3DRef | null>(null);
  const map2dRef = useRef<google.maps.Map | null>(null);

  const [webgl2Available] = useState<boolean>(() => detectWebGL2Support());
  const [renderEngine, setRenderEngine] = useState<'3d' | '2d'>(() =>
    detectWebGL2Support() ? '3d' : '2d',
  );
  const [map3dMode, setMap3dMode] = useState<MapMode>(MapMode.HYBRID);
  const [showCasePins, setShowCasePins] = useState(true);
  const [cameraHud, setCameraHud] = useState<Hyderabad3DCameraState>(HYDERABAD_3D_DEFAULT_CAMERA);
  const [isOrbiting, setIsOrbiting] = useState(false);

  // All 11 Hyderabad hubs are immediately ready on first load from one bundled source of truth.
  const hubs = HYDERABAD_BUNDLED_HUBS;

  const [searchResults, setSearchResults] = useState<ResolvedHyderabadPlace[]>([]);
  const [nearbyResults, setNearbyResults] = useState<ResolvedHyderabadPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<ResolvedHyderabadPlace | null>(null);
  const [zoneFilter, setZoneFilter] = useState<'all' | HyderabadZoneCategory>('all');
  const [searchInput, setSearchInput] = useState('');

  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [activeNearbyId, setActiveNearbyId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [quotaCooldownSec, setQuotaCooldownSec] = useState<number>(() =>
    placesQuotaCircuit.remainingSeconds(),
  );

  // Single-flight, stale-response-safe, zero-auto-retry Places controller
  const searchControllerRef = useRef(
    createExternalPlacesSearchController<ResolvedHyderabadPlace[]>({
      cache: placesTextSearchCache as BoundedTtlCache<ResolvedHyderabadPlace[]>,
      circuit: placesQuotaCircuit,
    }),
  );

  // Update displayed cooldown timer only while paused; never auto-fires a request on expiry
  useEffect(() => {
    if (quotaCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      const remaining = placesQuotaCircuit.remainingSeconds();
      setQuotaCooldownSec(remaining);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [quotaCooldownSec]);

  const placesQuotaPaused = quotaCooldownSec > 0;

  const openCaseByCode = useCallback(
    (caseCode: string) => {
      if (!onSelectCase) return;
      const foundCase = cases.find((c) => c.caseCode === caseCode);
      if (foundCase) onSelectCase(foundCase);
    },
    [cases, onSelectCase],
  );

  const stopOrbitIfRunning = useCallback(() => {
    setIsOrbiting(false);
    try {
      map3dRef.current?.stopCameraAnimation();
    } catch {
      // Ignore if 3D map is unmounted or not animating
    }
  }, []);

  const flyTo3DCamera = useCallback(
    (target: Hyderabad3DCameraState, durationMillis = 1500) => {
      stopOrbitIfRunning();
      setCameraHud(target);
      if (!sdkAvailable) return;
      if (renderEngine === '3d' && map3dRef.current) {
        try {
          map3dRef.current.flyCameraTo({
            endCamera: {
              center: { lat: target.lat, lng: target.lng, altitude: target.altitude },
              range: target.range,
              tilt: target.tilt,
              heading: target.heading,
              roll: target.roll,
            },
            durationMillis,
          });
        } catch {
          const el = map3dRef.current.map3d;
          if (el) {
            el.center = { lat: target.lat, lng: target.lng, altitude: target.altitude };
            el.range = target.range;
            el.tilt = target.tilt;
            el.heading = target.heading;
          }
        }
      } else if (map2dRef.current) {
        map2dRef.current.panTo({ lat: target.lat, lng: target.lng });
        map2dRef.current.setZoom(target.range <= 3500 ? 15 : target.range <= 10000 ? 13 : 11);
      }
    },
    [renderEngine, sdkAvailable, stopOrbitIfRunning],
  );

  const focusPlaceOnMap = useCallback(
    (place: ResolvedHyderabadPlace, rangeMeters = 2400) => {
      setSelectedPlace(place);
      const nextCam = buildLandmarkFocusCamera(
        place.lat,
        place.lng,
        rangeMeters,
        cameraHud.tilt < 25 ? 64 : cameraHud.tilt,
        cameraHud.heading,
      );
      flyTo3DCamera(nextCam, 1550);
    },
    [cameraHud.heading, cameraHud.tilt, flyTo3DCamera],
  );

  const handleOrbitTarget = useCallback(
    (place?: ResolvedHyderabadPlace | null) => {
      if (!sdkAvailable || renderEngine !== '3d' || !map3dRef.current) {
        setStatusMessage('Switch to Photorealistic 3D mode to fly a 360° aerial orbit.');
        return;
      }
      if (isOrbiting && !place) {
        stopOrbitIfRunning();
        return;
      }

      const targetLat = place?.lat ?? selectedPlace?.lat ?? cameraHud.lat;
      const targetLng = place?.lng ?? selectedPlace?.lng ?? cameraHud.lng;
      const orbitRange =
        place || selectedPlace
          ? clamp3DRange(Math.min(cameraHud.range, 2800))
          : clamp3DRange(cameraHud.range);
      const orbitTilt = clamp3DTilt(Math.max(cameraHud.tilt, 62));

      setIsOrbiting(true);
      setCameraHud((prev) => ({
        ...prev,
        lat: targetLat,
        lng: targetLng,
        range: orbitRange,
        tilt: orbitTilt,
      }));

      try {
        map3dRef.current.flyCameraAround({
          camera: {
            center: { lat: targetLat, lng: targetLng, altitude: 0 },
            range: orbitRange,
            tilt: orbitTilt,
            heading: cameraHud.heading,
            roll: 0,
          },
          durationMillis: 24000,
          repeatCount: 1,
        });
      } catch {
        setIsOrbiting(false);
      }
    },
    [
      cameraHud.heading,
      cameraHud.lat,
      cameraHud.lng,
      cameraHud.range,
      cameraHud.tilt,
      isOrbiting,
      renderEngine,
      sdkAvailable,
      selectedPlace,
      stopOrbitIfRunning,
    ],
  );

  const handleResetView = useCallback(() => {
    searchControllerRef.current.invalidateForLocalQuery();
    setSelectedPlace(null);
    setSearchResults([]);
    setNearbyResults([]);
    setActiveNearbyId(null);
    setStatusMessage(null);
    flyTo3DCamera(HYDERABAD_3D_DEFAULT_CAMERA, 1600);
  }, [flyTo3DCamera]);

  const handleZoomStep = useCallback(
    (direction: 'in' | 'out') => {
      const nextRange = computeRangeStep(cameraHud.range, direction);
      flyTo3DCamera({ ...cameraHud, range: nextRange }, 650);
    },
    [cameraHud, flyTo3DCamera],
  );

  const handleRotateHeading = useCallback(
    (deltaDegrees: number) => {
      const nextHeading = normalizeHeading(cameraHud.heading + deltaDegrees);
      flyTo3DCamera({ ...cameraHud, heading: nextHeading }, 600);
    },
    [cameraHud, flyTo3DCamera],
  );

  const handleToggleTilt = useCallback(() => {
    const nextTilt = cameraHud.tilt >= 35 ? 0 : 64;
    flyTo3DCamera({ ...cameraHud, tilt: nextTilt }, 750);
  }, [cameraHud, flyTo3DCamera]);

  const handleCameraChanged = useCallback((ev: Map3DCameraChangedEvent) => {
    const { center, range, tilt, heading, roll } = ev.detail;
    setCameraHud({
      lat: center?.lat ?? HYDERABAD_3D_DEFAULT_CAMERA.lat,
      lng: center?.lng ?? HYDERABAD_3D_DEFAULT_CAMERA.lng,
      altitude: center?.altitude ?? 0,
      range: clamp3DRange(range ?? HYDERABAD_3D_DEFAULT_CAMERA.range),
      tilt: clamp3DTilt(tilt ?? HYDERABAD_3D_DEFAULT_CAMERA.tilt),
      heading: normalizeHeading(heading ?? HYDERABAD_3D_DEFAULT_CAMERA.heading),
      roll: Math.round(roll ?? 0),
    });
  }, []);

  const visibleHubs = useMemo(
    () => filterHyderabadLandmarks(hubs, zoneFilter, searchInput),
    [hubs, zoneFilter, searchInput],
  );

  const caseMarkers = useMemo(
    () => mapCasesToHyderabadMarkers(cases, hubs),
    [cases, hubs],
  );

  const visibleCaseMarkers = useMemo(
    () => filterHyderabadCases(caseMarkers, searchInput),
    [caseMarkers, searchInput],
  );

  const allMarkers = useMemo(() => {
    const byId: Record<string, ResolvedHyderabadPlace> = {};
    for (const item of visibleHubs) byId[item.placeId] = item;
    if (showCasePins) {
      for (const item of visibleCaseMarkers) byId[item.placeId] = item;
    }
    for (const item of searchResults) byId[item.placeId] = item;
    for (const item of nearbyResults) {
      if (!byId[item.placeId]) byId[item.placeId] = item;
    }
    return Object.values(byId);
  }, [visibleHubs, showCasePins, visibleCaseMarkers, searchResults, nearbyResults]);

  const handleLocalInputChange = (nextValue: string) => {
    // Invalidate any in-flight external Places request so a stale response can never overwrite this newer local query
    searchControllerRef.current.invalidateForLocalQuery();
    setSearchInput(nextValue);
    if (searchResults.length > 0) {
      setSearchResults([]);
    }
  };

  // Submitting the search form (Enter) focuses matching local case or hub with ZERO Places calls.
  const handleLocalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQuery = sanitizeMapSearchQuery(searchInput);
    if (!cleanQuery) return;
    if (visibleCaseMarkers[0]) {
      if (!showCasePins) setShowCasePins(true);
      focusPlaceOnMap(visibleCaseMarkers[0], 1800);
      setStatusMessage(
        `Focused local case ${visibleCaseMarkers[0].caseCode} (${visibleCaseMarkers[0].name}).`,
      );
      return;
    }
    if (visibleHubs[0]) {
      focusPlaceOnMap(visibleHubs[0], 2400);
      setStatusMessage(`Focused Hyderabad hub ${visibleHubs[0].name} (local directory).`);
      return;
    }
    setStatusMessage(
      `No local hubs or live cases matched "${cleanQuery}". Use "Search Google Places" for broader Hyderabad addresses.`,
    );
  };

  const resolvePlacesLibrary = useCallback(async (): Promise<google.maps.PlacesLibrary | null> => {
    if (placesLib) return placesLib;
    if (typeof window !== 'undefined' && window.google?.maps?.importLibrary) {
      try {
        return (await window.google.maps.importLibrary('places')) as google.maps.PlacesLibrary;
      } catch {
        return null;
      }
    }
    return null;
  }, [placesLib]);

  // Explicit user-triggered Google Places search: at most ONE upstream Places request per click, zero auto-retries on 429.
  const handleExplicitPlacesSearch = async () => {
    const cleanQuery = sanitizeMapSearchQuery(searchInput);
    if (!cleanQuery) {
      setStatusMessage('Enter a Hyderabad street, landmark, or metro station before searching Google Places.');
      return;
    }
    if (!sdkAvailable) {
      setStatusMessage(
        'Google Places is currently unavailable. Local search across all 11 Hyderabad hubs and live cases remains active.',
      );
      return;
    }

    const lowerQ = cleanQuery.toLowerCase();
    const cacheKey = `text:${lowerQ}`;

    if (searchControllerRef.current.isPending()) {
      return;
    }

    setSearchingPlaces(true);
    setStatusMessage(null);

    try {
      const activePlacesLib = await resolvePlacesLibrary();
      if (!activePlacesLib) {
        setStatusMessage(
          'Google Places is currently unavailable. Local search across all 11 Hyderabad hubs and live cases remains active.',
        );
        return;
      }
      const outcome = await searchControllerRef.current.submit(cacheKey, async () => {
        const { Place } = activePlacesLib;
        const { places } = await Place.searchByText({
          textQuery: lowerQ.includes('hyderabad') ? cleanQuery : `${cleanQuery}, Hyderabad, India`,
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'primaryTypeDisplayName',
            'rating',
            'userRatingCount',
            'googleMapsURI',
          ],
          locationBias: HYDERABAD_SEARCH_BOUNDS,
          language: 'en',
          region: 'IN',
          maxResultCount: 6,
        });

        return (places ?? [])
          .map((p, idx) =>
            toResolvedPlace(p, {
              id: `search-${p.id || idx}`,
              fallbackName: cleanQuery,
              source: 'search',
              zoneCategory: 'district',
              zoneLabel: 'Google Places Result',
              accentHex: '#FF5263',
            }),
          )
          .filter((x): x is ResolvedHyderabadPlace => Boolean(x));
      });

      if (outcome.status === 'duplicate_pending' || outcome.status === 'stale_discarded') {
        return;
      }

      if (outcome.status === 'quota_cooldown' || outcome.status === 'quota_tripped') {
        setQuotaCooldownSec(outcome.cooldownSec);
        setStatusMessage(null);
        if (outcome.status === 'quota_tripped') {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        return;
      }

      if (outcome.status === 'error') {
        setStatusMessage(outcome.message);
        return;
      }

      setQuotaCooldownSec(0);
      setSearchResults(outcome.results);
      if (outcome.results[0]) {
        focusPlaceOnMap(outcome.results[0], 2200);
        setStatusMessage(
          `${outcome.fromCache ? 'Loaded' : 'Found'} ${outcome.results.length} Google Places location(s) for "${cleanQuery}".`,
        );
      } else {
        setStatusMessage(`No additional Google Places results found for "${cleanQuery}".`);
      }
    } finally {
      setSearchingPlaces(false);
    }
  };

  // Explicit nearby preset lookup routed through the same single-flight, zero-auto-retry controller
  const handleNearbySearch = async (
    presetId: string,
    anchorPlace?: ResolvedHyderabadPlace | null,
  ) => {
    const preset = NEARBY_PLACE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (!sdkAvailable) {
      setStatusMessage(
        'Google Places nearby lookup is unavailable while the Maps SDK is offline. Local hubs and live cases remain searchable.',
      );
      return;
    }
    if (searchControllerRef.current.isPending()) return;

    const targetCenter = anchorPlace
      ? { lat: anchorPlace.lat, lng: anchorPlace.lng }
      : selectedPlace
        ? { lat: selectedPlace.lat, lng: selectedPlace.lng }
        : HYDERABAD_DEFAULT_CENTER;

    const nearbyKey = `nearby:${presetId}:${targetCenter.lat.toFixed(3)},${targetCenter.lng.toFixed(3)}`;

    setActiveNearbyId(presetId);
    setSearchingPlaces(true);
    setStatusMessage(null);

    try {
      const activePlacesLib = await resolvePlacesLibrary();
      if (!activePlacesLib) {
        setStatusMessage(
          'Google Places nearby lookup is unavailable while the Maps SDK is offline. Local hubs and live cases remain searchable.',
        );
        return;
      }
      const outcome = await searchControllerRef.current.submit(nearbyKey, async () => {
        const { Place } = activePlacesLib;
        const { places } = await Place.searchNearby({
          fields: [
            'id',
            'displayName',
            'formattedAddress',
            'location',
            'primaryTypeDisplayName',
            'rating',
            'userRatingCount',
            'googleMapsURI',
          ],
          locationRestriction: {
            center: targetCenter,
            radius: 3500,
          },
          includedPrimaryTypes: preset.includedPrimaryTypes,
          maxResultCount: 8,
          language: 'en',
          region: 'IN',
        });

        return (places ?? [])
          .map((p, idx) =>
            toResolvedPlace(p, {
              id: `nearby-${presetId}-${p.id || idx}`,
              fallbackName: preset.label,
              source: 'nearby',
              zoneCategory: 'heritage',
              zoneLabel: `Nearby · ${preset.label}`,
              accentHex: '#FFB547',
            }),
          )
          .filter((x): x is ResolvedHyderabadPlace => Boolean(x));
      });

      if (outcome.status === 'duplicate_pending' || outcome.status === 'stale_discarded') {
        return;
      }

      if (outcome.status === 'quota_cooldown' || outcome.status === 'quota_tripped') {
        setQuotaCooldownSec(outcome.cooldownSec);
        setStatusMessage(null);
        if (outcome.status === 'quota_tripped') {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        return;
      }

      if (outcome.status === 'error') {
        setStatusMessage(outcome.message);
        return;
      }

      setQuotaCooldownSec(0);
      setNearbyResults(outcome.results);
      flyTo3DCamera(
        buildLandmarkFocusCamera(targetCenter.lat, targetCenter.lng, 3600, 56, cameraHud.heading),
        1300,
      );
      setStatusMessage(
        outcome.results.length > 0
          ? `${outcome.fromCache ? 'Loaded' : 'Showing'} ${outcome.results.length} nearby ${preset.label.toLowerCase()} within 3.5 km.`
          : `No nearby ${preset.label.toLowerCase()} found within 3.5 km.`,
      );
    } finally {
      setSearchingPlaces(false);
    }
  };

  const distanceFromCenter = selectedPlace
    ? formatDistanceKm(
        computeHaversineMeters(
          HYDERABAD_DEFAULT_CENTER.lat,
          HYDERABAD_DEFAULT_CENTER.lng,
          selectedPlace.lat,
          selectedPlace.lng,
        ),
      )
    : null;

  const cleanSearch = sanitizeMapSearchQuery(searchInput);
  const liveSearchSummary = cleanSearch
    ? `Showing ${visibleHubs.length} Hyderabad ${visibleHubs.length === 1 ? 'hub' : 'hubs'} and ${visibleCaseMarkers.length} live ${visibleCaseMarkers.length === 1 ? 'case' : 'cases'} matching "${cleanSearch}".`
    : `Showing ${visibleHubs.length} of ${HYDERABAD_LANDMARKS.length} Hyderabad hubs and ${visibleCaseMarkers.length} live cases.`;

  return (
    <section className="space-y-5" aria-label="Hyderabad Photorealistic 3D City Map">
      {/* Screen-reader live summary for local filtering and Places status */}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="map-sr-announcements"
        className="sr-only"
      >
        {liveSearchSummary}
        {placesQuotaPaused
          ? ` Google Places is rate-limited for ${quotaCooldownSec} seconds. Local hub and case search remains available.`
          : ''}
        {statusMessage ? ` ${statusMessage}` : ''}
      </div>

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-white/8">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">
            HYDERABAD, TELANGANA · PHOTOREALISTIC 3D AERIAL MAP
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Hyderabad 3D City Map
          </h1>
          <p className="text-sm text-slate-300 mt-1">
            Search all 11 Hyderabad hubs and live reported cases locally with zero Places quota usage, or trigger an explicit Google Places search for broader street addresses.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {cases.length > 0 && (
            <button
              type="button"
              aria-pressed={showCasePins}
              onClick={() => setShowCasePins((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border text-xs cursor-pointer whitespace-nowrap transition-colors ${FOCUS_RING} ${
                showCasePins
                  ? 'border-[#FF5263]/50 bg-[#FF5263]/15 text-[#FFB4BC]'
                  : 'border-white/12 bg-[#0E1320] text-slate-200 hover:border-white/30'
              }`}
            >
              <MapPin className="w-3.5 h-3.5 text-[#FF5263]" aria-hidden="true" />
              <span>
                {showCasePins ? `Live Cases (${cases.length})` : `Show Cases (${cases.length})`}
              </span>
            </button>
          )}
          {sdkAvailable && renderEngine === '3d' && (
            <button
              type="button"
              onClick={() =>
                setMap3dMode((m) => (m === MapMode.HYBRID ? MapMode.SATELLITE : MapMode.HYBRID))
              }
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-white/12 bg-[#0E1320] text-xs text-slate-200 hover:border-[#35D6F2]/50 cursor-pointer whitespace-nowrap ${FOCUS_RING}`}
            >
              <Layers className="w-3.5 h-3.5 text-[#35D6F2]" aria-hidden="true" />
              <span>{map3dMode === MapMode.HYBRID ? 'Pure Satellite 3D' : '3D Hybrid Labels'}</span>
            </button>
          )}
          {sdkAvailable && webgl2Available && (
            <button
              type="button"
              onClick={() => {
                stopOrbitIfRunning();
                setRenderEngine((prev) => (prev === '3d' ? '2d' : '3d'));
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-white/12 bg-[#0E1320] text-xs text-slate-200 hover:border-[#35D6F2]/50 cursor-pointer whitespace-nowrap ${FOCUS_RING}`}
            >
              <Box className="w-3.5 h-3.5 text-[#FFB547]" aria-hidden="true" />
              <span>{renderEngine === '3d' ? 'Switch to 2D' : 'Switch to 3D'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleResetView}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-white/12 bg-[#0E1320] text-xs text-slate-200 hover:border-white/30 cursor-pointer whitespace-nowrap ${FOCUS_RING}`}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset 3D View</span>
          </button>
        </div>
      </div>

      {/* Local Search + Explicit Google Places Action + Zone Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center gap-3">
        <div className="flex-1 min-w-0">
          <form
            onSubmit={handleLocalSearchSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            role="search"
            aria-label="Search Hyderabad hubs, cases, or Google Places"
          >
            <div className="relative flex-1 min-w-0">
              <label htmlFor="hyderabad-local-search" className="sr-only">
                Search Hyderabad hubs and live reported cases locally
              </label>
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="hyderabad-local-search"
                type="text"
                role="searchbox"
                value={searchInput}
                maxLength={120}
                onChange={(e) => handleLocalInputChange(e.target.value)}
                placeholder="Filter 11 Hyderabad hubs or live cases locally (e.g. Charminar, Watch, CZ-2026)..."
                className={`w-full bg-[#101522] border border-white/15 rounded-md pl-9 pr-8 py-2.5 text-xs text-[#F4F5F7] placeholder:text-slate-400 focus:border-[#35D6F2] ${FOCUS_RING}`}
              />
              {searchInput && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    handleLocalInputChange('');
                    setStatusMessage(null);
                  }}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-300 hover:text-[#F4F5F7] rounded cursor-pointer ${FOCUS_RING}`}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={!cleanSearch}
                className={`px-3.5 py-2.5 rounded-md bg-[#35D6F2] text-[#090B12] text-xs font-semibold hover:bg-[#5ce0f6] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${FOCUS_RING}`}
              >
                Focus Match
              </button>
              <button
                type="button"
                data-testid="search-google-places-btn"
                disabled={searchingPlaces || !cleanSearch || !sdkAvailable || placesQuotaPaused}
                onClick={() => void handleExplicitPlacesSearch()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-md border border-[#35D6F2]/45 bg-[#101A2C] text-[#7BE3F7] text-xs font-semibold hover:bg-[#172640] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${FOCUS_RING}`}
              >
                {searchingPlaces ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {searchingPlaces
                    ? 'Searching Places…'
                    : placesQuotaPaused
                      ? `Places Paused (${quotaCooldownSec}s)`
                      : 'Search Google Places'}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Zone Filter Tabs */}
        <div
          className="flex flex-wrap items-center gap-1.5 shrink-0"
          role="group"
          aria-label="Filter Hyderabad hubs by zone"
        >
          {(
            [
              ['all', 'All Zones'],
              ['tech', 'Tech'],
              ['heritage', 'Heritage'],
              ['district', 'Districts'],
              ['transit', 'Transit'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={zoneFilter === key}
              onClick={() => setZoneFilter(key)}
              className={`px-2.5 py-2 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${FOCUS_RING} ${
                zoneFilter === key
                  ? 'bg-[#152036] text-[#35D6F2] border-[#35D6F2]/50'
                  : 'bg-[#0D111C] text-slate-200 border-white/12 hover:border-white/30'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Optional Explicit Nearby Places Discovery Strip */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono text-[11px] text-slate-300 mr-1">
          OPTIONAL PLACES NEARBY {selectedPlace ? `(${selectedPlace.name.toUpperCase()})` : '(HYDERABAD)'}:
        </span>
        {NEARBY_PLACE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            disabled={searchingPlaces || !sdkAvailable || placesQuotaPaused}
            onClick={() => void handleNearbySearch(preset.id)}
            className={`px-2.5 py-1.5 rounded-md border text-xs transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${FOCUS_RING} ${
              activeNearbyId === preset.id
                ? 'bg-[#FFB547]/15 text-[#FFB547] border-[#FFB547]/45'
                : 'bg-[#0D111C] text-slate-200 border-white/12 hover:border-white/30'
            }`}
          >
            {preset.label}
          </button>
        ))}
        {nearbyResults.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setNearbyResults([]);
              setActiveNearbyId(null);
              setStatusMessage(null);
            }}
            className={`text-[11px] text-slate-300 hover:text-[#F4F5F7] underline cursor-pointer ml-1 rounded px-1 ${FOCUS_RING}`}
          >
            Clear nearby pins
          </button>
        )}
      </div>

      {/* Quota Cooldown Banner (never auto-retries on expiry; waits for explicit user action) */}
      {placesQuotaPaused && (
        <div
          role="status"
          aria-live="polite"
          data-testid="places-quota-banner"
          className="px-4 py-2.5 rounded-md bg-[#1C160C] border border-[#FFB547]/50 text-xs text-[#FFE0AD] flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            Google Places quota limit reached (HTTP 429). External lookups are paused for{' '}
            <strong className="tabular-nums">{quotaCooldownSec}s</strong> — local search for all{' '}
            <strong>{HYDERABAD_LANDMARKS.length} Hyderabad hubs</strong> and all{' '}
            <strong>{cases.length} live reported cases</strong> remains fully available.
          </span>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          data-testid="map-status-banner"
          className="px-3.5 py-2 rounded-md bg-[#0E1422] border border-white/15 text-xs text-slate-200 flex items-center justify-between gap-2"
        >
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className={`text-slate-300 hover:text-[#F4F5F7] cursor-pointer p-1 rounded ${FOCUS_RING}`}
            aria-label="Dismiss status notice"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main 3D Map Viewport + Accessible Directory Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Photorealistic 3D Map Canvas OR Graceful SDK Fallback (8 cols) */}
        <div className="lg:col-span-8 space-y-3">
          <div
            data-testid="hyderabad-3d-map-stage"
            data-engine={sdkAvailable ? renderEngine : 'fallback'}
            className="relative w-full h-[560px] rounded-lg border border-white/12 overflow-hidden bg-[#060911]"
          >
            {!sdkAvailable ? (
              <div
                data-testid="maps-sdk-fallback"
                className="h-full w-full flex flex-col items-center justify-center p-6 text-center space-y-4 bg-[radial-gradient(circle_at_top,#122038_0%,#060911_72%)]"
              >
                <div className="p-3 rounded-full bg-[#FFB547]/15 border border-[#FFB547]/40 text-[#FFB547]">
                  <AlertTriangle className="w-6 h-6" aria-hidden="true" />
                </div>
                <div className="max-w-md space-y-2">
                  <p className="font-mono text-xs text-[#FFB547] uppercase tracking-wider">
                    INTERACTIVE MAP CANVAS UNAVAILABLE
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#F4F5F7]">
                    Local Hyderabad Hub &amp; Case Directory Active
                  </h2>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {sdkUnavailableReason ||
                      'Google Maps SDK could not be loaded in this session. All 11 Hyderabad hubs, local search, live reported cases, and Case Dossier details remain completely usable from the directory.'}
                  </p>
                </div>
                {selectedPlace && (
                  <div className="px-4 py-2.5 rounded-md bg-[#0E1422] border border-[#35D6F2]/40 text-xs text-slate-200 max-w-md">
                    Selected: <strong className="text-[#F4F5F7]">{selectedPlace.name}</strong> (
                    {selectedPlace.lat.toFixed(4)}, {selectedPlace.lng.toFixed(4)})
                  </div>
                )}
              </div>
            ) : renderEngine === '3d' ? (
              <Map3D
                ref={map3dRef}
                id="hyderabad-photorealistic-3d"
                mode={map3dMode}
                defaultCenter={{
                  lat: HYDERABAD_3D_DEFAULT_CAMERA.lat,
                  lng: HYDERABAD_3D_DEFAULT_CAMERA.lng,
                  altitude: HYDERABAD_3D_DEFAULT_CAMERA.altitude,
                }}
                defaultRange={HYDERABAD_3D_DEFAULT_CAMERA.range}
                defaultTilt={HYDERABAD_3D_DEFAULT_CAMERA.tilt}
                defaultHeading={HYDERABAD_3D_DEFAULT_CAMERA.heading}
                defaultRoll={HYDERABAD_3D_DEFAULT_CAMERA.roll}
                gestureHandling={GestureHandling.GREEDY}
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                onCameraChanged={handleCameraChanged}
                onAnimationEnd={() => setIsOrbiting(false)}
                onClick={() => {
                  if (isOrbiting) stopOrbitIfRunning();
                }}
                onError={() => {
                  setRenderEngine('2d');
                  setStatusMessage(
                    'Photorealistic 3D mode requires WebGL2 hardware support; switched to interactive satellite map.',
                  );
                }}
                style={{ width: '100%', height: '100%', display: 'block' }}
              >
                {allMarkers.map((place) => (
                  <Hyderabad3DMarkerItem
                    key={place.placeId}
                    place={place}
                    isSelected={selectedPlace?.placeId === place.placeId}
                    onSelect={(p) => focusPlaceOnMap(p, 2400)}
                    onClosePopover={() => setSelectedPlace(null)}
                    onOrbitPlace={(p) => handleOrbitTarget(p)}
                    onExploreNearby={(p) => void handleNearbySearch('cafe', p)}
                    onOpenCaseCode={openCaseByCode}
                  />
                ))}
              </Map3D>
            ) : (
              <Fallback2DMapStage
                markers={allMarkers}
                selectedPlace={selectedPlace}
                onSelect={(p) => focusPlaceOnMap(p, 2400)}
                onCloseInfo={() => setSelectedPlace(null)}
                onExploreNearby={(p) => void handleNearbySearch('cafe', p)}
                onOpenCaseCode={openCaseByCode}
                map2dRef={map2dRef}
              />
            )}

            {/* 3D Aerial Camera Control Dock */}
            {sdkAvailable && (
              <div
                className="absolute top-3 left-3 z-20 flex flex-col gap-1 bg-[#060911]/88 backdrop-blur-md border border-white/15 rounded-md p-1.5 shadow-xl"
                aria-label="3D map camera controls"
              >
                <button
                  type="button"
                  onClick={() => handleZoomStep('in')}
                  aria-label="Zoom in 3D camera"
                  title="Zoom in"
                  className={`p-2 text-slate-200 hover:text-[#35D6F2] hover:bg-white/[0.06] rounded cursor-pointer ${FOCUS_RING}`}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
                <div className="text-[10px] font-mono text-center text-[#35D6F2] tabular-nums py-0.5 border-y border-white/8">
                  {formatCameraRange(cameraHud.range)}
                </div>
                <button
                  type="button"
                  onClick={() => handleZoomStep('out')}
                  aria-label="Zoom out 3D camera"
                  title="Zoom out"
                  className={`p-2 text-slate-200 hover:text-[#35D6F2] hover:bg-white/[0.06] rounded cursor-pointer ${FOCUS_RING}`}
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </button>

                {renderEngine === '3d' && (
                  <>
                    <div className="border-t border-white/10 my-0.5" />
                    <button
                      type="button"
                      onClick={handleToggleTilt}
                      aria-label={
                        cameraHud.tilt >= 35
                          ? 'Switch to top-down view'
                          : 'Switch to 3D tilted view'
                      }
                      title={cameraHud.tilt >= 35 ? 'Top-Down (0°)' : '3D Oblique (64°)'}
                      className={`px-1.5 py-1.5 text-[10px] font-mono font-semibold text-slate-200 hover:text-[#35D6F2] hover:bg-white/[0.06] rounded cursor-pointer ${FOCUS_RING}`}
                    >
                      {cameraHud.tilt >= 35 ? '2D°' : '3D°'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotateHeading(-35)}
                      aria-label="Rotate camera counter-clockwise"
                      title="Rotate left"
                      className={`p-2 text-slate-200 hover:text-[#35D6F2] hover:bg-white/[0.06] rounded cursor-pointer ${FOCUS_RING}`}
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRotateHeading(35)}
                      aria-label="Rotate camera clockwise"
                      title="Rotate right"
                      className={`p-2 text-slate-200 hover:text-[#35D6F2] hover:bg-white/[0.06] rounded cursor-pointer ${FOCUS_RING}`}
                    >
                      <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOrbitTarget()}
                      aria-label={isOrbiting ? 'Stop 360 degree orbit' : 'Start 360 degree orbit'}
                      title={isOrbiting ? 'Stop 360° orbit' : '360° Aerial Orbit'}
                      className={`p-2 rounded cursor-pointer transition-colors ${FOCUS_RING} ${
                        isOrbiting
                          ? 'bg-[#35D6F2]/20 text-[#35D6F2]'
                          : 'text-slate-200 hover:text-[#FFB547] hover:bg-white/[0.06]'
                      }`}
                    >
                      {isOrbiting ? (
                        <Square className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <Orbit className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleResetView}
                  aria-label="Center 3D map on Hyderabad"
                  title="Recenter on Hyderabad"
                  className={`p-2 text-slate-200 hover:text-[#FFB547] hover:bg-white/[0.06] rounded border-t border-white/10 cursor-pointer ${FOCUS_RING}`}
                >
                  <Compass className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {/* 3D Camera Telemetry Bar (Bottom Left) */}
            {sdkAvailable && (
              <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-md bg-[#060911]/84 backdrop-blur-sm border border-white/12 text-[11px] font-mono text-slate-200 tabular-nums pointer-events-none">
                <span>Tilt {cameraHud.tilt}°</span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span>Heading {cameraHud.heading}°</span>
                <span aria-hidden="true" className="text-slate-500">
                  ·
                </span>
                <span>Range {formatCameraRange(cameraHud.range)}</span>
              </div>
            )}
          </div>

          {/* Map Legend */}
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs text-slate-300">
            <div className="flex flex-wrap items-center gap-5">
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#35D6F2] inline-block" aria-hidden="true" />
                Tech Corridor
              </span>
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FFB547] inline-block" aria-hidden="true" />
                Heritage &amp; Nearby
              </span>
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#8B6CFF] inline-block" aria-hidden="true" />
                Urban Districts
              </span>
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" aria-hidden="true" />
                Transit &amp; Found
              </span>
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FF5263] inline-block" aria-hidden="true" />
                Lost Case / Search
              </span>
            </div>
            <span className="text-[11px] text-slate-400">
              Drag to pan · Hold Ctrl + drag to tilt or rotate 3D camera
            </span>
          </div>
        </div>

        {/* Right: Selected Location Card + 11 Bundled Hyderabad Hubs + Live Reported Cases (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          {selectedPlace ? (
            <div
              data-testid="selected-place-card"
              className="cz-surface rounded-lg border border-[#35D6F2]/40 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p
                    className="font-mono text-[11px] tracking-wider uppercase"
                    style={{ color: selectedPlace.accentHex }}
                  >
                    {selectedPlace.zoneLabel}
                  </p>
                  <h2 className="font-display text-lg font-bold text-[#F4F5F7] mt-0.5">
                    {selectedPlace.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPlace(null)}
                  aria-label="Close location card"
                  className={`p-1 text-slate-300 hover:text-[#F4F5F7] rounded cursor-pointer ${FOCUS_RING}`}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <p className="text-xs text-slate-200 leading-relaxed">
                {selectedPlace.formattedAddress}
              </p>

              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pt-2 border-t border-white/8 text-xs">
                <div>
                  <p className="text-[10px] text-slate-400 font-mono">COORDINATES</p>
                  <p className="font-mono text-[11px] text-slate-200 tabular-nums mt-0.5 whitespace-nowrap">
                    {selectedPlace.lat.toFixed(4)}, {selectedPlace.lng.toFixed(4)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-400 font-mono">FROM CENTER</p>
                  <p className="font-mono text-[11px] text-[#35D6F2] tabular-nums mt-0.5 whitespace-nowrap">
                    {distanceFromCenter}
                  </p>
                </div>
              </div>

              {selectedPlace.rating !== null && (
                <div className="flex items-center gap-2 text-xs text-slate-200">
                  <Star className="w-3.5 h-3.5 text-[#FFB547] fill-[#FFB547]" aria-hidden="true" />
                  <span className="font-mono font-semibold text-[#F4F5F7] tabular-nums">
                    {selectedPlace.rating.toFixed(1)}
                  </span>
                  {selectedPlace.userRatingCount !== null && (
                    <span className="text-slate-300 tabular-nums">
                      ({selectedPlace.userRatingCount.toLocaleString()} Google ratings)
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-2 border-t border-white/8">
                {sdkAvailable && renderEngine === '3d' && (
                  <button
                    type="button"
                    onClick={() => handleOrbitTarget(selectedPlace)}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#35D6F2] text-[#090B12] text-xs font-semibold hover:bg-[#5ce0f6] cursor-pointer whitespace-nowrap ${FOCUS_RING}`}
                  >
                    <Orbit className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>360° Fly-Around</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={searchingPlaces || !sdkAvailable || placesQuotaPaused}
                  onClick={() => void handleNearbySearch('transit', selectedPlace)}
                  className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-white/15 bg-[#0E1525] text-xs text-slate-200 hover:border-[#35D6F2]/50 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap ${FOCUS_RING}`}
                >
                  <Navigation className="w-3.5 h-3.5 text-[#35D6F2]" aria-hidden="true" />
                  <span>Nearby Transit</span>
                </button>
                {selectedPlace.googleMapsURI && (
                  <a
                    href={selectedPlace.googleMapsURI}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-white/15 text-xs text-slate-200 hover:border-white/35 whitespace-nowrap ${FOCUS_RING}`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Google Maps</span>
                  </a>
                )}
              </div>

              {selectedPlace.caseCode && onSelectCase && (
                <button
                  type="button"
                  onClick={() => openCaseByCode(selectedPlace.caseCode!)}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#2563EB] text-white text-xs font-semibold hover:bg-blue-600 cursor-pointer ${FOCUS_RING}`}
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Case Dossier ({selectedPlace.caseCode})</span>
                </button>
              )}

              {onNavigateToOrion && (
                <button
                  type="button"
                  onClick={onNavigateToOrion}
                  className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#8B6CFF]/40 bg-[#8B6CFF]/12 text-xs text-[#D7CBFF] hover:bg-[#8B6CFF]/20 cursor-pointer ${FOCUS_RING}`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Query ORION About This Sector</span>
                </button>
              )}
            </div>
          ) : (
            <div className="cz-surface rounded-lg border border-white/10 p-4 text-xs text-slate-300">
              Select any Hyderabad hub or live reported case below (or click an extruded 3D pin) to inspect coordinates and open its full dossier.
            </div>
          )}

          {/* Hyderabad Key Locations Directory — 11/11 ready on first load */}
          <div className="cz-surface rounded-lg border border-white/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
                Hyderabad Key Locations
              </h2>
              <span
                data-testid="hub-count-badge"
                className="font-mono text-[11px] text-[#35D6F2] tabular-nums whitespace-nowrap shrink-0"
              >
                {visibleHubs.length} / {HYDERABAD_LANDMARKS.length}
              </span>
            </div>

            {visibleHubs.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">
                No Hyderabad hubs match &ldquo;{cleanSearch}&rdquo; in this zone filter.
              </p>
            ) : (
              <ul className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1" aria-label="Hyderabad key locations">
                {visibleHubs.map((hub) => {
                  const isSelected = selectedPlace?.placeId === hub.placeId;
                  return (
                    <li key={hub.id}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => focusPlaceOnMap(hub, 2400)}
                        className={`w-full text-left px-3 py-2 rounded-md border transition-colors flex items-start gap-2.5 cursor-pointer ${FOCUS_RING} ${
                          isSelected
                            ? 'bg-[#152036] border-[#35D6F2]/60 text-[#F4F5F7]'
                            : 'bg-[#0C101B] border-white/10 hover:border-white/30 text-slate-200'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                          style={{ backgroundColor: hub.accentHex }}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium leading-snug">{hub.name}</span>
                          <span className="block font-mono text-[10px] text-slate-300 mt-0.5">
                            {hub.zoneLabel}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Live Reported Lost & Found Cases on Map — Keyboard-equivalent list actions */}
          {caseMarkers.length > 0 && (
            <div className="cz-surface rounded-lg border border-white/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-[#F4F5F7]">
                  Live Reported Cases
                </h2>
                <span
                  data-testid="live-cases-count-badge"
                  className="font-mono text-[11px] text-[#35D6F2] tabular-nums"
                >
                  {visibleCaseMarkers.length} / {caseMarkers.length} pinned
                </span>
              </div>

              {visibleCaseMarkers.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  No live cases match &ldquo;{cleanSearch}&rdquo;.
                </p>
              ) : (
                <ul
                  className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1"
                  aria-label="Live reported cases on Hyderabad map"
                >
                  {visibleCaseMarkers.map((cm) => {
                    const isSelected = selectedPlace?.id === cm.id;
                    return (
                      <li
                        key={cm.id}
                        className={`rounded-md border transition-colors flex items-stretch gap-1 p-1 ${
                          isSelected
                            ? 'bg-[#152036] border-[#35D6F2]/60'
                            : 'bg-[#0C101B] border-white/10 hover:border-white/25'
                        }`}
                      >
                        <button
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => {
                            if (!showCasePins) setShowCasePins(true);
                            focusPlaceOnMap(cm, 1800);
                          }}
                          className={`flex-1 min-w-0 text-left px-2 py-1.5 rounded flex items-start gap-2 cursor-pointer text-slate-100 ${FOCUS_RING}`}
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                            style={{ backgroundColor: cm.accentHex }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs font-medium leading-snug truncate">
                              {cm.name}
                            </span>
                            <span className="block font-mono text-[10px] text-slate-300 mt-0.5 truncate">
                              {cm.caseCode} · {cm.caseStatus?.replace('_', ' ')}
                            </span>
                          </span>
                        </button>
                        {cm.caseCode && onSelectCase && (
                          <button
                            type="button"
                            data-testid={`open-case-btn-${cm.caseCode}`}
                            aria-label={`Open dossier details for ${cm.name} (${cm.caseCode})`}
                            onClick={() => {
                              if (!showCasePins) setShowCasePins(true);
                              openCaseByCode(cm.caseCode!);
                            }}
                            className={`shrink-0 px-2.5 py-1.5 rounded bg-[#1A2642] hover:bg-[#2563EB] text-[#E2ECFF] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${FOCUS_RING}`}
                          >
                            <FileText className="w-3 h-3" aria-hidden="true" />
                            <span>Details</span>
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* External Google Places Results List (only shown after explicit user trigger) */}
          {searchResults.length > 0 && (
            <div className="cz-surface rounded-lg border border-[#FF5263]/35 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-[#FFB4BC]">
                  Google Places Results ({searchResults.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setSearchResults([])}
                  className={`text-[11px] text-slate-300 hover:text-white underline cursor-pointer rounded px-1 ${FOCUS_RING}`}
                >
                  Clear
                </button>
              </div>
              <ul className="space-y-1.5 max-h-[200px] overflow-y-auto pr-1">
                {searchResults.map((item) => (
                  <li key={item.placeId}>
                    <button
                      type="button"
                      onClick={() => focusPlaceOnMap(item, 1800)}
                      className={`w-full text-left px-3 py-2 rounded bg-[#0C101B] border border-white/10 hover:border-[#FF5263]/50 cursor-pointer ${FOCUS_RING}`}
                    >
                      <span className="block text-xs font-medium text-[#F4F5F7] truncate">
                        {item.name}
                      </span>
                      <span className="block text-[11px] text-slate-300 truncate mt-0.5">
                        {item.formattedAddress}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Nearby Places List when active */}
          {nearbyResults.length > 0 && (
            <div className="cz-surface rounded-lg border border-[#FFB547]/30 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-[#FFB547]">
                  Nearby Places ({nearbyResults.length})
                </h2>
              </div>
              <ul className="space-y-1.5 max-h-[220px] overflow-y-auto pr-1">
                {nearbyResults.map((item) => (
                  <li key={item.placeId}>
                    <button
                      type="button"
                      onClick={() => focusPlaceOnMap(item, 1400)}
                      className={`w-full text-left px-3 py-2 rounded bg-[#0C101B] border border-white/10 hover:border-[#FFB547]/50 cursor-pointer ${FOCUS_RING}`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#F4F5F7] truncate">{item.name}</span>
                        {item.rating !== null && (
                          <span className="font-mono text-[11px] text-[#FFB547] shrink-0 tabular-nums">
                            ★ {item.rating.toFixed(1)}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-300 truncate mt-0.5">
                        {item.formattedAddress}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function HyderabadMapView({
  cases,
  onSelectCase,
  onNavigateToOrion,
}: HyderabadMapViewProps) {
  const [sdkFailed, setSdkFailed] = useState<boolean>(() => !MAPS_API_KEY || isForcedSdkFallback());
  const [sdkReason, setSdkReason] = useState<string | null>(() => {
    if (!MAPS_API_KEY) {
      return 'VITE_GOOGLE_MAPS_API_KEY is not configured. All 11 Hyderabad hubs and live reported cases remain fully searchable in the directory.';
    }
    if (isForcedSdkFallback()) {
      return 'Google Maps SDK fallback mode active. All 11 Hyderabad hubs, live case search, and Case Dossier details remain usable.';
    }
    return null;
  });
  const [placesLib, setPlacesLib] = useState<google.maps.PlacesLibrary | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const w = window as unknown as { gm_authFailure?: () => void };
    const previousHandler = w.gm_authFailure;
    w.gm_authFailure = () => {
      setSdkFailed(true);
      setSdkReason(
        'Google Maps authentication failed for this preview session. All 11 Hyderabad hubs and live reported cases remain searchable locally.',
      );
      previousHandler?.();
    };
    return () => {
      w.gm_authFailure = previousHandler;
    };
  }, []);

  if (sdkFailed) {
    return (
      <HyderabadMapWorkspace
        cases={cases}
        onSelectCase={onSelectCase}
        onNavigateToOrion={onNavigateToOrion}
        sdkAvailable={false}
        sdkUnavailableReason={sdkReason}
        placesLib={null}
      />
    );
  }

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      language="en"
      region="IN"
      libraries={['maps3d', 'places', 'marker']}
      onError={() => {
        setSdkFailed(true);
        setSdkReason(
          'Google Maps JavaScript SDK failed to load. Local search across all 11 Hyderabad hubs and live reported cases remains active.',
        );
      }}
    >
      <PlacesLibraryBridge onLibraryChange={setPlacesLib} />
      <HyderabadMapWorkspace
        cases={cases}
        onSelectCase={onSelectCase}
        onNavigateToOrion={onNavigateToOrion}
        sdkAvailable
        sdkUnavailableReason={null}
        placesLib={placesLib}
      />
    </APIProvider>
  );
}

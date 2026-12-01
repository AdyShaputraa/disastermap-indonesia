'use client';

import type {
  AdministrativeLayerResponse,
  FacilitiesLayerResponse,
  RiskZonesLayerResponse,
} from '@disastermap/shared';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import { formatCoordinate, formatDateTime } from '@/lib/format';
import {
  circlePolygon,
  EMPTY_EVENTS,
  MAP_COLORS,
  type MapEventCollection,
  type MapEventProperties,
} from '@/lib/map-data';
import type { MapLayers, Theme } from '@/stores/ui-store';

interface MapCanvasProps {
  events: MapEventCollection;
  facilities?: FacilitiesLayerResponse['data'];
  riskZones?: RiskZonesLayerResponse['data'];
  administrativeAreas?: AdministrativeLayerResponse['data'];
  layers: MapLayers;
  theme: Theme;
  selectedId: string | null;
  analysisPoint: [number, number] | null;
  analysisRadiusKm: number;
  analysisPicking: boolean;
  onSelectEvent: (id: string) => void;
  onPickPoint: (point: [number, number]) => void;
  onClearSelection: () => void;
}

interface InstallState {
  events: MapEventCollection;
  facilities?: FacilitiesLayerResponse['data'];
  riskZones?: RiskZonesLayerResponse['data'];
  administrativeAreas?: AdministrativeLayerResponse['data'];
  layers: MapLayers;
  theme: Theme;
  selectedId: string | null;
  analysisPoint: [number, number] | null;
  analysisRadiusKm: number;
}

interface HoverState {
  x: number;
  y: number;
  title: string;
  hazard: string;
  severity: string;
  occurredAt: string;
  coordinates: [number, number];
}

const EMPTY_COLLECTION = { type: 'FeatureCollection' as const, features: [] };

function asGeoJson(value: unknown): GeoJSON.GeoJSON {
  return value as GeoJSON.GeoJSON;
}

function ensureSource(
  map: MapLibreMap,
  id: string,
  data: unknown,
  options: Record<string, unknown> = {},
) {
  const existing = map.getSource(id);

  if (existing) {
    (existing as GeoJSONSource).setData(asGeoJson(data));
    return;
  }

  map.addSource(id, {
    type: 'geojson',
    data: asGeoJson(data),
    ...options,
  });
}

function ensureLayer(map: MapLibreMap, layer: maplibregl.LayerSpecification) {
  if (!map.getLayer(layer.id)) {
    map.addLayer(layer);
  }
}

function visibility(value: boolean): 'visible' | 'none' {
  return value ? 'visible' : 'none';
}

function installLayers(map: MapLibreMap, state: InstallState) {
  const colors = MAP_COLORS[state.theme];
  const selectedId = state.selectedId ?? '';

  ensureSource(map, 'administrative-areas', state.administrativeAreas ?? EMPTY_COLLECTION);
  ensureSource(map, 'risk-zones', state.riskZones ?? EMPTY_COLLECTION);
  ensureSource(map, 'events-heat', state.events, { generateId: false });
  ensureSource(map, 'events', state.events, {
    cluster: true,
    clusterMaxZoom: 8,
    clusterRadius: 46,
    clusterProperties: {
      maxSeverity: ['max', ['get', 'severityWeight']],
    },
  });
  ensureSource(map, 'facilities', state.facilities ?? EMPTY_COLLECTION);
  ensureSource(
    map,
    'analysis-area',
    state.analysisPoint
      ? {
          type: 'Feature',
          geometry: circlePolygon(state.analysisPoint, state.analysisRadiusKm),
          properties: {},
        }
      : EMPTY_COLLECTION,
  );
  ensureSource(
    map,
    'analysis-center',
    state.analysisPoint
      ? {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: state.analysisPoint },
          properties: {},
        }
      : EMPTY_COLLECTION,
  );

  ensureLayer(map, {
    id: 'administrative-line',
    type: 'line',
    source: 'administrative-areas',
    layout: {
      visibility: visibility(state.layers.administrativeAreas),
      'line-join': 'round',
    },
    paint: {
      'line-color': colors.boundary,
      'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.7, 8, 1.4],
      'line-dasharray': [2, 2],
      'line-opacity': 0.8,
    },
  });

  ensureLayer(map, {
    id: 'risk-zone-fill',
    type: 'fill',
    source: 'risk-zones',
    layout: { visibility: visibility(state.layers.riskZones) },
    paint: {
      'fill-color': colors.risk,
      'fill-opacity': ['interpolate', ['linear'], ['zoom'], 3, 0.08, 8, 0.16],
    },
  });

  ensureLayer(map, {
    id: 'risk-zone-line',
    type: 'line',
    source: 'risk-zones',
    layout: { visibility: visibility(state.layers.riskZones) },
    paint: {
      'line-color': colors.risk,
      'line-width': 1.2,
      'line-opacity': 0.85,
    },
  });

  ensureLayer(map, {
    id: 'event-heat',
    type: 'heatmap',
    source: 'events-heat',
    layout: { visibility: visibility(state.layers.heatmap) },
    paint: {
      'heatmap-weight': ['interpolate', ['linear'], ['get', 'severityWeight'], 1, 0.25, 4, 0.9],
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.48, 7, 0.95, 11, 1.35],
      'heatmap-color': [
        'interpolate',
        ['linear'],
        ['heatmap-density'],
        0,
        colors.heat[0],
        0.2,
        colors.heat[1],
        0.45,
        colors.heat[2],
        0.7,
        colors.heat[3],
        1,
        colors.heat[4],
      ],
      'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 18, 6, 30, 10, 52],
      'heatmap-opacity': state.theme === 'dark' ? 0.82 : 0.62,
    },
  });

  ensureLayer(map, {
    id: 'facility-points',
    type: 'circle',
    source: 'facilities',
    layout: { visibility: visibility(state.layers.facilities) },
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 2.4, 8, 4.2, 12, 6],
      'circle-color': colors.surface,
      'circle-stroke-color': colors.facility,
      'circle-stroke-width': 1.6,
      'circle-opacity': 0.96,
    },
  });

  ensureLayer(map, {
    id: 'event-clusters',
    type: 'circle',
    source: 'events',
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': colors.accent,
      'circle-radius': ['step', ['get', 'point_count'], 15, 5, 19, 25, 24, 100, 30],
      'circle-stroke-color': colors.surface,
      'circle-stroke-width': 2,
      'circle-opacity': 0.94,
    },
  });

  ensureLayer(map, {
    id: 'event-cluster-count',
    type: 'symbol',
    source: 'events',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': ['get', 'point_count_abbreviated'],
      'text-font': ['Noto Sans Regular'],
      'text-size': 11,
      'text-allow-overlap': true,
    },
    paint: {
      'text-color': colors.accentText,
    },
  });

  ensureLayer(map, {
    id: 'events-points',
    type: 'circle',
    source: 'events',
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-radius': [
        'interpolate',
        ['linear'],
        ['zoom'],
        3,
        ['interpolate', ['linear'], ['get', 'severityWeight'], 1, 3.5, 2, 4.5, 3, 6, 4, 8],
        8,
        ['interpolate', ['linear'], ['get', 'severityWeight'], 1, 6, 2, 8, 3, 10, 4, 13],
      ],
      'circle-color': ['get', 'markerColor'],
      'circle-stroke-color': colors.surface,
      'circle-stroke-width': 1.4,
      'circle-opacity': 0.95,
    },
  });

  ensureLayer(map, {
    id: 'event-selected-halo',
    type: 'circle',
    source: 'events',
    filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], selectedId]],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 10, 8, 18],
      'circle-color': 'rgba(0, 0, 0, 0)',
      'circle-stroke-color': colors.accent,
      'circle-stroke-width': 2,
      'circle-opacity': 1,
    },
  });

  ensureLayer(map, {
    id: 'event-selected-core',
    type: 'circle',
    source: 'events',
    filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], selectedId]],
    paint: {
      'circle-radius': 3,
      'circle-color': colors.ink,
      'circle-stroke-width': 0,
    },
  });

  ensureLayer(map, {
    id: 'analysis-fill',
    type: 'fill',
    source: 'analysis-area',
    paint: {
      'fill-color': colors.accent,
      'fill-opacity': 0.09,
    },
  });

  ensureLayer(map, {
    id: 'analysis-line',
    type: 'line',
    source: 'analysis-area',
    paint: {
      'line-color': colors.accent,
      'line-width': 1.4,
      'line-dasharray': [4, 3],
    },
  });

  ensureLayer(map, {
    id: 'analysis-center',
    type: 'circle',
    source: 'analysis-center',
    paint: {
      'circle-radius': 4,
      'circle-color': colors.accent,
      'circle-stroke-color': colors.surface,
      'circle-stroke-width': 2,
    },
  });
}

export default function MapCanvas({
  events,
  facilities,
  riskZones,
  administrativeAreas,
  layers,
  theme,
  selectedId,
  analysisPoint,
  analysisRadiusKm,
  analysisPicking,
  onSelectEvent,
  onPickPoint,
  onClearSelection,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const appliedThemeRef = useRef(theme);
  const flownRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onSelectEvent, onPickPoint, onClearSelection });
  const propsRef = useRef<InstallState & { analysisPicking: boolean }>({
    events: EMPTY_EVENTS,
    layers,
    theme,
    selectedId,
    analysisPoint,
    analysisRadiusKm,
    analysisPicking,
  });
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hover, setHover] = useState<HoverState | null>(null);

  callbacksRef.current = { onSelectEvent, onPickPoint, onClearSelection };
  propsRef.current = {
    events,
    ...(facilities ? { facilities } : {}),
    ...(riskZones ? { riskZones } : {}),
    ...(administrativeAreas ? { administrativeAreas } : {}),
    layers,
    theme,
    selectedId,
    analysisPoint,
    analysisRadiusKm,
    analysisPicking,
  };

  useEffect(() => {
    const container = containerRef.current;

    if (!container) {
      return;
    }

    const initial = propsRef.current;
    maplibregl.setWorkerUrl('/maplibre/maplibre-gl-worker.mjs');
    const map = new maplibregl.Map({
      container,
      style: MAP_COLORS[initial.theme].styleUrl,
      center: [118, -2.4],
      zoom: 3.8,
      minZoom: 2.6,
      maxZoom: 12,
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
      renderWorldCopies: false,
    });

    mapRef.current = map;

    const fallback = document.createElement('canvas');
    fallback.width = 8;
    fallback.height = 8;
    const fallbackContext = fallback.getContext('2d');

    if (fallbackContext) {
      fallbackContext.fillStyle = 'rgba(140, 150, 145, 0.32)';
      fallbackContext.beginPath();
      fallbackContext.arc(4, 4, 2.4, 0, Math.PI * 2);
      fallbackContext.fill();
      const fallbackImage = fallbackContext.getImageData(0, 0, 8, 8);
      map.setMissingStyleImageResolver((id) => {
        if (!map.hasImage(id)) {
          map.addImage(id, fallbackImage, { pixelRatio: 1 });
        }
      });
    }

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: 'DisasterMap Indonesia',
      }),
      'bottom-right',
    );
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 110 }), 'bottom-left');

    const collapseAttribution = () => {
      container.querySelector('details.maplibregl-ctrl-attrib')?.removeAttribute('open');
    };
    window.requestAnimationFrame(collapseAttribution);

    let fitted = false;

    map.on('style.load', () => {
      installLayers(map, propsRef.current);
      setReady(true);
      setLoadError(null);
      collapseAttribution();

      if (!fitted) {
        fitted = true;
        map.fitBounds(
          [
            [94.5, -11.4],
            [141.6, 6.6],
          ],
          { padding: { top: 36, bottom: 56, left: 36, right: 36 }, duration: 0 },
        );
      }
    });

    map.on('error', (event) => {
      const message = event.error?.message ?? '';
      if (/style|sprite|glyphs/i.test(message) && !map.isStyleLoaded()) {
        setLoadError('The basemap style did not load. Event records remain available in the list.');
      }
    });

    map.on('click', 'events-points', (event) => {
      if (propsRef.current.analysisPicking) {
        return;
      }

      const feature = event.features?.[0];
      const properties = feature?.properties as MapEventProperties | undefined;

      if (properties?.id) {
        callbacksRef.current.onSelectEvent(properties.id);
      }
    });

    map.on('click', 'event-clusters', (event) => {
      if (propsRef.current.analysisPicking) {
        return;
      }

      const feature = event.features?.[0];
      const clusterId = feature?.properties?.cluster_id as number | undefined;
      const geometry = feature?.geometry;

      if (clusterId === undefined || !geometry || geometry.type !== 'Point') {
        return;
      }

      const source = map.getSource('events') as GeoJSONSource;
      const coordinates = geometry.coordinates as [number, number];

      source.getClusterExpansionZoom(clusterId).then((zoom) => {
        map.easeTo({
          center: coordinates,
          zoom: Math.min(zoom + 0.3, 12),
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 650,
        });
      });
    });

    map.on('click', (event) => {
      if (propsRef.current.analysisPicking) {
        callbacksRef.current.onPickPoint([event.lngLat.lng, event.lngLat.lat]);
        return;
      }

      const features = map.queryRenderedFeatures(event.point, {
        layers: ['events-points'],
      });

      if (features.length === 0) {
        callbacksRef.current.onClearSelection();
      }
    });

    map.on('mousemove', (event) => {
      if (propsRef.current.analysisPicking) {
        map.getCanvas().style.cursor = 'crosshair';
        setHover(null);
        return;
      }

      const features = map.queryRenderedFeatures(event.point, {
        layers: ['events-points'],
      });
      const feature = features[0];
      const properties = feature?.properties as MapEventProperties | undefined;

      if (feature && properties) {
        const geometry = feature.geometry;
        const coordinates =
          geometry.type === 'Point' ? (geometry.coordinates as [number, number]) : undefined;

        map.getCanvas().style.cursor = 'pointer';
        setHover({
          x: Math.min(event.point.x + 16, container.clientWidth - 250),
          y: Math.min(event.point.y + 16, container.clientHeight - 96),
          title: properties.title,
          hazard: properties.hazard,
          severity: properties.severity,
          occurredAt: properties.occurredAt,
          coordinates: coordinates ?? [0, 0],
        });
      } else {
        map.getCanvas().style.cursor = '';
        setHover(null);
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(container);

    const timer = window.setTimeout(() => {
      if (!map.isStyleLoaded()) {
        setLoadError(
          'The basemap style is taking longer than expected. Event records remain available in the list.',
        );
      }
    }, 12_000);

    return () => {
      window.clearTimeout(timer);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;

    if (!map || appliedThemeRef.current === theme) {
      return;
    }

    appliedThemeRef.current = theme;
    map.setStyle(MAP_COLORS[theme].styleUrl);
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !ready) {
      return;
    }

    installLayers(map, {
      events,
      ...(facilities ? { facilities } : {}),
      ...(riskZones ? { riskZones } : {}),
      ...(administrativeAreas ? { administrativeAreas } : {}),
      layers,
      theme,
      selectedId,
      analysisPoint,
      analysisRadiusKm,
    });

    const layerVisibility: Record<string, boolean> = {
      'administrative-line': layers.administrativeAreas,
      'risk-zone-fill': layers.riskZones,
      'risk-zone-line': layers.riskZones,
      'event-heat': layers.heatmap,
      'facility-points': layers.facilities,
      'event-clusters': layers.events,
      'event-cluster-count': layers.events,
      'events-points': layers.events,
      'event-selected-halo': layers.events,
      'event-selected-core': layers.events,
    };

    for (const [layerId, visible] of Object.entries(layerVisibility)) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, 'visibility', visibility(visible));
      }
    }
  }, [
    events,
    facilities,
    riskZones,
    administrativeAreas,
    layers,
    theme,
    selectedId,
    analysisPoint,
    analysisRadiusKm,
    ready,
  ]);

  useEffect(() => {
    const map = mapRef.current;

    if (!map || !ready) {
      return;
    }

    const selected = selectedId ?? '';
    for (const layerId of ['event-selected-halo', 'event-selected-core']) {
      if (map.getLayer(layerId)) {
        map.setFilter(layerId, [
          'all',
          ['!', ['has', 'point_count']],
          ['==', ['get', 'id'], selected],
        ]);
      }
    }

    const feature = events.features.find((item) => item.id === selectedId);

    if (feature && flownRef.current !== selectedId) {
      flownRef.current = selectedId;
      const [lng, lat] = feature.geometry.coordinates;

      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        map.jumpTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 8.4) });
      } else {
        map.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 8.4), duration: 900 });
      }
    }

    if (!selectedId) {
      flownRef.current = null;
    }
  }, [selectedId, events, ready]);

  useEffect(() => {
    const map = mapRef.current;

    if (!map) {
      return;
    }

    if (analysisPicking) {
      map.getCanvas().style.cursor = 'crosshair';
      map.getCanvas().focus();
    } else {
      map.getCanvas().style.cursor = '';
    }
  }, [analysisPicking]);

  function resetView() {
    mapRef.current?.fitBounds(
      [
        [94.5, -11.4],
        [141.6, 6.6],
      ],
      { padding: { top: 36, bottom: 56, left: 36, right: 36 }, duration: 500 },
    );
  }

  return (
    <div className="map-canvas-wrap">
      <section
        aria-describedby="map-access-note"
        aria-label="National disaster map"
        className="map-canvas"
        ref={containerRef}
      />
      <p className="sr-only" id="map-access-note">
        Map markers are also available as a keyboard-accessible list in the Events tab of Map
        controls. Use the spatial analysis coordinate form if you cannot place a point with the
        pointer.
      </p>

      <div className="map-zoom">
        <button
          aria-label="Zoom in"
          className="map-control-button"
          onClick={() => mapRef.current?.zoomIn()}
          type="button"
        >
          <Icon name="plus" size={18} />
        </button>
        <button
          aria-label="Zoom out"
          className="map-control-button"
          onClick={() => mapRef.current?.zoomOut()}
          type="button"
        >
          <Icon name="minus" size={18} />
        </button>
        <button
          aria-label="Fit Indonesia in view"
          className="map-control-button"
          onClick={resetView}
          title="Fit Indonesia"
          type="button"
        >
          <Icon name="reset" size={17} />
        </button>
      </div>

      {!ready && !loadError ? (
        <div className="map-loading" role="status">
          <span className="map-loading__pulse" aria-hidden="true" />
          Loading basemap and event layers
        </div>
      ) : null}

      {loadError ? (
        <div className="map-load-error" role="status">
          <Icon name="alert" size={15} />
          {loadError}
        </div>
      ) : null}

      {hover ? (
        <div className="map-tooltip" style={{ left: hover.x, top: hover.y }}>
          <span className="map-tooltip__hazard">{hover.hazard.replaceAll('_', ' ')}</span>
          <strong>{hover.title}</strong>
          <span className="map-tooltip__meta">
            {hover.severity} · {formatDateTime(hover.occurredAt)}
          </span>
          <span className="map-tooltip__meta">
            {formatCoordinate(hover.coordinates[0], hover.coordinates[1])}
          </span>
        </div>
      ) : null}
    </div>
  );
}

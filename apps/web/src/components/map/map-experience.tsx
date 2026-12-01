'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useEffect, useMemo } from 'react';
import { Inspector } from '@/components/map/inspector';
import { MapSidebar } from '@/components/map/map-sidebar';
import { Icon } from '@/components/ui/icons';
import { ErrorState } from '@/components/ui/primitives';
import {
  getAdministrativeAreas,
  getEventFilters,
  getEvents,
  getFacilities,
  getRiskZones,
} from '@/lib/disaster-api';
import { formatNumber, formatTime } from '@/lib/format';
import { eventPropertiesById, toMapEvents } from '@/lib/map-data';
import { FAMILY_META } from '@/lib/meta';
import { useUIStore } from '@/stores/ui-store';

const MapCanvas = dynamic(() => import('./map-canvas'), {
  ssr: false,
  loading: () => (
    <div className="map-canvas-loading" role="status">
      Preparing map renderer
    </div>
  ),
});

const PRESET_LABELS: Record<string, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  all: 'All stored records',
  custom: 'Custom window',
};

export function MapExperience() {
  const theme = useUIStore((state) => state.theme);
  const filters = useUIStore((state) => state.filters);
  const layers = useUIStore((state) => state.layers);
  const selectedEvent = useUIStore((state) => state.selectedEvent);
  const leftOpen = useUIStore((state) => state.leftOpen);
  const inspectorOpen = useUIStore((state) => state.inspectorOpen);
  const analysisPicking = useUIStore((state) => state.analysisPicking);
  const analysisPoint = useUIStore((state) => state.analysisPoint);
  const analysisRadiusKm = useUIStore((state) => state.analysisRadiusKm);
  const setLeftOpen = useUIStore((state) => state.setLeftOpen);
  const setLeftPanel = useUIStore((state) => state.setLeftPanel);
  const setInspectorOpen = useUIStore((state) => state.setInspectorOpen);
  const openEvent = useUIStore((state) => state.openEvent);
  const closeEvent = useUIStore((state) => state.closeEvent);
  const setAnalysisPoint = useUIStore((state) => state.setAnalysisPoint);
  const startAnalysisPicking = useUIStore((state) => state.startAnalysisPicking);
  const cancelAnalysisPicking = useUIStore((state) => state.cancelAnalysisPicking);
  const setTimePreset = useUIStore((state) => state.setTimePreset);
  const clearFilters = useUIStore((state) => state.clearFilters);

  const eventsQuery = useQuery({
    queryKey: ['events', filters],
    queryFn: ({ signal }) => getEvents(filters, signal),
    placeholderData: keepPreviousData,
  });

  const filtersQuery = useQuery({
    queryKey: ['event-filters', filters.from, filters.to],
    queryFn: ({ signal }) =>
      getEventFilters({ from: filters.from ?? undefined, to: filters.to ?? undefined }, signal),
    staleTime: 300_000,
  });

  const facilitiesQuery = useQuery({
    queryKey: ['layer-facilities'],
    queryFn: ({ signal }) => getFacilities(signal),
    enabled: layers.facilities,
    staleTime: 300_000,
  });

  const riskZonesQuery = useQuery({
    queryKey: ['layer-risk-zones'],
    queryFn: ({ signal }) => getRiskZones(signal),
    enabled: layers.riskZones,
    staleTime: 300_000,
  });

  const administrativeQuery = useQuery({
    queryKey: ['layer-administrative-areas'],
    queryFn: ({ signal }) => getAdministrativeAreas(signal),
    enabled: layers.administrativeAreas,
    staleTime: 300_000,
  });

  const mapEvents = useMemo(
    () => toMapEvents(eventsQuery.data?.data, theme),
    [eventsQuery.data, theme],
  );
  const eventLookup = useMemo(
    () => eventPropertiesById(eventsQuery.data?.data),
    [eventsQuery.data],
  );
  const activeSourceCount = useMemo(() => {
    const providers = new Set<string>();

    for (const feature of eventsQuery.data?.data.features ?? []) {
      for (const source of feature.properties.sources) {
        providers.add(source.provider);
      }
    }

    return providers.size;
  }, [eventsQuery.data]);

  const layerLoading =
    facilitiesQuery.isFetching || riskZonesQuery.isFetching || administrativeQuery.isFetching;

  const errorMessage = eventsQuery.isError
    ? eventsQuery.error instanceof Error
      ? eventsQuery.error.message
      : 'The event request failed.'
    : null;

  const totalEvents = eventsQuery.data?.meta.total ?? 0;
  const returnedEvents = eventsQuery.data?.meta.returned ?? 0;
  const hasNoStoredEvents = filtersQuery.data?.range.total === 0;
  const noMatches =
    !eventsQuery.isPending && !errorMessage && totalEvents === 0 && !hasNoStoredEvents;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') {
        return;
      }

      const state = useUIStore.getState();

      if (state.analysisPicking) {
        state.cancelAnalysisPicking();
      } else if (state.leftOpen) {
        state.setLeftOpen(false);
      } else if (state.inspectorOpen) {
        state.setInspectorOpen(false);
      } else if (state.selectedEvent) {
        state.closeEvent();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function selectEventById(id: string) {
    const event = eventLookup.get(id);

    if (event) {
      openEvent(event);
    }
  }

  return (
    <main className="map-page" id="main-content">
      <div className="map-layout">
        <MapSidebar
          administrativeCount={administrativeQuery.data?.meta.total}
          administrativeError={administrativeQuery.isError}
          events={eventsQuery.data}
          eventsError={errorMessage}
          eventsPending={eventsQuery.isPending}
          facilityCount={facilitiesQuery.data?.meta.total}
          facilityError={facilitiesQuery.isError}
          filters={filtersQuery.data}
          filtersError={filtersQuery.isError}
          filtersPending={filtersQuery.isPending}
          layerLoading={layerLoading}
          onRetryEvents={() => void eventsQuery.refetch()}
          onRetryFilters={() => void filtersQuery.refetch()}
          riskZoneCount={riskZonesQuery.data?.meta.total}
          riskZoneError={riskZonesQuery.isError}
        />

        <section aria-label="National disaster map workspace" className="map-stage">
          <div className="map-view">
            <MapCanvas
              administrativeAreas={administrativeQuery.data?.data}
              analysisPicking={analysisPicking}
              analysisPoint={analysisPoint}
              analysisRadiusKm={analysisRadiusKm}
              events={mapEvents}
              facilities={facilitiesQuery.data?.data}
              layers={layers}
              onClearSelection={closeEvent}
              onPickPoint={setAnalysisPoint}
              onSelectEvent={selectEventById}
              riskZones={riskZonesQuery.data?.data}
              selectedId={selectedEvent?.id ?? null}
              theme={theme}
            />

            <div className="map-topbar">
              <div className="map-index">
                <span className="map-index__kicker">National dataset</span>
                <span className="map-index__value">
                  {eventsQuery.isPending
                    ? 'Loading records'
                    : `${formatNumber(totalEvents)} events`}
                </span>
                <span className="map-index__meta">{PRESET_LABELS[filters.timePreset]}</span>
              </div>

              <div className="map-topbar__actions">
                <button
                  className="map-action map-action--mobile"
                  onClick={() => {
                    setLeftPanel('filters');
                    setLeftOpen(true);
                  }}
                  type="button"
                >
                  <Icon name="filter" size={15} /> Filters
                </button>
                <button
                  className="map-action map-action--mobile"
                  onClick={() => {
                    setLeftPanel('layers');
                    setLeftOpen(true);
                  }}
                  type="button"
                >
                  <Icon name="layers" size={15} /> Layers
                </button>
                <button className="map-action" onClick={startAnalysisPicking} type="button">
                  <Icon name="target" size={15} /> Inspect radius
                </button>
              </div>
            </div>

            {analysisPicking ? (
              <div className="picking-banner" role="status">
                <Icon name="target" size={16} />
                <span>Click the map to place the analysis point.</span>
                <button className="text-button" onClick={cancelAnalysisPicking} type="button">
                  Cancel
                </button>
              </div>
            ) : null}

            {errorMessage ? (
              <div className="map-state map-state--error">
                <ErrorState
                  message={errorMessage}
                  onRetry={() => void eventsQuery.refetch()}
                  title="Event API unavailable"
                />
              </div>
            ) : null}

            {hasNoStoredEvents ? (
              <div className="map-state">
                <div className="map-state__panel">
                  <span className="map-state__kicker">Empty database</span>
                  <h2>No event records are stored yet</h2>
                  <p>
                    The API responded, but the ingestion tables are empty. Run the provider
                    ingestion pipeline to load BMKG, USGS, GDACS, and BNPB records.
                  </p>
                </div>
              </div>
            ) : null}

            {noMatches ? (
              <div className="map-state">
                <div className="map-state__panel">
                  <span className="map-state__kicker">No matching records</span>
                  <h2>No events in this window</h2>
                  <p>
                    Widen the date range or clear hazard, severity, and source filters. The map is
                    still showing the basemap.
                  </p>
                  <div className="map-state__actions">
                    <button
                      className="solid-button"
                      onClick={() => setTimePreset('90d')}
                      type="button"
                    >
                      <Icon name="calendar" size={15} /> Widen to 90 days
                    </button>
                    <button className="outline-button" onClick={clearFilters} type="button">
                      Clear filters
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            <MapLegend layers={layers} />

            <div className="map-legend-mobile">
              <details>
                <summary>
                  <Icon name="layers" size={14} /> Legend
                </summary>
                <LegendBody layers={layers} />
              </details>
            </div>
          </div>

          <div className="map-statusbar">
            <div className="map-statusbar__left">
              <span>
                <strong>{formatNumber(returnedEvents)}</strong> of {formatNumber(totalEvents)}{' '}
                records
              </span>
              <span>{activeSourceCount} active sources</span>
              <span>
                {layers.facilities
                  ? facilitiesQuery.data
                    ? `${formatNumber(facilitiesQuery.data.meta.total)} facilities`
                    : 'Facilities loading'
                  : 'Facilities off'}
              </span>
              {totalEvents > returnedEvents ? (
                <span className="map-statusbar__warn">
                  Return limit reached. Narrow the window.
                </span>
              ) : null}
            </div>
            <div className="map-statusbar__right">
              {eventsQuery.isFetching ? (
                <span className="map-statusbar__fetching">
                  <span aria-hidden="true" className="mini-spinner" /> Updating
                </span>
              ) : null}
              <span>
                {eventsQuery.data
                  ? `Updated ${formatTime(eventsQuery.data.meta.generatedAt)}`
                  : 'No response yet'}
              </span>
              <button
                aria-label="Refresh event records"
                className="icon-button icon-button--small"
                onClick={() => void eventsQuery.refetch()}
                title="Refresh event records"
                type="button"
              >
                <Icon name="refresh" size={14} />
              </button>
            </div>
          </div>
        </section>

        <Inspector eventLookup={eventLookup} />
      </div>

      <div
        aria-hidden="true"
        className="panel-backdrop"
        data-open={leftOpen || inspectorOpen || undefined}
        onClick={() => {
          setLeftOpen(false);
          setInspectorOpen(false);
        }}
      />
    </main>
  );
}

function MapLegend({ layers }: { layers: ReturnType<typeof useUIStore.getState>['layers'] }) {
  return (
    <section aria-label="Map legend" className="map-legend">
      <LegendBody layers={layers} />
    </section>
  );
}

function LegendBody({ layers }: { layers: ReturnType<typeof useUIStore.getState>['layers'] }) {
  return (
    <div className="legend-body">
      <div className="legend-body__title">Hazard families</div>
      <ul className="legend-list">
        {Object.entries(FAMILY_META).map(([family, meta]) => (
          <li key={family}>
            <span className="legend-swatch" data-family={family} />
            {meta.label}
          </li>
        ))}
      </ul>
      <div className="legend-body__title">Layers</div>
      <ul className="legend-list">
        <li>
          <span className="legend-cluster" /> Cluster count
        </li>
        {layers.heatmap ? (
          <li>
            <span className="legend-heat" /> Density, not count
          </li>
        ) : null}
        {layers.facilities ? (
          <li>
            <span className="legend-facility" /> Facility
          </li>
        ) : null}
        {layers.riskZones ? (
          <li>
            <span className="legend-risk" /> Risk zone
          </li>
        ) : null}
        {layers.administrativeAreas ? (
          <li>
            <span className="legend-boundary" /> Administrative line
          </li>
        ) : null}
      </ul>
    </div>
  );
}

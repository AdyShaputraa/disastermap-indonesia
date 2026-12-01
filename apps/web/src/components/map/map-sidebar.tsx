'use client';

import type {
  EventCollectionResponse,
  EventFeature,
  EventFiltersResponse,
} from '@disastermap/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import {
  EmptyState,
  ErrorState,
  HazardGlyph,
  SectionLabel,
  SeverityMeter,
  Skeleton,
} from '@/components/ui/primitives';
import { formatNumber, formatRelative, formatTime, toDateInputValue } from '@/lib/format';
import {
  HAZARD_META,
  HAZARD_ORDER,
  PROVIDER_META,
  SEVERITY_META,
  SEVERITY_ORDER,
} from '@/lib/meta';
import { type TimePreset, useUIStore } from '@/stores/ui-store';

const PRESETS: Array<{ value: TimePreset; label: string }> = [
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
  { value: 'all', label: 'All stored' },
];

export interface MapSidebarProps {
  events?: EventCollectionResponse;
  eventsPending: boolean;
  eventsError: string | null;
  onRetryEvents: () => void;
  filters?: EventFiltersResponse;
  filtersPending: boolean;
  filtersError: boolean;
  facilityCount: number | undefined;
  riskZoneCount: number | undefined;
  administrativeCount: number | undefined;
  facilityError: boolean;
  riskZoneError: boolean;
  administrativeError: boolean;
  onRetryFilters: () => void;
  layerLoading: boolean;
}

function useDebouncedSearch(value: string): string {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), 350);
    return () => window.clearTimeout(timer);
  }, [value]);

  return debounced;
}

export function MapSidebar({
  events,
  eventsPending,
  eventsError,
  onRetryEvents,
  filters,
  filtersPending,
  filtersError,
  facilityCount,
  riskZoneCount,
  administrativeCount,
  facilityError,
  riskZoneError,
  administrativeError,
  onRetryFilters,
  layerLoading,
}: MapSidebarProps) {
  const filtersState = useUIStore((state) => state.filters);
  const leftPanel = useUIStore((state) => state.leftPanel);
  const leftOpen = useUIStore((state) => state.leftOpen);
  const setLeftPanel = useUIStore((state) => state.setLeftPanel);
  const setLeftOpen = useUIStore((state) => state.setLeftOpen);
  const setSearch = useUIStore((state) => state.setSearch);
  const toggleHazard = useUIStore((state) => state.toggleHazard);
  const toggleSeverity = useUIStore((state) => state.toggleSeverity);
  const toggleProvider = useUIStore((state) => state.toggleProvider);
  const clearHazards = useUIStore((state) => state.clearHazards);
  const setTimePreset = useUIStore((state) => state.setTimePreset);
  const setCustomRange = useUIStore((state) => state.setCustomRange);
  const clearFilters = useUIStore((state) => state.clearFilters);
  const openEvent = useUIStore((state) => state.openEvent);
  const selectedEvent = useUIStore((state) => state.selectedEvent);
  const layers = useUIStore((state) => state.layers);
  const toggleLayer = useUIStore((state) => state.toggleLayer);

  const [searchValue, setSearchValue] = useState(filtersState.q);
  const previousQuery = useRef(filtersState.q);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const debouncedSearch = useDebouncedSearch(searchValue);
  const [customFrom, setCustomFrom] = useState(toDateInputValue(filtersState.from));
  const [customTo, setCustomTo] = useState(toDateInputValue(filtersState.to));

  useEffect(() => {
    const isDrawer = window.matchMedia('(max-width: 1023px)').matches;

    if (leftOpen && !wasOpen.current && isDrawer) {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    } else if (!leftOpen && wasOpen.current && isDrawer) {
      openerRef.current?.focus();
    }

    wasOpen.current = leftOpen;
  }, [leftOpen]);

  useEffect(() => {
    if (filtersState.q !== previousQuery.current) {
      previousQuery.current = filtersState.q;
      setSearchValue(filtersState.q);
    }
  }, [filtersState.q]);

  useEffect(() => {
    if (debouncedSearch !== filtersState.q) {
      setSearch(debouncedSearch);
    }
  }, [debouncedSearch, filtersState.q, setSearch]);

  useEffect(() => {
    if (filtersState.timePreset === 'custom') {
      setCustomFrom(toDateInputValue(filtersState.from));
      setCustomTo(toDateInputValue(filtersState.to));
    }
  }, [filtersState.timePreset, filtersState.from, filtersState.to]);

  const hazardCounts = useMemo(
    () => new Map((filters?.hazards ?? []).map((item) => [item.value, item.count])),
    [filters],
  );
  const severityCounts = useMemo(
    () => new Map((filters?.severities ?? []).map((item) => [item.value, item.count])),
    [filters],
  );
  const providerCounts = useMemo(
    () => new Map((filters?.providers ?? []).map((item) => [item.value, item])),
    [filters],
  );

  const eventCount = events?.meta.total ?? filters?.range.total ?? 0;
  const customInvalid = Boolean(customFrom && customTo && customFrom > customTo);
  const visibleEvents = useMemo(() => (events?.data.features ?? []).slice(0, 300), [events]);

  function applyCustomRange() {
    if (!customFrom || !customTo) {
      return;
    }

    const from = new Date(`${customFrom}T00:00:00+07:00`);
    const to = new Date(`${customTo}T23:59:59.999+07:00`);

    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      return;
    }

    setCustomRange(from.toISOString(), to.toISOString());
  }

  function selectEvent(event: EventFeature) {
    openEvent(event);
  }

  return (
    <aside
      className="filter-rail"
      data-open={leftOpen || undefined}
      id="map-controls"
      aria-label="Map filters and layers"
    >
      <div className="filter-rail__head">
        <div>
          <p className="rail-kicker">Instrument</p>
          <h2>Map controls</h2>
        </div>
        <button
          aria-label="Close map controls"
          className="icon-button rail-close"
          onClick={() => setLeftOpen(false)}
          ref={closeButtonRef}
          type="button"
        >
          <Icon name="close" />
        </button>
      </div>

      <fieldset className="rail-tabs">
        <legend className="sr-only">Control sections</legend>
        <button
          aria-pressed={leftPanel === 'filters'}
          className="rail-tab"
          onClick={() => setLeftPanel('filters')}
          type="button"
        >
          <Icon name="filter" size={15} /> Filters
        </button>
        <button
          aria-pressed={leftPanel === 'layers'}
          className="rail-tab"
          onClick={() => setLeftPanel('layers')}
          type="button"
        >
          <Icon name="layers" size={15} /> Layers
        </button>
        <button
          aria-pressed={leftPanel === 'events'}
          className="rail-tab"
          onClick={() => setLeftPanel('events')}
          type="button"
        >
          <Icon name="list" size={15} /> Events
        </button>
      </fieldset>

      <div className="rail-body">
        {leftPanel === 'filters' ? (
          <div className="rail-section">
            <SectionLabel index="01" title="Search" />
            <label className="search-field">
              <Icon name="search" size={16} />
              <span className="sr-only">Search event titles and descriptions</span>
              <input
                onChange={(event) => setSearchValue(event.target.value)}
                placeholder="Search event text"
                type="search"
                value={searchValue}
              />
              {searchValue ? (
                <button
                  aria-label="Clear search"
                  className="search-field__clear"
                  onClick={() => setSearchValue('')}
                  type="button"
                >
                  <Icon name="close" size={14} />
                </button>
              ) : null}
            </label>

            <SectionLabel
              index="02"
              title="Window"
              trailing={<span className="label-note">WIB</span>}
            />
            <div className="preset-grid">
              {PRESETS.map((preset) => (
                <button
                  aria-pressed={filtersState.timePreset === preset.value}
                  className="preset-button"
                  key={preset.value}
                  onClick={() => setTimePreset(preset.value)}
                  type="button"
                >
                  {preset.label}
                </button>
              ))}
              <button
                aria-pressed={filtersState.timePreset === 'custom'}
                className="preset-button"
                onClick={() => setTimePreset('custom')}
                type="button"
              >
                Custom
              </button>
            </div>

            {filtersState.timePreset === 'custom' ? (
              <div className="custom-range">
                <label>
                  <span>From</span>
                  <input
                    max={customTo || undefined}
                    onChange={(event) => setCustomFrom(event.target.value)}
                    type="date"
                    value={customFrom}
                  />
                </label>
                <label>
                  <span>To</span>
                  <input
                    min={customFrom || undefined}
                    onChange={(event) => setCustomTo(event.target.value)}
                    type="date"
                    value={customTo}
                  />
                </label>
                <button
                  className="solid-button"
                  disabled={!customFrom || !customTo || customInvalid}
                  onClick={applyCustomRange}
                  type="button"
                >
                  <Icon name="check" size={15} /> Apply dates
                </button>
                {customInvalid ? (
                  <p className="field-error" role="alert">
                    The start date must be before the end date.
                  </p>
                ) : null}
              </div>
            ) : null}

            <SectionLabel
              index="03"
              title="Hazard"
              trailing={
                filtersState.hazards.length > 0 ? (
                  <span className="label-note">{filtersState.hazards.length} selected</span>
                ) : (
                  <span className="label-note">All</span>
                )
              }
            />
            <fieldset className="hazard-filter">
              <legend className="sr-only">Hazard filter</legend>
              {HAZARD_ORDER.map((hazard) => {
                const count = hazardCounts.get(hazard) ?? 0;
                const active = filtersState.hazards.includes(hazard);
                const disabled = !filtersPending && !filtersError && count === 0;

                return (
                  <button
                    aria-pressed={active}
                    className="hazard-chip"
                    disabled={disabled}
                    key={hazard}
                    onClick={() => toggleHazard(hazard)}
                    title={
                      disabled
                        ? 'No stored records for this hazard in the selected window'
                        : HAZARD_META[hazard].description
                    }
                    type="button"
                  >
                    <HazardGlyph hazard={hazard} size={15} />
                    <span>{HAZARD_META[hazard].label}</span>
                    <span className="hazard-chip__count">
                      {filtersPending ? '...' : filtersError ? '?' : count}
                    </span>
                  </button>
                );
              })}
            </fieldset>
            {filtersState.hazards.length > 0 ? (
              <button
                className="text-button text-button--quiet"
                onClick={clearHazards}
                type="button"
              >
                <Icon name="reset" size={13} /> Show all hazards
              </button>
            ) : null}

            <SectionLabel
              index="04"
              title="Severity"
              trailing={<span className="label-note">Provider scale</span>}
            />
            <fieldset className="severity-filter">
              <legend className="sr-only">Severity filter</legend>
              {SEVERITY_ORDER.map((severity) => {
                const count = severityCounts.get(severity) ?? 0;
                const disabled = !filtersPending && !filtersError && count === 0;

                return (
                  <button
                    aria-pressed={filtersState.severities.includes(severity)}
                    className="severity-row"
                    disabled={disabled}
                    key={severity}
                    onClick={() => toggleSeverity(severity)}
                    title={SEVERITY_META[severity].description}
                    type="button"
                  >
                    <SeverityMeter severity={severity} />
                    <span className="severity-row__count">
                      {filtersPending ? '...' : filtersError ? '?' : count}
                    </span>
                  </button>
                );
              })}
            </fieldset>

            <details className="source-filter">
              <summary>
                <span>
                  <Icon name="database" size={14} /> Source filter
                </span>
                <span className="label-note">
                  {filtersState.providers.length > 0
                    ? `${filtersState.providers.length} selected`
                    : 'All sources'}
                </span>
              </summary>
              <div className="source-filter__body">
                {Object.entries(PROVIDER_META).map(([provider, meta]) => {
                  const value = provider as keyof typeof PROVIDER_META;
                  const count = providerCounts.get(value)?.count ?? 0;
                  const disabled = !filtersPending && !filtersError && count === 0;

                  return (
                    <label className="check-row" key={provider}>
                      <input
                        checked={filtersState.providers.includes(value)}
                        disabled={disabled}
                        onChange={() => toggleProvider(value)}
                        type="checkbox"
                      />
                      <span>{meta.label}</span>
                      <span className="check-row__count">
                        {filtersPending ? '...' : filtersError ? '?' : count}
                      </span>
                    </label>
                  );
                })}
              </div>
            </details>

            <button className="text-button reset-filter" onClick={clearFilters} type="button">
              <Icon name="reset" size={14} /> Reset all filters
            </button>

            <p className="rail-footnote">
              Hazard, severity, and source counts cover the selected date window. Search text and
              source selection do not change these facet counts. Some providers publish current
              bulletins only.
            </p>

            {filtersError ? (
              <div className="rail-warning" role="status">
                <span>
                  Filter counts are unavailable. The map still uses the current selections.
                </span>
                <button className="text-button" onClick={onRetryFilters} type="button">
                  <Icon name="refresh" size={13} /> Retry counts
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {leftPanel === 'layers' ? (
          <div className="rail-section">
            <SectionLabel index="01" title="Map layers" />
            <p className="rail-intro">
              Layers come from the API and PostGIS. Toggle a layer to see its record count.
            </p>

            <div className="layer-list">
              <LayerToggle
                description="Unclustered markers and cluster counts for filtered events."
                label="Event markers"
                on={layers.events}
                onToggle={() => toggleLayer('events')}
                value={events ? formatNumber(events.data.features.length) : '...'}
              />
              <LayerToggle
                description="Density surface derived from event severity. Heat is not a count."
                label="Density heatmap"
                on={layers.heatmap}
                onToggle={() => toggleLayer('heatmap')}
                value={layers.heatmap ? 'On' : 'Off'}
              />
              <LayerToggle
                description="OpenStreetMap hospitals, clinics, and fire stations."
                label="Emergency facilities"
                on={layers.facilities}
                onToggle={() => toggleLayer('facilities')}
                value={layerValue(layers.facilities, facilityError, layerLoading, facilityCount)}
              />
              <LayerToggle
                description="Stored risk-zone polygons with their published severity."
                label="Risk zones"
                on={layers.riskZones}
                onToggle={() => toggleLayer('riskZones')}
                value={layerValue(layers.riskZones, riskZoneError, layerLoading, riskZoneCount)}
              />
              <LayerToggle
                description="Province, regency, district, and village boundaries stored in PostGIS."
                label="Administrative boundaries"
                on={layers.administrativeAreas}
                onToggle={() => toggleLayer('administrativeAreas')}
                value={layerValue(
                  layers.administrativeAreas,
                  administrativeError,
                  layerLoading,
                  administrativeCount,
                )}
              />
            </div>

            {facilityError && layers.facilities ? (
              <p className="rail-warning" role="status">
                The facility layer request failed. Toggle it off and on to retry.
              </p>
            ) : null}
            {riskZoneError && layers.riskZones ? (
              <p className="rail-warning" role="status">
                The risk-zone layer request failed. Toggle it off and on to retry.
              </p>
            ) : null}
            {administrativeError && layers.administrativeAreas ? (
              <p className="rail-warning" role="status">
                The administrative boundary request failed. Toggle it off and on to retry.
              </p>
            ) : null}

            {facilityCount === 0 && layers.facilities ? (
              <p className="rail-footnote">
                No facility records are stored yet. Enabling the OSM ingestion adapter will fill
                this layer from OpenStreetMap.
              </p>
            ) : null}
            {riskZoneCount === 0 && layers.riskZones ? (
              <p className="rail-footnote">
                No risk-zone polygons are stored. The layer is empty rather than simulated.
              </p>
            ) : null}
            {administrativeCount === 0 && layers.administrativeAreas ? (
              <p className="rail-footnote">
                No administrative boundaries are stored yet. The event map remains usable.
              </p>
            ) : null}
          </div>
        ) : null}

        {leftPanel === 'events' ? (
          <div className="rail-section rail-section--events">
            <SectionLabel
              index="01"
              title="Event index"
              trailing={<span className="label-note">{formatNumber(eventCount)} total</span>}
            />
            <p className="rail-intro">
              A keyboard-accessible list of the same filtered records drawn on the map. Select a row
              to open its inspector.
            </p>

            {eventsError ? (
              <ErrorState
                message={eventsError}
                onRetry={onRetryEvents}
                title="Event index unavailable"
              />
            ) : eventsPending ? (
              <Skeleton lines={8} />
            ) : visibleEvents.length === 0 ? (
              <EmptyState
                description="No events match the current hazard, severity, source, or date filters."
                icon="marker"
                title="No events in this window"
              />
            ) : (
              <>
                <ol className="event-index">
                  {visibleEvents.map((event) => (
                    <li key={event.id}>
                      <button
                        aria-pressed={selectedEvent?.id === event.id}
                        className="event-row"
                        onClick={() => selectEvent(event)}
                        type="button"
                      >
                        <HazardGlyph hazard={event.properties.hazard} size={15} />
                        <span className="sr-only">
                          Hazard: {HAZARD_META[event.properties.hazard].label}.
                        </span>
                        <span className="event-row__body">
                          <span className="event-row__title">{event.properties.title}</span>
                          <span className="event-row__meta">
                            {formatTime(event.properties.occurredAt)} ·{' '}
                            {formatRelative(event.properties.occurredAt)}
                          </span>
                        </span>
                        <span className="event-row__severity">
                          <SeverityMeter severity={event.properties.severity} showLabel={false} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
                {eventCount > visibleEvents.length ? (
                  <p className="rail-footnote">
                    Showing the first {formatNumber(visibleEvents.length)} of{' '}
                    {formatNumber(eventCount)} records. Narrow the date window to bring the rest
                    into the index.
                  </p>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function layerValue(
  active: boolean,
  error: boolean,
  loading: boolean,
  count: number | undefined,
): string {
  if (!active) {
    return 'Off';
  }
  if (error) {
    return 'Unavailable';
  }
  if (loading) {
    return '...';
  }
  if (count === undefined) {
    return 'No records';
  }

  return formatNumber(count);
}

function LayerToggle({
  label,
  description,
  on,
  onToggle,
  value,
}: {
  label: string;
  description: string;
  on: boolean;
  onToggle: () => void;
  value: string;
}) {
  return (
    <button aria-checked={on} className="layer-row" onClick={onToggle} role="switch" type="button">
      <span className="layer-row__copy">
        <span className="layer-row__label">{label}</span>
        <span className="layer-row__description">{description}</span>
      </span>
      <span className="layer-row__value">{value}</span>
      <span aria-hidden="true" className="switch" data-on={on || undefined}>
        <span className="switch__thumb" />
      </span>
    </button>
  );
}

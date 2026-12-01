'use client';

import type { EventFeature } from '@disastermap/shared';
import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import {
  EmptyState,
  ErrorState,
  HazardGlyph,
  SectionLabel,
  SeverityMeter,
  Skeleton,
} from '@/components/ui/primitives';
import { getRadiusAnalysis } from '@/lib/disaster-api';
import {
  formatCoordinate,
  formatDateTime,
  formatKm,
  formatNumber,
  formatPercent,
  formatRelative,
} from '@/lib/format';
import { FACILITY_TYPE_LABELS, HAZARD_META, PROVIDER_META, SEVERITY_META } from '@/lib/meta';
import { useUIStore } from '@/stores/ui-store';

export interface InspectorProps {
  eventLookup: Map<string, EventFeature>;
}

function useDebouncedRadius(value: number): number {
  const [radius, setRadius] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setRadius(value), 250);
    return () => window.clearTimeout(timer);
  }, [value]);

  return radius;
}

function fallbackCopy(text: string): void {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();

  if (!copied) {
    throw new Error('Clipboard copy failed');
  }
}

export function Inspector({ eventLookup }: InspectorProps) {
  const selectedEvent = useUIStore((state) => state.selectedEvent);
  const inspectorPanel = useUIStore((state) => state.inspectorPanel);
  const inspectorOpen = useUIStore((state) => state.inspectorOpen);
  const setInspectorPanel = useUIStore((state) => state.setInspectorPanel);
  const setInspectorOpen = useUIStore((state) => state.setInspectorOpen);
  const closeEvent = useUIStore((state) => state.closeEvent);
  const analysisPoint = useUIStore((state) => state.analysisPoint);
  const analysisRadiusKm = useUIStore((state) => state.analysisRadiusKm);
  const setAnalysisRadius = useUIStore((state) => state.setAnalysisRadius);
  const setAnalysisPoint = useUIStore((state) => state.setAnalysisPoint);
  const clearAnalysis = useUIStore((state) => state.clearAnalysis);
  const startAnalysisPicking = useUIStore((state) => state.startAnalysisPicking);
  const openEvent = useUIStore((state) => state.openEvent);
  const filters = useUIStore((state) => state.filters);

  const debouncedRadius = useDebouncedRadius(analysisRadiusKm);
  const analysis = useQuery({
    queryKey: [
      'radius-analysis',
      analysisPoint?.[0] ?? null,
      analysisPoint?.[1] ?? null,
      debouncedRadius,
      filters.hazards,
      filters.from,
      filters.to,
    ],
    queryFn: ({ signal }) =>
      getRadiusAnalysis(
        {
          lng: analysisPoint?.[0] ?? 0,
          lat: analysisPoint?.[1] ?? 0,
          radiusKm: debouncedRadius,
          filters,
        },
        signal,
      ),
    enabled: Boolean(analysisPoint),
    staleTime: 30_000,
  });

  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle');
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    const isDrawer = window.matchMedia('(max-width: 1279px)').matches;

    if (inspectorOpen && !wasOpen.current && isDrawer) {
      openerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      window.requestAnimationFrame(() => closeButtonRef.current?.focus());
    } else if (!inspectorOpen && wasOpen.current && isDrawer) {
      openerRef.current?.focus();
    }

    wasOpen.current = inspectorOpen;
  }, [inspectorOpen]);

  useEffect(() => {
    if (selectedEvent?.id) {
      setCopied('idle');
    }
  }, [selectedEvent?.id]);

  async function copyCoordinates() {
    if (!selectedEvent) {
      return;
    }

    const [lng, lat] = selectedEvent.geometry.coordinates;
    const text = `${lng},${lat}`;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        fallbackCopy(text);
      }
      setCopied('copied');
    } catch {
      try {
        fallbackCopy(text);
        setCopied('copied');
      } catch {
        setCopied('failed');
      }
    }
  }

  function analyzeSelected() {
    if (selectedEvent) {
      setAnalysisPoint(selectedEvent.geometry.coordinates);
    }
  }

  return (
    <aside
      aria-label="Event and spatial analysis inspector"
      className="inspector"
      data-open={inspectorOpen || undefined}
      id="inspector"
    >
      <div className="inspector__head">
        <div>
          <p className="rail-kicker">Inspector</p>
          <fieldset className="inspector-tabs">
            <legend className="sr-only">Inspector sections</legend>
            <button
              aria-pressed={inspectorPanel === 'event'}
              className="inspector-tab"
              onClick={() => setInspectorPanel('event')}
              type="button"
            >
              Event
              {selectedEvent ? <span className="inspector-tab__dot" aria-hidden="true" /> : null}
            </button>
            <button
              aria-pressed={inspectorPanel === 'analysis'}
              className="inspector-tab"
              onClick={() => setInspectorPanel('analysis')}
              type="button"
            >
              Spatial analysis
              {analysisPoint ? <span className="inspector-tab__dot" aria-hidden="true" /> : null}
            </button>
          </fieldset>
        </div>
        <button
          aria-label="Close inspector"
          className="icon-button inspector-close"
          onClick={() => setInspectorOpen(false)}
          ref={closeButtonRef}
          type="button"
        >
          <Icon name="close" />
        </button>
      </div>

      <div className="inspector__body">
        {inspectorPanel === 'event' ? (
          selectedEvent ? (
            <EventDetail
              copied={copied}
              event={selectedEvent}
              onAnalyze={analyzeSelected}
              onClear={closeEvent}
              onCopy={copyCoordinates}
            />
          ) : (
            <EmptyState
              action={
                <button
                  className="solid-button"
                  onClick={() => {
                    useUIStore.getState().setLeftPanel('events');
                    useUIStore.getState().setLeftOpen(true);
                  }}
                  type="button"
                >
                  <Icon name="list" size={15} /> Open event index
                </button>
              }
              description="Choose a marker on the map or a row in the event index. The inspector reads only stored event records."
              icon="marker"
              title="No event selected"
            />
          )
        ) : analysisPoint ? (
          <div className="analysis">
            <div className="analysis-head">
              <div>
                <p className="analysis-kicker">Radius around point</p>
                <h2 className="analysis-title">{formatKm(analysisRadiusKm)}</h2>
                <p className="analysis-coordinate">
                  {formatCoordinate(analysisPoint[0], analysisPoint[1])}
                </p>
              </div>
              <button className="text-button" onClick={startAnalysisPicking} type="button">
                <Icon name="target" size={14} /> Pick another point
              </button>
            </div>

            <div className="radius-control">
              <label htmlFor="analysis-radius">
                <span>Radius</span>
                <span className="radius-control__value">{analysisRadiusKm} km</span>
              </label>
              <input
                id="analysis-radius"
                max={250}
                min={10}
                onChange={(event) => setAnalysisRadius(Number(event.target.value))}
                step={5}
                type="range"
                value={analysisRadiusKm}
              />
              <div className="radius-presets">
                {[25, 50, 100, 250].map((radius) => (
                  <button
                    aria-pressed={analysisRadiusKm === radius}
                    className="preset-button preset-button--small"
                    key={radius}
                    onClick={() => setAnalysisRadius(radius)}
                    type="button"
                  >
                    {radius} km
                  </button>
                ))}
              </div>
              <p className="analysis-note">
                The radius uses the current date window and hazard filters. Facilities and risk
                zones are not affected by hazard filters.
              </p>
            </div>

            {analysis.isPending ? (
              <Skeleton lines={8} />
            ) : analysis.isError ? (
              <ErrorState
                message={
                  analysis.error instanceof Error
                    ? analysis.error.message
                    : 'The spatial analysis request failed.'
                }
                onRetry={() => void analysis.refetch()}
                title="Spatial analysis unavailable"
              />
            ) : analysis.data ? (
              <>
                <div className="analysis-counts">
                  <div>
                    <span className="analysis-counts__value">
                      {formatNumber(analysis.data.events.total)}
                    </span>
                    <span className="analysis-counts__label">Events</span>
                  </div>
                  <div>
                    <span className="analysis-counts__value">
                      {formatNumber(analysis.data.facilities.total)}
                    </span>
                    <span className="analysis-counts__label">Facilities</span>
                  </div>
                  <div>
                    <span className="analysis-counts__value">
                      {formatNumber(analysis.data.riskZones.total)}
                    </span>
                    <span className="analysis-counts__label">Risk zones</span>
                  </div>
                </div>

                <SectionLabel index="01" title="Event mix" />
                {analysis.data.events.total === 0 ? (
                  <p className="inline-empty">
                    No stored events inside this radius for the selected window.
                  </p>
                ) : (
                  <div className="analysis-bars">
                    {analysis.data.events.hazards.map((item) => (
                      <div className="analysis-bar" key={item.value}>
                        <span className="analysis-bar__label">
                          <HazardGlyph hazard={item.value} size={14} />
                          {HAZARD_META[item.value].label}
                        </span>
                        <span
                          className="analysis-bar__track"
                          aria-hidden="true"
                          data-family={HAZARD_META[item.value].family}
                        >
                          <span
                            className="analysis-bar__fill"
                            style={{
                              width: `${Math.max(
                                4,
                                (item.count / (analysis.data?.events.total ?? 1)) * 100,
                              )}%`,
                            }}
                          />
                        </span>
                        <span className="analysis-bar__value">
                          {formatNumber(item.count)}{' '}
                          <span className="analysis-bar__percent">
                            {formatPercent(item.count, analysis.data.events.total)}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <SectionLabel index="02" title="Nearest events" />
                {analysis.data.events.nearest.length === 0 ? (
                  <p className="inline-empty">No event records to rank by distance.</p>
                ) : (
                  <ol className="nearest-list">
                    {analysis.data.events.nearest.map((event) => {
                      const fullEvent = eventLookup.get(event.id);

                      return (
                        <li key={event.id}>
                          {fullEvent ? (
                            <button
                              className="nearest-row"
                              onClick={() => openEvent(fullEvent)}
                              type="button"
                            >
                              <span className="nearest-row__body">
                                <span className="nearest-row__title">{event.title}</span>
                                <span className="nearest-row__meta">
                                  {event.hazard.replaceAll('_', ' ')} ·{' '}
                                  {formatRelative(event.occurredAt)}
                                </span>
                              </span>
                              <span className="nearest-row__distance">
                                {formatKm(event.distanceKm)}
                              </span>
                            </button>
                          ) : (
                            <div className="nearest-row nearest-row--static">
                              <span className="nearest-row__body">
                                <span className="nearest-row__title">{event.title}</span>
                                <span className="nearest-row__meta">
                                  Outside the current event index
                                </span>
                              </span>
                              <span className="nearest-row__distance">
                                {formatKm(event.distanceKm)}
                              </span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}

                <SectionLabel index="03" title="Facilities" />
                {analysis.data.facilities.total === 0 ? (
                  <p className="inline-empty">
                    No active facility records are stored inside this radius. The facility layer is
                    not simulated.
                  </p>
                ) : (
                  <ul className="facility-list">
                    {analysis.data.facilities.items.map((facility) => (
                      <li className="facility-row" key={facility.id}>
                        <span className="facility-row__name">{facility.name}</span>
                        <span className="facility-row__meta">
                          {FACILITY_TYPE_LABELS[facility.type] ?? facility.type} ·{' '}
                          {formatKm(facility.distanceKm)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                <SectionLabel index="04" title="Risk zones" />
                {analysis.data.riskZones.total === 0 ? (
                  <p className="inline-empty">
                    No stored risk-zone polygon intersects this radius.
                  </p>
                ) : (
                  <ul className="risk-list">
                    {analysis.data.riskZones.items.map((zone) => (
                      <li className="risk-row" key={zone.id}>
                        <span>{zone.name}</span>
                        <span className="risk-row__meta">
                          {zone.hazard.replaceAll('_', ' ')} · {zone.severity}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {analysis.data.administrativeAreas.length > 0 ? (
                  <>
                    <SectionLabel index="05" title="Administrative areas" />
                    <p className="area-line">
                      {analysis.data.administrativeAreas.map((area) => area.name).join(', ')}
                    </p>
                  </>
                ) : null}

                <CoordinateEntry onUse={setAnalysisPoint} />

                <div className="analysis-actions">
                  <button className="text-button" onClick={clearAnalysis} type="button">
                    <Icon name="close" size={14} /> Clear analysis
                  </button>
                  <span className="analysis-timestamp">
                    Computed {formatDateTime(analysis.data.generatedAt)}
                  </span>
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <EmptyState
            action={
              <div className="empty-actions-wrap">
                <div className="empty-actions">
                  <button className="solid-button" onClick={startAnalysisPicking} type="button">
                    <Icon name="target" size={15} /> Pick point on map
                  </button>
                  {selectedEvent ? (
                    <button className="outline-button" onClick={analyzeSelected} type="button">
                      Use selected event
                    </button>
                  ) : null}
                </div>
                <CoordinateEntry onUse={setAnalysisPoint} />
              </div>
            }
            description="Arm the point picker, then click anywhere on the map. You can also enter WGS84 coordinates below. The API returns events, facilities, and risk zones inside the radius."
            icon="target"
            title="Set a spatial analysis point"
          />
        )}
      </div>
    </aside>
  );
}

function CoordinateEntry({ onUse }: { onUse: (point: [number, number]) => void }) {
  const [longitude, setLongitude] = useState('');
  const [latitude, setLatitude] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const lng = Number(longitude);
    const lat = Number(latitude);

    if (
      longitude.trim() === '' ||
      latitude.trim() === '' ||
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      lng < -180 ||
      lng > 180 ||
      lat < -90 ||
      lat > 90
    ) {
      setError('Use WGS84 decimal degrees: longitude -180 to 180, latitude -90 to 90.');
      return;
    }

    setError(null);
    onUse([lng, lat]);
  }

  return (
    <details className="coordinate-entry">
      <summary>Enter coordinates instead</summary>
      <form onSubmit={submit}>
        <p className="coordinate-entry__help">
          Decimal degrees, WGS84. Longitude first, then latitude.
        </p>
        <div className="coordinate-entry__fields">
          <label>
            <span>Longitude</span>
            <input
              inputMode="decimal"
              max={180}
              min={-180}
              onChange={(event) => setLongitude(event.target.value)}
              placeholder="104.59"
              step="any"
              type="number"
              value={longitude}
            />
          </label>
          <label>
            <span>Latitude</span>
            <input
              inputMode="decimal"
              max={90}
              min={-90}
              onChange={(event) => setLatitude(event.target.value)}
              placeholder="-5.34"
              step="any"
              type="number"
              value={latitude}
            />
          </label>
        </div>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <button className="outline-button" type="submit">
          <Icon name="target" size={14} /> Use point
        </button>
      </form>
    </details>
  );
}

function EventDetail({
  event,
  onAnalyze,
  onCopy,
  onClear,
  copied,
}: {
  event: EventFeature;
  onAnalyze: () => void;
  onCopy: () => void;
  onClear: () => void;
  copied: 'idle' | 'copied' | 'failed';
}) {
  const properties = event.properties;
  const [lng, lat] = event.geometry.coordinates;

  return (
    <article className="event-detail">
      <div className="event-detail__flags">
        <span className="event-detail__hazard">
          <HazardGlyph hazard={properties.hazard} size={17} />
          {HAZARD_META[properties.hazard].label}
        </span>
        <SeverityMeter severity={properties.severity} />
      </div>

      <h2 className="event-detail__title">{properties.title}</h2>

      <p className="event-detail__time">
        <Icon name="clock" size={14} />
        {formatDateTime(properties.occurredAt)}
        <span>· {formatRelative(properties.occurredAt)}</span>
      </p>

      <dl className="event-facts">
        <div>
          <dt>Coordinates</dt>
          <dd>{formatCoordinate(lng, lat)}</dd>
        </div>
        <div>
          <dt>Magnitude</dt>
          <dd>
            {properties.magnitude === null ? 'Not published' : properties.magnitude.toFixed(1)}
          </dd>
        </div>
        <div>
          <dt>Source records</dt>
          <dd>{formatNumber(properties.sourceCount)}</dd>
        </div>
        <div>
          <dt>Last seen</dt>
          <dd>{formatDateTime(properties.lastSeenAt)}</dd>
        </div>
        <div>
          <dt>Country</dt>
          <dd>{properties.countryCode ?? 'Not published'}</dd>
        </div>
        <div>
          <dt>Severity scale</dt>
          <dd>{SEVERITY_META[properties.severity].description}</dd>
        </div>
      </dl>

      <div className="event-detail__actions">
        <button className="solid-button" onClick={onAnalyze} type="button">
          <Icon name="target" size={15} /> Analyze this radius
        </button>
        <button className="outline-button" onClick={onCopy} type="button">
          <Icon name={copied === 'copied' ? 'check' : 'map'} size={15} />
          {copied === 'copied'
            ? 'Coordinates copied'
            : copied === 'failed'
              ? 'Copy failed'
              : 'Copy coordinates'}
        </button>
      </div>

      <section className="event-detail__section">
        <SectionLabel index="01" title="Published description" />
        {properties.description ? (
          <p className="event-description">{properties.description}</p>
        ) : (
          <p className="inline-empty">The source did not publish a description for this record.</p>
        )}
      </section>

      <section className="event-detail__section">
        <SectionLabel index="02" title="Source records" />
        {properties.sources.length === 0 ? (
          <p className="inline-empty">No provider source record is linked to this event.</p>
        ) : (
          <ul className="source-list">
            {properties.sources.map((source) => {
              const meta = PROVIDER_META[source.provider];

              return (
                <li className="source-row" key={`${source.provider}-${source.externalId}`}>
                  <div className="source-row__head">
                    <span className="source-row__provider">{meta.label}</span>
                    <span className="source-row__stamp">
                      Seen {formatDateTime(source.lastSeenAt)}
                    </span>
                  </div>
                  <span className="source-row__id">{source.externalId}</span>
                  <div className="source-row__foot">
                    <span>{meta.recordType}</span>
                    {source.sourceUrl ? (
                      <a
                        className="source-link"
                        href={source.sourceUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        Open source record <Icon name="external" size={12} />
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <button className="text-button event-clear" onClick={onClear} type="button">
        <Icon name="close" size={14} /> Clear selection
      </button>

      <p className="rail-footnote">
        Event coordinates are point geometries reported by the provider. Descriptions are shown as
        published, without translation or inference.
      </p>
    </article>
  );
}

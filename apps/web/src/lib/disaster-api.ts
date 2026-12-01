import type {
  AdministrativeLayerResponse,
  AnalysisResponse,
  AnalyticsResponse,
  EventCollectionResponse,
  EventDetailResponse,
  EventFiltersResponse,
  EventSummaryResponse,
  FacilitiesLayerResponse,
  RiskZonesLayerResponse,
} from '@disastermap/shared';
import type { MapFilters } from '@/stores/ui-store';
import { fetchJson } from './api';

function filterParams(filters: MapFilters) {
  return {
    hazard: filters.hazards.length > 0 ? filters.hazards : undefined,
    severity: filters.severities.length > 0 ? filters.severities : undefined,
    provider: filters.providers.length > 0 ? filters.providers : undefined,
    from: filters.from ?? undefined,
    to: filters.to ?? undefined,
    q: filters.q || undefined,
  };
}

export function getEvents(filters: MapFilters, signal?: AbortSignal) {
  return fetchJson<EventCollectionResponse>(
    '/v1/events',
    { ...filterParams(filters), limit: 5000 },
    signal,
  );
}

export function getEventFilters(range: { from?: string; to?: string } = {}, signal?: AbortSignal) {
  return fetchJson<EventFiltersResponse>(
    '/v1/events/filters',
    { from: range.from, to: range.to },
    signal,
  );
}

export function getSummary(filters: MapFilters, signal?: AbortSignal) {
  return fetchJson<EventSummaryResponse>('/v1/events/summary', filterParams(filters), signal);
}

export function getEventDetail(id: string, signal?: AbortSignal) {
  return fetchJson<EventDetailResponse>(`/v1/events/${id}`, undefined, signal);
}

export function getAnalytics(from?: string, to?: string, signal?: AbortSignal) {
  return fetchJson<AnalyticsResponse>(
    '/v1/analytics',
    { from: from || undefined, to: to || undefined },
    signal,
  );
}

export function getFacilities(signal?: AbortSignal) {
  return fetchJson<FacilitiesLayerResponse>('/v1/layers/facilities', { limit: 5000 }, signal);
}

export function getRiskZones(signal?: AbortSignal) {
  return fetchJson<RiskZonesLayerResponse>('/v1/layers/risk-zones', { limit: 2000 }, signal);
}

export function getAdministrativeAreas(signal?: AbortSignal) {
  return fetchJson<AdministrativeLayerResponse>(
    '/v1/layers/administrative-areas',
    { limit: 500 },
    signal,
  );
}

export function getRadiusAnalysis(
  input: {
    lng: number;
    lat: number;
    radiusKm: number;
    filters: MapFilters;
  },
  signal?: AbortSignal,
) {
  return fetchJson<AnalysisResponse>(
    '/v1/analysis/radius',
    {
      lng: input.lng,
      lat: input.lat,
      radiusKm: input.radiusKm,
      hazard: input.filters.hazards.length > 0 ? input.filters.hazards : undefined,
      from: input.filters.from ?? undefined,
      to: input.filters.to ?? undefined,
    },
    signal,
  );
}

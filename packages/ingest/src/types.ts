import type { Geometry, Point } from 'geojson';
import type { HttpClient } from './http.js';

export const PROVIDER_IDS = [
  'bmkg',
  'bnpb_ckan',
  'nasa_firms',
  'usgs',
  'gdacs',
  'osm',
] as const;

export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ProviderKind = 'event' | 'facility' | 'statistic';

export const HAZARDS = [
  'earthquake',
  'flood',
  'tsunami',
  'landslide',
  'volcanic_eruption',
  'wildfire',
  'drought',
  'cyclone',
  'other',
] as const;

export type Hazard = (typeof HAZARDS)[number];

export const EVENT_SEVERITIES = ['minor', 'moderate', 'severe', 'extreme', 'unknown'] as const;

export type NormalizedSeverity = (typeof EVENT_SEVERITIES)[number];

export const FACILITY_KINDS = [
  'hospital',
  'clinic',
  'shelter',
  'evacuation_point',
  'fire_station',
  'warehouse',
] as const;

export type NormalizedFacilityKind = (typeof FACILITY_KINDS)[number];

export interface ProviderLogger {
  debug(data: unknown, message?: string): void;
  info(data: unknown, message?: string): void;
  warn(data: unknown, message?: string): void;
  error(data: unknown, message?: string): void;
}

export interface NormalizedEvent {
  kind: 'event';
  provider: ProviderId;
  externalId: string;
  sourceUrl?: string;
  hazard: Hazard;
  title: string;
  description?: string;
  severity: NormalizedSeverity;
  magnitude?: number;
  occurredAt: Date;
  countryCode?: string;
  geometry: Geometry;
  raw: unknown;
}

export interface NormalizedFacility {
  kind: 'facility';
  provider: 'osm';
  externalId: string;
  sourceUrl?: string;
  name: string;
  facilityType: NormalizedFacilityKind;
  address?: string;
  capacity?: number;
  geometry: Point;
  raw: unknown;
}

export interface NormalizedStatistic {
  kind: 'statistic';
  provider: 'bnpb_ckan';
  externalId: string;
  sourceUrl?: string;
  datasetId: string;
  datasetName: string;
  resourceId: string;
  resourceName: string;
  regionCode: string;
  regionName: string;
  metric: string;
  year: number;
  value: number;
  location?: Point;
  raw: unknown;
}

export type NormalizedRecord = NormalizedEvent | NormalizedFacility | NormalizedStatistic;

export interface ProviderFetchContext {
  http: HttpClient;
  logger: ProviderLogger;
  since?: Date;
}

export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly kind: ProviderKind;
  readonly documentationUrl: string;
  isConfigured(): boolean;
  fetch(context: ProviderFetchContext): Promise<NormalizedRecord[]>;
}

export interface ProviderRunCounts {
  fetched: number;
  normalized: number;
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
}

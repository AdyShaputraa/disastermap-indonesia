export const DISASTER_HAZARDS = [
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

export type DisasterHazard = (typeof DISASTER_HAZARDS)[number];

export const EVENT_SEVERITIES = ['minor', 'moderate', 'severe', 'extreme', 'unknown'] as const;

export type DisasterSeverity = (typeof EVENT_SEVERITIES)[number];

export const SOURCE_PROVIDERS = [
  'bmkg',
  'bnpb_ckan',
  'nasa_firms',
  'usgs',
  'gdacs',
  'osm',
] as const;

export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];

export interface EventSourceView {
  provider: SourceProvider;
  externalId: string;
  sourceUrl: string | null;
  fetchedAt: string;
  lastSeenAt: string;
}

export interface EventFeatureProperties {
  id: string;
  title: string;
  description: string | null;
  hazard: DisasterHazard;
  severity: DisasterSeverity;
  magnitude: number | null;
  occurredAt: string;
  firstSeenAt: string;
  lastSeenAt: string;
  countryCode: string | null;
  sourceCount: number;
  sources: EventSourceView[];
}

export interface PointGeometry {
  type: 'Point';
  coordinates: [number, number];
}

export interface EventFeature {
  type: 'Feature';
  id: string;
  geometry: PointGeometry;
  properties: EventFeatureProperties;
}

export interface EventMeta {
  total: number;
  returned: number;
  limit: number;
  offset: number;
  from: string | null;
  to: string | null;
  generatedAt: string;
}

export interface EventCollectionResponse {
  data: {
    type: 'FeatureCollection';
    features: EventFeature[];
  };
  meta: EventMeta;
}

export interface EventDetailResponse {
  data: EventFeature;
  generatedAt: string;
}

export interface FilterCount<T extends string> {
  value: T;
  count: number;
}

export interface ProviderFilterCount extends FilterCount<SourceProvider> {
  lastSeenAt: string | null;
}

export interface EventFiltersResponse {
  hazards: FilterCount<DisasterHazard>[];
  severities: FilterCount<DisasterSeverity>[];
  providers: ProviderFilterCount[];
  range: {
    earliest: string | null;
    latest: string | null;
    total: number;
  };
  generatedAt: string;
}

export interface EventSummaryResponse {
  total: number;
  hazards: FilterCount<DisasterHazard>[];
  severities: FilterCount<DisasterSeverity>[];
  providers: FilterCount<SourceProvider>[];
  daily: Array<{ date: string; count: number }>;
  earliest: string | null;
  latest: string | null;
  filtered: {
    from: string | null;
    to: string | null;
  };
  generatedAt: string;
}

export interface StatisticSourceView {
  provider: SourceProvider;
  datasetName: string;
  resourceName: string;
  sourceUrl: string | null;
  fetchedAt: string;
  rows: number;
}

export interface AnnualStatistic {
  year: number;
  total: number;
  regions: number;
}

export interface ProvinceStatistic {
  regionCode: string;
  regionName: string;
  value: number;
  year: number;
}

export interface AnalyticsStatistics {
  metric: string;
  years: AnnualStatistic[];
  latestYear: number | null;
  topProvinces: ProvinceStatistic[];
  source: StatisticSourceView | null;
}

export interface ProviderHealthView {
  provider: SourceProvider;
  status: 'healthy' | 'degraded' | 'unhealthy' | 'unconfigured' | 'unknown';
  checkedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  latencyMs: number | null;
}

export interface ProviderCoverage {
  provider: SourceProvider;
  events: number;
  statistics: number;
  facilities: number;
  lastSeenAt: string | null;
  health: ProviderHealthView | null;
}

export interface AnalyticsResponse {
  events: EventSummaryResponse;
  statistics: AnalyticsStatistics;
  providers: ProviderCoverage[];
  generatedAt: string;
}

export interface LayerFeatureCollection<TGeometry, TProperties> {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id: string;
    geometry: TGeometry;
    properties: TProperties;
  }>;
}

export interface FacilitiesLayerResponse {
  data: LayerFeatureCollection<
    PointGeometry,
    {
      code: string;
      name: string;
      type: string;
      status: string;
      address: string | null;
      capacity: number | null;
      source: SourceProvider | null;
      sourceUrl: string | null;
    }
  >;
  meta: { total: number; returned: number; generatedAt: string };
}

export interface RiskZonesLayerResponse {
  data: LayerFeatureCollection<
    { type: 'MultiPolygon'; coordinates: number[][][][] },
    {
      code: string;
      name: string;
      hazard: string;
      severity: string;
      source: string | null;
      validFrom: string | null;
      validTo: string | null;
    }
  >;
  meta: { total: number; returned: number; generatedAt: string };
}

export interface AdministrativeLayerResponse {
  data: LayerFeatureCollection<
    { type: 'MultiPolygon'; coordinates: number[][][][] },
    {
      code: string;
      name: string;
      level: string;
      parentCode: string | null;
    }
  >;
  meta: { total: number; returned: number; generatedAt: string };
}

export interface RadiusEventView {
  id: string;
  title: string;
  hazard: DisasterHazard;
  severity: DisasterSeverity;
  magnitude: number | null;
  occurredAt: string;
  distanceKm: number;
  geometry: PointGeometry;
}

export interface AnalysisResponse {
  center: [number, number];
  radiusKm: number;
  events: {
    total: number;
    hazards: FilterCount<DisasterHazard>[];
    severities: FilterCount<DisasterSeverity>[];
    nearest: RadiusEventView[];
  };
  facilities: {
    total: number;
    items: Array<{
      id: string;
      name: string;
      type: string;
      address: string | null;
      capacity: number | null;
      distanceKm: number;
      geometry: PointGeometry;
    }>;
  };
  riskZones: {
    total: number;
    items: Array<{
      id: string;
      name: string;
      hazard: string;
      severity: string;
      source: string | null;
    }>;
  };
  administrativeAreas: Array<{
    id: string;
    name: string;
    level: string;
  }>;
  generatedAt: string;
}

export interface DisasterApiError {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}

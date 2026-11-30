export const ADMINISTRATIVE_LEVELS = ['province', 'regency', 'district', 'village'] as const;
export const FACILITY_TYPES = [
  'hospital',
  'clinic',
  'shelter',
  'evacuation_point',
  'fire_station',
  'warehouse',
] as const;
export const FACILITY_STATUSES = ['active', 'inactive', 'planned'] as const;
export const RISK_HAZARDS = [
  'flood',
  'earthquake',
  'tsunami',
  'landslide',
  'volcanic_eruption',
  'wildfire',
  'drought',
] as const;
export const RISK_SEVERITIES = ['low', 'moderate', 'high', 'critical'] as const;

export type AdministrativeLevel = (typeof ADMINISTRATIVE_LEVELS)[number];
export type FacilityType = (typeof FACILITY_TYPES)[number];
export type FacilityStatus = (typeof FACILITY_STATUSES)[number];
export type RiskHazard = (typeof RISK_HAZARDS)[number];
export type RiskSeverity = (typeof RISK_SEVERITIES)[number];

export interface GeometryRow {
  geometry: string;
}

export interface FacilityRow extends GeometryRow {
  id: string;
  code: string;
  name: string;
  type: FacilityType;
  status: FacilityStatus;
  address: string | null;
  capacity: number | null;
  distanceMeters?: number | null;
}

export interface AdministrativeAreaRow extends GeometryRow {
  id: string;
  code: string;
  name: string;
  level: AdministrativeLevel;
  parentCode: string | null;
}

export interface RiskZoneRow extends GeometryRow {
  id: string;
  code: string;
  name: string;
  hazard: RiskHazard;
  severity: RiskSeverity;
  source: string | null;
  validFrom: Date | null;
  validTo: Date | null;
}

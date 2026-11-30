import type { Geometry } from 'geojson';
import { z } from 'zod';
import { ADMINISTRATIVE_LEVELS, FACILITY_TYPES, RISK_HAZARDS, RISK_SEVERITIES } from './domain.js';
import { isGeoJsonGeometry } from './geojson.js';

const longitude = z.number().finite().min(-180).max(180);
const latitude = z.number().finite().min(-90).max(90);
const radiusMeters = z.number().finite().positive().max(500_000);
const resultLimit = z.number().int().min(1).max(200).default(50);
const geometry = z.custom<Geometry>((value) => isGeoJsonGeometry(value), {
  message: 'must be a valid GeoJSON geometry',
});

export const radiusSearchInputSchema = z.object({
  lng: longitude,
  lat: latitude,
  radiusMeters,
  type: z.enum(FACILITY_TYPES).optional(),
  limit: resultLimit,
});

export const nearestFacilityInputSchema = z.object({
  lng: longitude,
  lat: latitude,
  type: z.enum(FACILITY_TYPES).optional(),
  maxDistanceMeters: radiusMeters.optional(),
});

export const administrativeIntersectionInputSchema = z.object({
  geometry,
  level: z.enum(ADMINISTRATIVE_LEVELS).optional(),
  limit: resultLimit,
});

export const administrativePointInputSchema = z.object({
  lng: longitude,
  lat: latitude,
  level: z.enum(ADMINISTRATIVE_LEVELS).optional(),
  limit: resultLimit,
});

export const riskIntersectionInputSchema = z.object({
  geometry,
  hazard: z.enum(RISK_HAZARDS).optional(),
  severity: z.enum(RISK_SEVERITIES).optional(),
  activeAt: z.date().optional(),
  limit: resultLimit,
});

export const riskPointInputSchema = z.object({
  lng: longitude,
  lat: latitude,
  hazard: z.enum(RISK_HAZARDS).optional(),
  severity: z.enum(RISK_SEVERITIES).optional(),
  activeAt: z.date().optional(),
  limit: resultLimit,
});

export type RadiusSearchInput = z.input<typeof radiusSearchInputSchema>;
export type NearestFacilityInput = z.input<typeof nearestFacilityInputSchema>;
export type AdministrativeIntersectionInput = z.input<typeof administrativeIntersectionInputSchema>;
export type AdministrativePointInput = z.input<typeof administrativePointInputSchema>;
export type RiskIntersectionInput = z.input<typeof riskIntersectionInputSchema>;
export type RiskPointInput = z.input<typeof riskPointInputSchema>;

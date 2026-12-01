import type {
  DisasterHazard,
  EventCollectionResponse,
  EventFeature,
  EventFeatureProperties,
} from '@disastermap/shared';
import { FAMILY_META, familyForHazard, type HazardFamily, SEVERITY_META } from './meta';

export interface MapEventProperties extends EventFeatureProperties {
  severityWeight: number;
  markerColor: string;
  family: HazardFamily;
}

export interface MapEventFeature extends Omit<EventFeature, 'properties'> {
  properties: MapEventProperties;
}

export interface MapEventCollection {
  type: 'FeatureCollection';
  features: MapEventFeature[];
}

export interface MapColors {
  styleUrl: string;
  background: string;
  ink: string;
  surface: string;
  accent: string;
  accentText: string;
  accentSoft: string;
  facility: string;
  risk: string;
  boundary: string;
  heat: [string, string, string, string, string];
}

export const MAP_COLORS: Record<'dark' | 'light', MapColors> = {
  dark: {
    styleUrl: 'https://tiles.openfreemap.org/styles/dark',
    background: '#0B1210',
    ink: '#E9E4D7',
    surface: '#111A17',
    accent: '#F07A43',
    accentText: '#1B0E07',
    accentSoft: 'rgba(240, 122, 67, 0.24)',
    facility: '#6FB4A8',
    risk: '#D07A58',
    boundary: 'rgba(233, 228, 215, 0.42)',
    heat: [
      'rgba(240, 122, 67, 0)',
      'rgba(240, 122, 67, 0.2)',
      'rgba(208, 122, 88, 0.38)',
      'rgba(240, 160, 80, 0.62)',
      'rgba(255, 214, 160, 0.86)',
    ],
  },
  light: {
    styleUrl: 'https://tiles.openfreemap.org/styles/positron',
    background: '#F2EEE3',
    ink: '#17211C',
    surface: '#FAF7EF',
    accent: '#A8431C',
    accentText: '#FFF8EE',
    accentSoft: 'rgba(168, 67, 28, 0.18)',
    facility: '#245A53',
    risk: '#A34E31',
    boundary: 'rgba(23, 33, 28, 0.38)',
    heat: [
      'rgba(168, 67, 28, 0)',
      'rgba(168, 67, 28, 0.16)',
      'rgba(163, 78, 49, 0.3)',
      'rgba(196, 103, 54, 0.52)',
      'rgba(220, 140, 74, 0.74)',
    ],
  },
};

export const EMPTY_EVENTS: MapEventCollection = {
  type: 'FeatureCollection',
  features: [],
};

export function toMapEvents(
  data: EventCollectionResponse['data'] | undefined,
  theme: 'dark' | 'light',
): MapEventCollection {
  if (!data) {
    return EMPTY_EVENTS;
  }

  return {
    type: 'FeatureCollection',
    features: data.features.map((feature) => {
      const family = familyForHazard(feature.properties.hazard);
      const palette = FAMILY_META[family];

      return {
        ...feature,
        properties: {
          ...feature.properties,
          family,
          severityWeight: SEVERITY_META[feature.properties.severity]?.rank ?? 1,
          markerColor: theme === 'dark' ? palette.dark : palette.light,
        },
      };
    }),
  };
}

export function eventPropertiesById(
  data: EventCollectionResponse['data'] | undefined,
): Map<string, EventFeature> {
  return new Map((data?.features ?? []).map((feature) => [feature.id, feature]));
}

export function circlePolygon(
  center: [number, number],
  radiusKm: number,
  points = 72,
): { type: 'Polygon'; coordinates: number[][][] } {
  const [lng, lat] = center;
  const earthRadiusKm = 6371;
  const latitude = (lat * Math.PI) / 180;
  const longitude = (lng * Math.PI) / 180;
  const angularDistance = radiusKm / earthRadiusKm;
  const coordinates: number[][] = [];

  for (let index = 0; index <= points; index += 1) {
    const bearing = (index / points) * Math.PI * 2;
    const pointLatitude = Math.asin(
      Math.sin(latitude) * Math.cos(angularDistance) +
        Math.cos(latitude) * Math.sin(angularDistance) * Math.cos(bearing),
    );
    const pointLongitude =
      longitude +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latitude),
        Math.cos(angularDistance) - Math.sin(latitude) * Math.sin(pointLatitude),
      );

    coordinates.push([(pointLongitude * 180) / Math.PI, (pointLatitude * 180) / Math.PI]);
  }

  return { type: 'Polygon', coordinates: [coordinates] };
}

export function topHazardCounts(
  counts: Array<{ value: DisasterHazard; count: number }>,
  limit = 3,
): Array<{ value: DisasterHazard; count: number }> {
  return [...counts]
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

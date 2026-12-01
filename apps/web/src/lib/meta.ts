import type { DisasterHazard, DisasterSeverity, SourceProvider } from '@disastermap/shared';

export type HazardFamily = 'seismic' | 'water' | 'land' | 'other';

export const HAZARD_META: Record<
  DisasterHazard,
  { label: string; short: string; family: HazardFamily; description: string }
> = {
  earthquake: {
    label: 'Earthquake',
    short: 'Quake',
    family: 'seismic',
    description: 'Ground shaking reported by seismic networks.',
  },
  tsunami: {
    label: 'Tsunami',
    short: 'Tsunami',
    family: 'seismic',
    description: 'Tsunami alerts and bulletins.',
  },
  volcanic_eruption: {
    label: 'Volcanic eruption',
    short: 'Volcano',
    family: 'seismic',
    description: 'Volcanic activity and eruption alerts.',
  },
  flood: {
    label: 'Flood',
    short: 'Flood',
    family: 'water',
    description: 'Flooding reported by disaster agencies.',
  },
  cyclone: {
    label: 'Cyclone',
    short: 'Cyclone',
    family: 'water',
    description: 'Tropical cyclone activity affecting Indonesia.',
  },
  landslide: {
    label: 'Landslide',
    short: 'Slide',
    family: 'land',
    description: 'Slope failures and ground movement.',
  },
  wildfire: {
    label: 'Wildfire',
    short: 'Fire',
    family: 'land',
    description: 'Satellite fire detections and fire incidents.',
  },
  drought: {
    label: 'Drought',
    short: 'Drought',
    family: 'land',
    description: 'Drought conditions and impacts.',
  },
  other: {
    label: 'Other',
    short: 'Other',
    family: 'other',
    description: 'Hazards that do not map to a named category.',
  },
};

export const HAZARD_ORDER: DisasterHazard[] = [
  'earthquake',
  'flood',
  'tsunami',
  'landslide',
  'volcanic_eruption',
  'wildfire',
  'drought',
  'cyclone',
  'other',
];

export const SEVERITY_META: Record<
  DisasterSeverity,
  { label: string; rank: number; description: string }
> = {
  minor: { label: 'Minor', rank: 1, description: 'Limited local impact.' },
  moderate: { label: 'Moderate', rank: 2, description: 'Local response likely.' },
  severe: { label: 'Severe', rank: 3, description: 'Significant response required.' },
  extreme: { label: 'Extreme', rank: 4, description: 'Widespread or high-impact event.' },
  unknown: { label: 'Unknown', rank: 1, description: 'Provider did not publish a severity.' },
};

export const SEVERITY_ORDER: DisasterSeverity[] = [
  'minor',
  'moderate',
  'severe',
  'extreme',
  'unknown',
];

export const FAMILY_META: Record<
  HazardFamily,
  { label: string; light: string; dark: string; softLight: string; softDark: string }
> = {
  seismic: {
    label: 'Seismic',
    light: '#A7772B',
    dark: '#D6A44E',
    softLight: 'rgba(167, 119, 43, 0.14)',
    softDark: 'rgba(214, 164, 78, 0.18)',
  },
  water: {
    label: 'Water',
    light: '#3E718E',
    dark: '#6FA3C0',
    softLight: 'rgba(62, 113, 142, 0.14)',
    softDark: 'rgba(111, 163, 192, 0.18)',
  },
  land: {
    label: 'Land and fire',
    light: '#A34E31',
    dark: '#D07A58',
    softLight: 'rgba(163, 78, 49, 0.14)',
    softDark: 'rgba(208, 122, 88, 0.18)',
  },
  other: {
    label: 'Other',
    light: '#66736B',
    dark: '#93A49A',
    softLight: 'rgba(102, 115, 107, 0.14)',
    softDark: 'rgba(147, 164, 154, 0.18)',
  },
};

export const PROVIDER_META: Record<
  SourceProvider,
  { label: string; fullName: string; url: string; recordType: string }
> = {
  bmkg: {
    label: 'BMKG',
    fullName: 'Meteorology, Climatology and Geophysics Agency',
    url: 'https://data.bmkg.go.id/gempabumi/',
    recordType: 'Earthquake bulletins',
  },
  bnpb_ckan: {
    label: 'BNPB CKAN',
    fullName: 'National Disaster Management Agency open data',
    url: 'https://data.bnpb.go.id/',
    recordType: 'Annual disaster counts by province',
  },
  nasa_firms: {
    label: 'NASA FIRMS',
    fullName: 'Fire Information for Resource Management System',
    url: 'https://firms.modaps.eosdis.nasa.gov/',
    recordType: 'Satellite fire detections',
  },
  usgs: {
    label: 'USGS',
    fullName: 'United States Geological Survey',
    url: 'https://earthquake.usgs.gov/fdsnws/event/1/',
    recordType: 'Earthquake catalog',
  },
  gdacs: {
    label: 'GDACS',
    fullName: 'Global Disaster Alert and Coordination System',
    url: 'https://www.gdacs.org/',
    recordType: 'Multi-hazard disaster alerts',
  },
  osm: {
    label: 'OpenStreetMap',
    fullName: 'OpenStreetMap emergency facilities',
    url: 'https://www.openstreetmap.org/copyright',
    recordType: 'Hospitals, clinics, fire stations',
  },
};

export const FACILITY_TYPE_LABELS: Record<string, string> = {
  hospital: 'Hospital',
  clinic: 'Clinic',
  shelter: 'Shelter',
  evacuation_point: 'Evacuation point',
  fire_station: 'Fire station',
  warehouse: 'Warehouse',
};

export function familyForHazard(hazard: DisasterHazard): HazardFamily {
  return HAZARD_META[hazard]?.family ?? 'other';
}

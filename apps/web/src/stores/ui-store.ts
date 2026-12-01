'use client';

import type {
  DisasterHazard,
  DisasterSeverity,
  EventFeature,
  SourceProvider,
} from '@disastermap/shared';
import { create } from 'zustand';

export type Theme = 'dark' | 'light';
export type TimePreset = '24h' | '7d' | '30d' | '90d' | 'all' | 'custom';
export type LeftPanel = 'filters' | 'layers' | 'events';
export type InspectorPanel = 'event' | 'analysis';

export interface MapFilters {
  hazards: DisasterHazard[];
  severities: DisasterSeverity[];
  providers: SourceProvider[];
  q: string;
  timePreset: TimePreset;
  from: string | null;
  to: string | null;
}

export interface MapLayers {
  events: boolean;
  heatmap: boolean;
  facilities: boolean;
  riskZones: boolean;
  administrativeAreas: boolean;
}

export interface UIState {
  theme: Theme;
  filters: MapFilters;
  layers: MapLayers;
  leftPanel: LeftPanel;
  leftOpen: boolean;
  inspectorPanel: InspectorPanel;
  inspectorOpen: boolean;
  selectedEvent: EventFeature | null;
  analysisPoint: [number, number] | null;
  analysisRadiusKm: number;
  analysisPicking: boolean;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  toggleHazard: (hazard: DisasterHazard) => void;
  toggleSeverity: (severity: DisasterSeverity) => void;
  toggleProvider: (provider: SourceProvider) => void;
  clearHazards: () => void;
  clearSeverities: () => void;
  clearProviders: () => void;
  setSearch: (q: string) => void;
  setTimePreset: (preset: TimePreset) => void;
  setCustomRange: (from: string, to: string) => void;
  clearFilters: () => void;
  toggleLayer: (layer: keyof MapLayers) => void;
  setLeftPanel: (panel: LeftPanel) => void;
  setLeftOpen: (open: boolean) => void;
  setInspectorPanel: (panel: InspectorPanel) => void;
  setInspectorOpen: (open: boolean) => void;
  openEvent: (event: EventFeature) => void;
  closeEvent: () => void;
  setAnalysisPoint: (point: [number, number]) => void;
  clearAnalysis: () => void;
  setAnalysisRadius: (radiusKm: number) => void;
  startAnalysisPicking: () => void;
  cancelAnalysisPicking: () => void;
}

const DAY_MS = 86_400_000;

export function timeWindow(preset: TimePreset): { from: string | null; to: string | null } {
  if (preset === 'all' || preset === 'custom') {
    return { from: null, to: null };
  }

  const days = preset === '24h' ? 1 : preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  const now = new Date();

  return {
    from: new Date(now.getTime() - days * DAY_MS).toISOString(),
    to: now.toISOString(),
  };
}

function defaultFilters(): MapFilters {
  return {
    hazards: [],
    severities: [],
    providers: [],
    q: '',
    timePreset: '30d',
    ...timeWindow('30d'),
  };
}

function toggleValue<T extends string>(values: T[], value: T): T[] {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
}

export const useUIStore = create<UIState>((set, get) => ({
  theme: 'dark',
  filters: defaultFilters(),
  layers: {
    events: true,
    heatmap: false,
    facilities: false,
    riskZones: false,
    administrativeAreas: false,
  },
  leftPanel: 'filters',
  leftOpen: false,
  inspectorPanel: 'event',
  inspectorOpen: false,
  selectedEvent: null,
  analysisPoint: null,
  analysisRadiusKm: 50,
  analysisPicking: false,

  setTheme: (theme) => set({ theme }),
  toggleTheme: () => set({ theme: get().theme === 'dark' ? 'light' : 'dark' }),

  toggleHazard: (hazard) =>
    set((state) => ({
      filters: { ...state.filters, hazards: toggleValue(state.filters.hazards, hazard) },
    })),
  toggleSeverity: (severity) =>
    set((state) => ({
      filters: {
        ...state.filters,
        severities: toggleValue(state.filters.severities, severity),
      },
    })),
  toggleProvider: (provider) =>
    set((state) => ({
      filters: {
        ...state.filters,
        providers: toggleValue(state.filters.providers, provider),
      },
    })),
  clearHazards: () => set((state) => ({ filters: { ...state.filters, hazards: [] } })),
  clearSeverities: () => set((state) => ({ filters: { ...state.filters, severities: [] } })),
  clearProviders: () => set((state) => ({ filters: { ...state.filters, providers: [] } })),
  setSearch: (q) => set((state) => ({ filters: { ...state.filters, q } })),
  setTimePreset: (preset) =>
    set((state) => ({
      filters: {
        ...state.filters,
        timePreset: preset,
        ...(preset === 'custom' ? {} : timeWindow(preset)),
      },
    })),
  setCustomRange: (from, to) =>
    set((state) => ({
      filters: {
        ...state.filters,
        timePreset: 'custom',
        from,
        to,
      },
    })),
  clearFilters: () => set({ filters: defaultFilters() }),

  toggleLayer: (layer) =>
    set((state) => ({
      layers: { ...state.layers, [layer]: !state.layers[layer] },
    })),
  setLeftPanel: (leftPanel) => set({ leftPanel }),
  setLeftOpen: (leftOpen) => set({ leftOpen }),
  setInspectorPanel: (inspectorPanel) => set({ inspectorPanel, inspectorOpen: true }),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),

  openEvent: (event) =>
    set({
      selectedEvent: event,
      inspectorPanel: 'event',
      inspectorOpen: true,
      leftOpen: false,
      analysisPicking: false,
    }),
  closeEvent: () => set({ selectedEvent: null, inspectorOpen: false }),

  setAnalysisPoint: (point) =>
    set({
      analysisPoint: point,
      analysisPicking: false,
      inspectorPanel: 'analysis',
      inspectorOpen: true,
      leftOpen: false,
    }),
  clearAnalysis: () => set({ analysisPoint: null }),
  setAnalysisRadius: (analysisRadiusKm) => set({ analysisRadiusKm }),
  startAnalysisPicking: () =>
    set({
      analysisPicking: true,
      inspectorPanel: 'analysis',
      inspectorOpen: false,
      leftOpen: false,
    }),
  cancelAnalysisPicking: () => set({ analysisPicking: false }),
}));

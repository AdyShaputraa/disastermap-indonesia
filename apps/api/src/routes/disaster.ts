import type { DisasterHazard, SourceProvider } from '@disastermap/shared';
import { type Response, Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { parseQuery } from '../lib/validation.js';
import type { DisasterService } from '../services/disaster-service.js';
import {
  administrativeLayerQuerySchema,
  analyticsQuerySchema,
  eventFilterMetaQuerySchema,
  eventIdSchema,
  eventListQuerySchema,
  eventSummaryQuerySchema,
  facilitiesLayerQuerySchema,
  radiusAnalysisQuerySchema,
  riskZonesLayerQuerySchema,
  toServiceFilters,
} from './schemas.js';

export interface DisasterRouterOptions {
  maxAgeSeconds: number;
}

function cacheFor(response: Response, maxAgeSeconds: number, multiplier = 1): void {
  const seconds = Math.max(0, Math.floor(maxAgeSeconds * multiplier));

  if (seconds === 0) {
    response.set('Cache-Control', 'no-store');
    return;
  }

  response.set(
    'Cache-Control',
    `public, max-age=${seconds}, stale-while-revalidate=${Math.max(seconds, 30)}`,
  );
}

export function createDisasterRouter(
  service: DisasterService,
  options: DisasterRouterOptions = { maxAgeSeconds: 15 },
): Router {
  const router = Router();
  const base = options.maxAgeSeconds;

  router.get('/events', async (request, response) => {
    const query = parseQuery(eventListQuerySchema, request);
    cacheFor(response, base);
    response.json(await service.listEvents(toServiceFilters(query)));
  });

  router.get('/events/filters', async (request, response) => {
    const query = parseQuery(eventFilterMetaQuerySchema, request);
    cacheFor(response, base, 4);
    response.json(await service.getFilters({ from: query.from, to: query.to }));
  });

  router.get('/events/summary', async (request, response) => {
    const query = parseQuery(eventSummaryQuerySchema, request);
    cacheFor(response, base, 2);
    response.json(await service.getSummary(toServiceFilters(query)));
  });

  router.get('/events/:id', async (request, response) => {
    const parsedId = eventIdSchema.safeParse(request.params.id);

    if (!parsedId.success) {
      throw new HttpError(400, 'Event id must be a UUID');
    }

    const event = await service.getEvent(parsedId.data);

    if (!event) {
      throw new HttpError(404, 'Event not found');
    }

    cacheFor(response, base);
    response.json(event);
  });

  router.get('/analytics', async (request, response) => {
    const query = parseQuery(analyticsQuerySchema, request);

    cacheFor(response, base, 4);
    response.json(
      await service.getAnalytics({
        hazards: query.hazard as DisasterHazard[] | undefined,
        severities: query.severity,
        providers: query.provider as SourceProvider[] | undefined,
        from: query.from,
        to: query.to,
      }),
    );
  });

  router.get('/layers/facilities', async (request, response) => {
    const query = parseQuery(facilitiesLayerQuerySchema, request);
    cacheFor(response, base, 20);
    response.json(
      await service.getFacilitiesLayer({
        bbox: query.bbox,
        types: query.types,
        limit: query.limit,
      }),
    );
  });

  router.get('/layers/risk-zones', async (request, response) => {
    const query = parseQuery(riskZonesLayerQuerySchema, request);
    cacheFor(response, base, 20);
    response.json(
      await service.getRiskZonesLayer({
        bbox: query.bbox,
        hazard: query.hazard,
        severity: query.severity,
        limit: query.limit,
      }),
    );
  });

  router.get('/layers/administrative-areas', async (request, response) => {
    const query = parseQuery(administrativeLayerQuerySchema, request);
    cacheFor(response, base, 20);
    response.json(
      await service.getAdministrativeLayer({
        bbox: query.bbox,
        level: query.level,
        limit: query.limit,
      }),
    );
  });

  router.get('/analysis/radius', async (request, response) => {
    const query = parseQuery(radiusAnalysisQuerySchema, request);
    cacheFor(response, base);
    response.json(
      await service.analyzeRadius({
        lng: query.lng,
        lat: query.lat,
        radiusKm: query.radiusKm,
        hazards: query.hazard as DisasterHazard[] | undefined,
        from: query.from,
        to: query.to,
      }),
    );
  });

  return router;
}

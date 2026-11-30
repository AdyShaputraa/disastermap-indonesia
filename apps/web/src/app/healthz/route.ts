import { buildLivenessReport, SERVICE_NAMES } from '@disastermap/shared';
import { getWebEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

export function GET() {
  const env = getWebEnv();

  return Response.json(
    buildLivenessReport({
      service: SERVICE_NAMES.web,
      version: env.SERVICE_VERSION,
      uptimeSeconds: Math.round(process.uptime()),
    }),
  );
}

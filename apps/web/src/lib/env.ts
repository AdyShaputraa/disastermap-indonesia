import type { WebEnv } from '@disastermap/config/schemas';
import { webEnvSchema } from '@disastermap/config/schemas';
import { parseEnv } from '@disastermap/config/validate';

let cached: WebEnv | undefined;

export function getWebEnv(): WebEnv {
  cached ??= parseEnv(webEnvSchema);
  return cached;
}

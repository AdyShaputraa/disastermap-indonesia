export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') {
    return;
  }

  const { getWebEnv } = await import('./lib/env');
  const env = getWebEnv();

  console.info(`[disastermap-web] environment validated; api target ${env.INTERNAL_API_URL}`);
}

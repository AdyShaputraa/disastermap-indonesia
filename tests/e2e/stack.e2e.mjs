#!/usr/bin/env node
// End-to-end smoke test against a running Compose stack.
//
//   pnpm test:e2e
//   E2E_BASE_URL=https://disastermap.example pnpm test:e2e
//
// It exercises the gateway, the web server, the API, the worker, request
// tracing, security headers, JSON errors, caching, and the read-only contract.
// It never writes data and never triggers provider ingestion.

const baseUrl = (process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8080').replace(/\/$/, '');
const timeoutMs = Number(process.env.E2E_TIMEOUT_MS ?? 15_000);
const requestId = 'e2e-request-12345678';

let failures = 0;
let checks = 0;

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function fetchText(path, init = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { accept: 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let json;

  try {
    json = text.length > 0 ? JSON.parse(text) : undefined;
  } catch {
    json = undefined;
  }

  return { response, text, json };
}

async function check(name, run) {
  checks += 1;

  try {
    await run();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}`);
    console.error(`     ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function expectJson(path, expectedStatus, predicate, init) {
  const { response, json, text } = await fetchText(path, init);
  assert(
    response.status === expectedStatus,
    `${path} returned ${response.status}, expected ${expectedStatus}: ${text.slice(0, 200)}`,
  );
  assert(
    response.headers.get('content-type')?.includes('application/json') ?? false,
    `${path} did not return application/json`,
  );

  if (predicate) {
    predicate(json, response);
  }

  return { json, response };
}

console.log(`DisasterMap E2E checks against ${baseUrl}`);

await check('gateway health endpoint', async () => {
  const { response, text } = await fetchText('/nginx-health');
  assert(response.status === 200, `expected 200, received ${response.status}`);
  assert(text.trim() === 'ok', `unexpected body: ${text.trim()}`);
});

await check('API readiness reports every dependency up', async () => {
  await expectJson('/health/ready', 200, (body) => {
    assert(body.status === 'ok', `readiness status is ${body.status}`);
    for (const dependency of ['database', 'postgis', 'redis']) {
      assert(body.checks?.[dependency]?.status === 'up', `${dependency} is not up`);
    }
  });
});

await check('web liveness', async () => {
  await expectJson('/healthz', 200, (body) => {
    assert(body.status === 'ok', 'web health status is not ok');
    assert(body.service === 'disastermap-web', 'unexpected web service name');
  });
});

await check('worker provider health', async () => {
  await expectJson('/providers', 200, (body) => {
    assert(Array.isArray(body.providers), 'providers is not an array');
    assert(body.providers.length === 6, `expected 6 providers, received ${body.providers.length}`);
  });
});

await check('API metadata advertises the read surface', async () => {
  await expectJson('/api/v1/meta', 200, (body, response) => {
    assert(body.apiVersion === 'v1', 'unexpected API version');
    assert(body.capabilities.includes('events'), 'events capability missing');
    assert(body.capabilities.includes('spatial-analysis'), 'spatial analysis capability missing');
    assert(response.headers.get('cache-control') === 'no-store', 'meta must not be cached');
  });
});

await check('event GeoJSON contract', async () => {
  await expectJson('/api/v1/events?limit=1', 200, (body) => {
    assert(body.data?.type === 'FeatureCollection', 'events are not a FeatureCollection');
    assert(Array.isArray(body.data.features), 'features is not an array');
    assert(body.data.features.length <= 1, 'limit=1 returned more than one feature');
    assert(typeof body.meta?.total === 'number', 'meta.total is missing');
  });
});

await check('invalid filters return a structured 400', async () => {
  await expectJson('/api/v1/events?bbox=141,-11,95,6', 400, (body, response) => {
    assert(body.error?.code === 'request_failed', 'unexpected error code');
    assert(Boolean(body.error?.requestId), 'error response is missing a request id');
    assert(Boolean(response.headers.get('x-request-id')), 'response is missing x-request-id');
  });
});

await check('unknown API routes return JSON 404', async () => {
  await expectJson('/api/v1/not-a-route', 404, (body) => {
    assert(body.error?.code === 'not_found', 'unexpected error code');
  });
});

await check('the API is read-only', async () => {
  const { response } = await fetchText('/api/v1/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });

  assert(
    response.status === 404 || response.status === 405,
    `write route exists: ${response.status}`,
  );
});

await check('request ids are echoed', async () => {
  const { response } = await fetchText('/api/v1/events?limit=1', {
    headers: { 'x-request-id': requestId },
  });
  assert(response.headers.get('x-request-id') === requestId, 'request id was not echoed');
});

await check('security headers are present at the edge', async () => {
  const { response } = await fetchText('/');
  const headers = {
    'x-content-type-options': response.headers.get('x-content-type-options'),
    'x-frame-options': response.headers.get('x-frame-options'),
    'referrer-policy': response.headers.get('referrer-policy'),
    'permissions-policy': response.headers.get('permissions-policy'),
  };

  for (const [name, value] of Object.entries(headers)) {
    assert(Boolean(value), `${name} is missing`);
  }
  assert(headers['x-content-type-options'] === 'nosniff', 'unexpected nosniff value');
});

await check('gateway compresses HTML responses', async () => {
  const { response } = await fetchText('/', {
    headers: { 'accept-encoding': 'gzip' },
  });
  assert(response.status === 200, `expected 200, received ${response.status}`);
  assert(response.headers.get('content-encoding') === 'gzip', 'HTML response was not gzip encoded');
});

await check('map and analytics pages render', async () => {
  const home = await fetchText('/');
  const analytics = await fetchText('/analytics');

  assert(home.response.status === 200, `map page returned ${home.response.status}`);
  assert(home.text.includes('DisasterMap'), 'map page is missing the app name');
  assert(analytics.response.status === 200, `analytics page returned ${analytics.response.status}`);
});

await check('layer responses are cached at the edge', async () => {
  const first = await expectJson('/api/v1/layers/administrative-areas?limit=1', 200);
  const second = await expectJson('/api/v1/layers/administrative-areas?limit=1', 200);
  const firstStatus = first.response.headers.get('x-cache-status');
  const secondStatus = second.response.headers.get('x-cache-status');

  assert(Boolean(firstStatus), 'x-cache-status header is missing');
  assert(
    ['HIT', 'MISS', 'BYPASS', 'STALE', 'UPDATING'].includes(firstStatus),
    `unexpected cache status ${firstStatus}`,
  );
  assert(
    secondStatus === 'HIT' || secondStatus === 'UPDATING' || secondStatus === 'STALE',
    `second layer request was not cached (status ${secondStatus})`,
  );
});

console.log(`\n${checks - failures}/${checks} E2E checks passed`);

if (failures > 0) {
  process.exitCode = 1;
}

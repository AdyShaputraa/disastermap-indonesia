import { copyFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const source = require.resolve('maplibre-gl/dist/maplibre-gl-worker.mjs');
const target = resolve(here, '../public/maplibre/maplibre-gl-worker.mjs');

await mkdir(dirname(target), { recursive: true });
await copyFile(source, target);

console.log(`[disastermap-web] copied MapLibre worker to ${target}`);

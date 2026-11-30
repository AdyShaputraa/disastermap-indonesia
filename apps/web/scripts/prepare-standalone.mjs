import { cpSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const standaloneDirectory = resolve(appDirectory, '.next/standalone/apps/web');

if (!existsSync(standaloneDirectory)) {
  throw new Error(`Standalone build not found at ${standaloneDirectory}. Run next build first.`);
}

cpSync(resolve(appDirectory, '.next/static'), resolve(standaloneDirectory, '.next/static'), {
  recursive: true,
});
cpSync(resolve(appDirectory, 'public'), resolve(standaloneDirectory, 'public'), {
  recursive: true,
});

console.info('Copied static assets and public files into the standalone output.');

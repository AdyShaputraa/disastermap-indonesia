import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';

const packageDirectory = dirname(fileURLToPath(import.meta.url));

// Prisma CLI runs from the package directory. The workspace keeps its local
// environment file at the repository root.
config({
  path: resolve(packageDirectory, '../../.env'),
  override: false,
  quiet: true,
});

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL,
  },
});

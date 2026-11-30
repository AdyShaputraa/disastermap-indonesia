import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { config } from 'dotenv';

export function findWorkspaceRoot(startDirectory = process.cwd()): string {
  let current = resolve(startDirectory);

  while (true) {
    if (existsSync(resolve(current, 'pnpm-workspace.yaml'))) {
      return current;
    }

    const parent = dirname(current);
    if (parent === current) {
      return resolve(startDirectory);
    }
    current = parent;
  }
}

export interface LoadEnvFileOptions {
  cwd?: string;
  path?: string;
}

export function loadEnvFile(options: LoadEnvFileOptions = {}): string | undefined {
  const file = options.path ?? resolve(findWorkspaceRoot(options.cwd ?? process.cwd()), '.env');
  const result = config({ path: file, override: false, quiet: true });

  return result.error ? undefined : file;
}

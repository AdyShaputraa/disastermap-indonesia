import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import { PrismaClient } from './generated/prisma/client.js';

export function createPrismaClient(pool: Pool): PrismaClient {
  return new PrismaClient({
    adapter: new PrismaPg(pool),
  });
}

export async function closePrismaClient(client: PrismaClient): Promise<void> {
  await client.$disconnect();
}

export type { PrismaClient };

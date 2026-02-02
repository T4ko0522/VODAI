import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "@/generated/prisma/client";
import "server-only";

import "dotenv/config";

export const runtime = "nodejs";

export const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  }),
});

export const prismaDateNow = async () =>
  (await prisma.$queryRaw<{ now: Date }>`SELECT NOW() AS now`).now;

import { PrismaClient, Prisma } from "@prisma/client";

export * from "@prisma/client";

const globalForPrisma = globalThis as unknown as { __twiggyPrisma?: PrismaClient };

export function getPrisma(): PrismaClient {
  if (!globalForPrisma.__twiggyPrisma) {
    globalForPrisma.__twiggyPrisma = new PrismaClient({
      log: process.env.PRISMA_LOG === "true" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.__twiggyPrisma;
}

/** Lazy proxy so importing this module never touches the environment too early. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getPrisma();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export type DbClient = PrismaClient | Prisma.TransactionClient;

export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.__twiggyPrisma) {
    await globalForPrisma.__twiggyPrisma.$disconnect();
    globalForPrisma.__twiggyPrisma = undefined;
  }
}

export async function checkDatabase(): Promise<boolean> {
  try {
    await getPrisma().$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}

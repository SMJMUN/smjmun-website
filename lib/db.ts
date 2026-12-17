import dns from "node:dns";
import net from "node:net";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool, type PoolClient, type PoolConfig } from "pg";

/**
 * Singleton Prisma Client for Next.js (Prisma 7 + pg driver adapter).
 *
 * In development, Next.js hot-reloads modules on every change which would
 * create a new PrismaClient instance each time — exhausting database
 * connections. The globalThis pattern ensures only one client exists.
 *
 * Usage:
 *   import { db } from "@/lib/db";
 *   const registrations = await db.registration.findMany();
 */

// Bump when the pool/client configuration changes so dev hot-reload picks it up.
const CLIENT_VERSION = 6;

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaVersion: number | undefined;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Errors that mean "credentials/database are wrong" — retrying will not help. */
function isPermanentConnectError(error: unknown) {
  const code = (error as { code?: string })?.code;
  return code === "28P01" || code === "28000" || code === "3D000"; // auth failed / no such database
}

/**
 * pg Pool that retries *establishing* a connection with backoff.
 *
 * Serverless Postgres (Neon) suspends after inactivity; the first connection
 * while it wakes up can fail. Retrying the connect step is always safe —
 * no query has been sent yet — so users never see a random 500 for it.
 */
class ResilientPool extends Pool {
  constructor(config: PoolConfig) {
    super(config);
  }

  private async connectWithRetry(): Promise<PoolClient> {
    let last: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await super.connect();
      } catch (error) {
        last = error;
        if (isPermanentConnectError(error)) throw error;
        await sleep(300 * 2 ** attempt); // 0.3s, 0.6s, 1.2s, 2.4s
      }
    }
    throw last;
  }

  // pg calls connect() both promise-style and callback-style (pool.query uses callbacks).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override connect(callback?: any): any {
    const pending = this.connectWithRetry();
    if (typeof callback === "function") {
      pending.then(
        (client) => callback(undefined, client, (err?: Error) => client.release(err)),
        (err) => callback(err)
      );
      return undefined;
    }
    return pending;
  }
}

const fallbackResolver = new dns.Resolver();
fallbackResolver.setServers(["1.1.1.1", "8.8.8.8"]);
const fallbackDnsCache = new Map<string, { addresses: string[]; expiresAt: number }>();

/**
 * Custom lookup that uses OS DNS first and falls back to public resolvers
 * (1.1.1.1 / 8.8.8.8) when the local/ISP DNS refuses to resolve the host.
 */
function fallbackLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (
    err: NodeJS.ErrnoException | null,
    address: string | dns.LookupAddress[],
    family?: number
  ) => void
) {
  const opts = typeof options === "function" ? {} : options;
  const cb = typeof options === "function" ? (options as unknown as typeof callback) : callback;

  const reply = (addresses: string[]) => {
    if (opts.all) {
      cb(null, addresses.map((address) => ({ address, family: 4 })));
    } else {
      cb(null, addresses[0], 4);
    }
  };

  dns.lookup(hostname, opts, (err, address, family) => {
    if (!err) {
      cb(null, address, family);
      return;
    }
    if (net.isIP(hostname) !== 0) {
      cb(err, "");
      return;
    }

    const cached = fallbackDnsCache.get(hostname);
    if (cached && cached.expiresAt > Date.now()) {
      reply(cached.addresses);
      return;
    }

    fallbackResolver.resolve4(hostname, (resolveErr, addresses) => {
      if (resolveErr || !addresses?.length) {
        cb(err, "");
        return;
      }
      fallbackDnsCache.set(hostname, { addresses, expiresAt: Date.now() + 60_000 });
      reply(addresses);
    });
  });
}

class FallbackDnsSocket extends net.Socket {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  override connect(portOrOptions: any, hostOrCb?: any, cb?: any): this {
    if (typeof portOrOptions === "number" && typeof hostOrCb === "string") {
      return super.connect(
        {
          port: portOrOptions,
          host: hostOrCb,
          lookup: fallbackLookup as unknown as net.LookupFunction,
        },
        cb
      );
    }
    return super.connect(portOrOptions, hostOrCb, cb);
  }
}

function createPrismaClient(): PrismaClient {
  const pool = new ResilientPool({
    connectionString: process.env.DATABASE_URL,
    stream: () => new FallbackDnsSocket(),
    max: 20, // the live view runs ~16 queries in parallel
    // Opening a TLS connection to a remote database costs several round
    // trips (~3 s from India to us-east-1). Keep warm connections around
    // instead of the pg default of closing them after 10 s idle.
    idleTimeoutMillis: 5 * 60 * 1000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
  });
  const adapter = new PrismaPg(pool);

  return new PrismaClient({
    adapter,
    // Prisma's default 5 s transaction timeout is too tight at ~300 ms per
    // round trip to a remote database; uploads and multi-step writes failed.
    transactionOptions: { maxWait: 15_000, timeout: 20_000 },
    // Printing every SQL query slows dev noticeably; opt in with PRISMA_LOG_QUERIES=true.
    log:
      process.env.NODE_ENV === "development" && process.env.PRISMA_LOG_QUERIES === "true"
        ? ["query", "error", "warn"]
        : ["error", "warn"],
  });
}

export const db: PrismaClient =
  globalForPrisma.prisma && globalForPrisma.prismaVersion === CLIENT_VERSION
    ? globalForPrisma.prisma
    : createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
  globalForPrisma.prismaVersion = CLIENT_VERSION;
}

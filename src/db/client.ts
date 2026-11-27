import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof createDb>["db"];
export type Sql = ReturnType<typeof createDb>["client"];

/**
 * One client per request, which is the pattern Cloudflare recommends with
 * Hyperdrive: Hyperdrive owns the real pool, so the Worker should not keep a
 * long lived client between requests.
 */
export function createDb(connectionString: string) {
  const client = postgres(connectionString, { max: 5, fetch_types: false });
  return { client, db: drizzle(client, { schema }) };
}

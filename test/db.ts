import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import * as schema from "../src/db/schema.ts";

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://reading:reading@localhost:5433/reading_list_test";

const client = postgres(TEST_DATABASE_URL, { max: 5, fetch_types: false });
export const db = drizzle(client, { schema });

export async function setupDatabase() {
  await migrate(db, { migrationsFolder: "./drizzle" });
}

export async function resetDatabase() {
  await client`truncate table reading_items, users restart identity cascade`;
}

export async function createUser(email: string): Promise<string> {
  const [row] = await db.insert(schema.users).values({ email }).returning({ id: schema.users.id });
  return row!.id;
}

export async function closeDatabase() {
  await client.end();
}

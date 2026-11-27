import postgres from "postgres";
import { databaseUrl } from "./env.ts";

const client = postgres(databaseUrl(), { max: 1 });

try {
  await client`drop schema public cascade`;
  await client`create schema public`;
  console.log("schema dropped and recreated, run `bun run db:migrate` next");
} finally {
  await client.end();
}

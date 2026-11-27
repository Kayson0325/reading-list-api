import postgres from "postgres";
import { databaseUrl } from "./env.ts";

const client = postgres(databaseUrl(), { max: 1 });

const users = [
  { email: "ada@example.com" },
  { email: "grace@example.com" },
];

try {
  for (const user of users) {
    const [row] = await client`
      insert into users (email) values (${user.email})
      on conflict (email) do update set email = excluded.email
      returning id, email
    `;
    if (!row) throw new Error(`user ${user.email} was not returned by the upsert`);
    console.log(row.id, row.email);
  }
} finally {
  await client.end();
}

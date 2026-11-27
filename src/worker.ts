import { createApp } from "./app.ts";
import { createDb } from "./db/client.ts";

export interface Env {
  HYPERDRIVE: { connectionString: string };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { client, db } = createDb(env.HYPERDRIVE.connectionString);

    try {
      return await createApp(db).fetch(request);
    } finally {
      // Hyperdrive owns the pool, so the per-request client is closed here.
      await client.end({ timeout: 1 }).catch(() => {});
    }
  },
};

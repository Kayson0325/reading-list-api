import { Hono } from "hono";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";

import type { Db } from "./db/client.ts";
import { readingItems, users } from "./db/schema.ts";

const CreateItemSchema = z.object({
  url: z.url(),
  title: z.string().trim().min(1).max(500),
});

const UpdateItemSchema = z.object({
  is_read: z.boolean(),
});

const IdSchema = z.uuid();

const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";

type ErrorBody = { error: { code: string; message: string } };

function fail(code: string, message: string, status: 400 | 401 | 404 | 409) {
  const body: ErrorBody = { error: { code, message } };
  return Response.json(body, { status });
}

function validationFailed(issues: unknown) {
  return Response.json(
    { error: { code: "invalid_request", message: "Request validation failed", issues } },
    { status: 400 }
  );
}

/**
 * Drizzle wraps driver errors in DrizzleQueryError, so the Postgres error code
 * (SQLSTATE) sits on the cause chain, not on the top level error.
 */
function pgErrorCode(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (typeof current === "object" && current !== null && "code" in current) {
      const code = (current as { code?: unknown }).code;
      if (typeof code === "string") return code;
    }
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * The whole API lives in one factory so tests can pass their own database and
 * there is no module level connection.
 */
export function createApp(db: Db) {
  const app = new Hono();

  const requireUserId = (header: string | undefined) => {
    const parsed = IdSchema.safeParse(header);
    return parsed.success ? parsed.data : null;
  };

  const userExists = async (userId: string) => {
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.id, userId)).limit(1);
    return rows.length > 0;
  };

  app.get("/health", (c) => c.json({ ok: true }));

  app.get("/api/items", async (c) => {
    const userId = requireUserId(c.req.header("x-user-id"));
    if (!userId) return fail("missing_user", "Send a valid uuid in the x-user-id header", 401);

    const items = await db
      .select()
      .from(readingItems)
      .where(eq(readingItems.userId, userId))
      .orderBy(desc(readingItems.createdAt), desc(readingItems.id));

    return c.json({ items });
  });

  app.post("/api/items", async (c) => {
    const userId = requireUserId(c.req.header("x-user-id"));
    if (!userId) return fail("missing_user", "Send a valid uuid in the x-user-id header", 401);

    const json = await c.req.json().catch(() => null);
    const parsed = CreateItemSchema.safeParse(json);
    if (!parsed.success) return validationFailed(parsed.error.issues);

    if (!(await userExists(userId))) {
      return fail("user_not_found", "No user with that id", 404);
    }

    try {
      const [created] = await db
        .insert(readingItems)
        .values({ userId, url: parsed.data.url, title: parsed.data.title })
        .returning();

      return c.json({ item: created }, 201);
    } catch (error) {
      const code = pgErrorCode(error);
      if (code === UNIQUE_VIOLATION) {
        return fail("duplicate_url", "This url is already in your reading list", 409);
      }
      if (code === FOREIGN_KEY_VIOLATION) {
        return fail("user_not_found", "No user with that id", 404);
      }
      throw error;
    }
  });

  app.patch("/api/items/:id", async (c) => {
    const userId = requireUserId(c.req.header("x-user-id"));
    if (!userId) return fail("missing_user", "Send a valid uuid in the x-user-id header", 401);

    const id = IdSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail("invalid_id", "Item id must be a uuid", 400);

    const json = await c.req.json().catch(() => null);
    const parsed = UpdateItemSchema.safeParse(json);
    if (!parsed.success) return validationFailed(parsed.error.issues);

    const [updated] = await db
      .update(readingItems)
      .set({ isRead: parsed.data.is_read })
      .where(and(eq(readingItems.id, id.data), eq(readingItems.userId, userId)))
      .returning();

    if (!updated) return fail("item_not_found", "No item with that id in your list", 404);
    return c.json({ item: updated });
  });

  app.delete("/api/items/:id", async (c) => {
    const userId = requireUserId(c.req.header("x-user-id"));
    if (!userId) return fail("missing_user", "Send a valid uuid in the x-user-id header", 401);

    const id = IdSchema.safeParse(c.req.param("id"));
    if (!id.success) return fail("invalid_id", "Item id must be a uuid", 400);

    const [deleted] = await db
      .delete(readingItems)
      .where(and(eq(readingItems.id, id.data), eq(readingItems.userId, userId)))
      .returning({ id: readingItems.id });

    if (!deleted) return fail("item_not_found", "No item with that id in your list", 404);
    return c.body(null, 204);
  });

  app.notFound((c) => fail("not_found", `No route for ${c.req.method} ${c.req.path}`, 404));

  app.onError((error, c) => {
    console.error("unhandled", error);
    return Response.json(
      { error: { code: "internal_error", message: "Something went wrong" } },
      { status: 500 }
    );
  });

  return app;
}

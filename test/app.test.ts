import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { createApp } from "../src/app.ts";
import { closeDatabase, createUser, db, resetDatabase, setupDatabase } from "./db.ts";

const app = createApp(db);

let ada: string;
let grace: string;

const call = (path: string, init: RequestInit & { userId?: string } = {}) => {
  const headers = new Headers(init.headers);
  if (init.userId) headers.set("x-user-id", init.userId);
  if (init.body) headers.set("content-type", "application/json");
  return app.request(path, { ...init, headers });
};

const addItem = async (userId: string, url: string, title = "A title") => {
  const res = await call("/api/items", { method: "POST", userId, body: JSON.stringify({ url, title }) });
  return { res, body: (await res.json()) as any };
};

beforeAll(async () => {
  await setupDatabase();
});

beforeEach(async () => {
  await resetDatabase();
  ada = await createUser("ada@example.com");
  grace = await createUser("grace@example.com");
});

afterAll(async () => {
  await closeDatabase();
});

describe("POST /api/items", () => {
  test("creates an item and returns 201", async () => {
    const { res, body } = await addItem(ada, "https://example.com/a", "First");
    expect(res.status).toBe(201);
    expect(body.item).toMatchObject({ userId: ada, url: "https://example.com/a", title: "First", isRead: false });
    expect(body.item.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(typeof body.item.createdAt).toBe("string");
  });

  test("returns 409 for the same url from the same user", async () => {
    await addItem(ada, "https://example.com/a");
    const { res, body } = await addItem(ada, "https://example.com/a", "Again");
    expect(res.status).toBe(409);
    expect(body.error.code).toBe("duplicate_url");
  });

  test("allows the same url for a different user", async () => {
    await addItem(ada, "https://example.com/a");
    const { res } = await addItem(grace, "https://example.com/a");
    expect(res.status).toBe(201);
  });

  test("returns 400 for an invalid url", async () => {
    const res = await call("/api/items", {
      method: "POST",
      userId: ada,
      body: JSON.stringify({ url: "not-a-url", title: "x" }),
    });
    const body = (await res.json()) as any;
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("invalid_request");
    expect(body.error.issues[0].path).toEqual(["url"]);
  });

  test("returns 400 for an empty title", async () => {
    const res = await call("/api/items", {
      method: "POST",
      userId: ada,
      body: JSON.stringify({ url: "https://example.com/a", title: "  " }),
    });
    expect(res.status).toBe(400);
  });

  test("returns 401 without the user header", async () => {
    const res = await call("/api/items", { method: "POST", body: JSON.stringify({ url: "https://example.com/a", title: "x" }) });
    expect(res.status).toBe(401);
  });

  test("returns 404 for an unknown user", async () => {
    const { res } = await addItem("00000000-0000-4000-8000-000000000000", "https://example.com/a");
    expect(res.status).toBe(404);
  });
});

describe("GET /api/items", () => {
  test("lists only the caller's items, newest first", async () => {
    await addItem(ada, "https://example.com/one", "One");
    await Bun.sleep(10);
    await addItem(ada, "https://example.com/two", "Two");
    await addItem(grace, "https://example.com/other", "Other");

    const res = await call("/api/items", { userId: ada });
    const body = (await res.json()) as any;

    expect(res.status).toBe(200);
    expect(body.items.map((item: any) => item.title)).toEqual(["Two", "One"]);
  });

  test("returns an empty list for a user with no items", async () => {
    const res = await call("/api/items", { userId: grace });
    const body = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(body.items).toEqual([]);
  });
});

describe("PATCH /api/items/:id", () => {
  test("marks an item as read", async () => {
    const { body } = await addItem(ada, "https://example.com/a");
    const res = await call(`/api/items/${body.item.id}`, {
      method: "PATCH",
      userId: ada,
      body: JSON.stringify({ is_read: true }),
    });
    const updated = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(updated.item.isRead).toBe(true);
  });

  test("marks an item as unread again", async () => {
    const { body } = await addItem(ada, "https://example.com/a");
    await call(`/api/items/${body.item.id}`, { method: "PATCH", userId: ada, body: JSON.stringify({ is_read: true }) });
    const res = await call(`/api/items/${body.item.id}`, { method: "PATCH", userId: ada, body: JSON.stringify({ is_read: false }) });
    const updated = (await res.json()) as any;
    expect(updated.item.isRead).toBe(false);
  });

  test("returns 404 for another user's item", async () => {
    const { body } = await addItem(ada, "https://example.com/a");
    const res = await call(`/api/items/${body.item.id}`, {
      method: "PATCH",
      userId: grace,
      body: JSON.stringify({ is_read: true }),
    });
    expect(res.status).toBe(404);
  });

  test("returns 400 when is_read is missing", async () => {
    const { body } = await addItem(ada, "https://example.com/a");
    const res = await call(`/api/items/${body.item.id}`, { method: "PATCH", userId: ada, body: JSON.stringify({}) });
    expect(res.status).toBe(400);
  });

  test("returns 400 for a malformed id", async () => {
    const res = await call("/api/items/not-a-uuid", { method: "PATCH", userId: ada, body: JSON.stringify({ is_read: true }) });
    expect(res.status).toBe(400);
  });

  test("returns 404 for an id that does not exist", async () => {
    const res = await call("/api/items/11111111-1111-4111-8111-111111111111", {
      method: "PATCH",
      userId: ada,
      body: JSON.stringify({ is_read: true }),
    });
    expect(res.status).toBe(404);
  });
});

describe("DELETE /api/items/:id", () => {
  test("deletes the caller's item and returns 204", async () => {
    const { body } = await addItem(ada, "https://example.com/a");
    const res = await call(`/api/items/${body.item.id}`, { method: "DELETE", userId: ada });
    expect(res.status).toBe(204);

    const list = await call("/api/items", { userId: ada });
    expect(((await list.json()) as any).items).toEqual([]);
  });

  test("returns 404 for another user's item and keeps it", async () => {
    const { body } = await addItem(ada, "https://example.com/a");
    const res = await call(`/api/items/${body.item.id}`, { method: "DELETE", userId: grace });
    expect(res.status).toBe(404);

    const list = await call("/api/items", { userId: ada });
    expect(((await list.json()) as any).items).toHaveLength(1);
  });

  test("returns 404 on the second delete", async () => {
    const { body } = await addItem(ada, "https://example.com/a");
    await call(`/api/items/${body.item.id}`, { method: "DELETE", userId: ada });
    const res = await call(`/api/items/${body.item.id}`, { method: "DELETE", userId: ada });
    expect(res.status).toBe(404);
  });
});

describe("unknown routes", () => {
  test("returns a structured 404", async () => {
    const res = await call("/api/nope", { userId: ada });
    const body = (await res.json()) as any;
    expect(res.status).toBe(404);
    expect(body.error.code).toBe("not_found");
  });
});

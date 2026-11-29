import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";

export function mediaType(c: Context): string {
  return (c.req.header("content-type") ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
}

// A cross-site HTML form can only send form or text/plain bodies, so requiring JSON also blocks those posts.
export const requireJson = createMiddleware(async (c, next) => {
  if (mediaType(c) !== "application/json")
    return c.json(
      { error: "Send JSON with content-type application/json." },
      415,
    );
  await next();
});

// The parser's message can quote a patient name and the path holds the link token, so neither is logged.
export async function readBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    console.warn(`${c.req.method} ${routePath(c)}: body is not valid JSON`);
    return undefined;
  }
}

export function limitBody(maxSize: number, error = "Body is too large.") {
  return bodyLimit({ maxSize, onError: (c) => c.json({ error }, 413) });
}

export const jsonLimit = limitBody(4 * 1024);

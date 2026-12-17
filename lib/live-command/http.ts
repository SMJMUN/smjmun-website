import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { ZodError, type ZodType } from "zod";

/**
 * Error type for SMJMUN Live Command API handlers. Thrown anywhere inside a
 * handler wrapped by `route()`; converted to a JSON error response.
 */
export class LcError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string
  ) {
    super(message);
  }
}

export const unauthorized = () =>
  new LcError(401, "Please sign in to continue.", "UNAUTHENTICATED");
export const forbidden = (msg = "You do not have access to this resource.") =>
  new LcError(403, msg, "FORBIDDEN");
export const notFound = (what = "Resource") =>
  new LcError(404, `${what} not found.`, "NOT_FOUND");
export const badRequest = (msg: string) => new LcError(400, msg, "BAD_REQUEST");
export const conflict = (msg: string) => new LcError(409, msg, "CONFLICT");

/**
 * Basic CSRF defence for cookie-authenticated mutations: when the browser
 * sends an Origin header it must match the request host.
 */
function assertSameOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin) return; // non-browser clients
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    if (host && new URL(origin).host !== host) {
      throw forbidden("Cross-origin request rejected.");
    }
  } catch (e) {
    if (e instanceof LcError) throw e;
    throw forbidden("Cross-origin request rejected.");
  }
}

type Handler<C> = (request: Request, ctx: C) => Promise<Response | unknown>;

/** Wrap a route handler with origin checks + uniform error handling. */
export function route<C>(handler: Handler<C>) {
  return async (request: Request, ctx: C): Promise<Response> => {
    try {
      assertSameOrigin(request);
      const result = await handler(request, ctx);
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      return toErrorResponse(error);
    }
  };
}

export function toErrorResponse(error: unknown): Response {
  if (error instanceof LcError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    const path = issue?.path?.join(".");
    return NextResponse.json(
      {
        error: issue
          ? `${path ? `${path}: ` : ""}${issue.message}`
          : "Invalid input.",
        code: "VALIDATION",
      },
      { status: 400 }
    );
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      return NextResponse.json(
        { error: "This record conflicts with an existing one.", code: "CONFLICT" },
        { status: 409 }
      );
    }
    if (error.code === "P2025") {
      return NextResponse.json(
        { error: "Record not found.", code: "NOT_FOUND" },
        { status: 404 }
      );
    }
  }
  console.error("[live-command]", error);
  return NextResponse.json(
    { error: "An unexpected error occurred.", code: "INTERNAL" },
    { status: 500 }
  );
}

/** Parse and validate a JSON body. */
export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw badRequest("Invalid JSON body.");
  }
  return schema.parse(body);
}

export function isUniqueViolation(error: unknown, field?: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== "P2002") return false;
  if (!field) return true;
  const target = (error.meta as { target?: unknown } | undefined)?.target;
  const text = JSON.stringify(target ?? error.meta ?? "") + error.message;
  return text.includes(field);
}

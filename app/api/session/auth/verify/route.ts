import { NextResponse } from "next/server";
import { z } from "zod";
import {
  SESSION_COOKIE,
  sessionCookieOptions,
  verifyLoginCode,
} from "@/lib/live-command/auth";
import { parseBody, route } from "@/lib/live-command/http";

const schema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

export const POST = route(async (request) => {
  const { email, code } = await parseBody(request, schema);
  const { user, token, expiresAt } = await verifyLoginCode(
    email,
    code,
    request.headers.get("user-agent")
  );
  const res = NextResponse.json({ ok: true, user: { email: user.email } });
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return res;
});

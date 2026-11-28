/**
 * HTTP helpers for Courses API handlers. Same pattern (and the same error
 * class) as Live Command, so errors render identically everywhere.
 */
export {
  LcError as CourseError,
  route,
  parseBody,
  toErrorResponse,
  isUniqueViolation,
  badRequest,
  conflict,
  forbidden,
  notFound,
} from "@/lib/live-command/http";

import { LcError } from "@/lib/live-command/http";

export const learnerUnauthorized = () =>
  new LcError(401, "Please sign in to continue.", "UNAUTHENTICATED");

export const tooMany = (msg = "Too many requests. Please slow down.") =>
  new LcError(429, msg, "RATE_LIMITED");

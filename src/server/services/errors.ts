import type { z } from "zod";

export type ServiceErrorCode = "invalid" | "not_found" | "forbidden" | "conflict";

/** A problem the caller can act on. The message is shown to the user as it is. */
export class ServiceError extends Error {
  constructor(
    readonly code: ServiceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}

export function invalid(message: string): ServiceError {
  return new ServiceError("invalid", message);
}

export function notFound(message: string): ServiceError {
  return new ServiceError("not_found", message);
}

export function conflict(message: string): ServiceError {
  return new ServiceError("conflict", message);
}

export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw invalid(parsed.error.issues[0].message);
  return parsed.data;
}

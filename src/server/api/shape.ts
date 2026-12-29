// What an input looks like, short: every tool's schema goes into each chat, so what it says without need is left out.
// The operations check their input themselves, with everything in it.
import { z } from "zod";

export type Json = Record<string, unknown>;

/** Says nothing: unknown fields and ids of 0 are refused with a reason, no text is empty, and no number is as large as this. */
const isIdle = (key: string, value: unknown, { type }: Json) =>
  key === "$schema" ||
  (key === "additionalProperties" && value === false) ||
  (key === "maximum" && value === Number.MAX_SAFE_INTEGER) ||
  (key === "minimum" && value === Number.MIN_SAFE_INTEGER) ||
  (key === "exclusiveMinimum" && value === 0 && type === "integer") ||
  (key === "minLength" && value === 1);

/** Every schema in one, itself first. A field may be called like a keyword, so names are never taken for one. */
export function mapSchema(schema: unknown, change: (one: Json) => Json): unknown {
  if (Array.isArray(schema)) return schema.map((one) => mapSchema(one, change));
  if (schema === null || typeof schema !== "object") return schema;
  return Object.fromEntries(
    Object.entries(change(schema as Json)).map(([key, value]) => {
      if (key === "default" || key === "enum" || key === "const") return [key, value];
      if (key === "properties" || key === "$defs") return [key, Object.fromEntries(Object.entries(value as Json).map(([name, one]) => [name, mapSchema(one, change)]))];
      return [key, mapSchema(value, change)];
    }),
  );
}

function slim(schema: Json): Json {
  const { anyOf, ...rest } = schema;
  // "This or null", in one line.
  if (Array.isArray(anyOf) && anyOf.length === 2 && anyOf[1].type === "null" && typeof anyOf[0].type === "string" && !anyOf[0].enum) return slim({ ...anyOf[0], ...rest, type: [anyOf[0].type, "null"] });
  return Object.fromEntries(Object.entries(schema).filter(([key, value]) => !isIdle(key, value, schema)));
}

export const shapeOf = (schema: z.ZodType): Json => mapSchema(z.toJSONSchema(schema, { io: "input" }), slim) as Json;

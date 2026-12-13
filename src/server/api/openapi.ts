import { z } from "zod";
import { operations, type Operation } from "./operations";

const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

function jsonSchema(schema: z.ZodType, io: "input" | "output") {
  const result = z.toJSONSchema(schema, { io });
  delete result.$schema;
  return result;
}

function json(schema: object) {
  return { content: { "application/json": { schema } } };
}

function describeOperation(operation: Operation) {
  const { properties = {}, required = [], ...rest } = jsonSchema(operation.input, "input");
  const inPath = [...operation.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const others = Object.keys(properties).filter((name) => !inPath.includes(name));
  const inQuery = operation.method === "GET" || operation.method === "DELETE" ? others : [];
  const inBody = others.filter((name) => !inQuery.includes(name));
  const bodyRequired = required.filter((name) => inBody.includes(name));

  return {
    operationId: operation.name,
    summary: operation.title,
    description: `${operation.description}\n\nNeeds a ${operation.scope === "write" ? "read and write" : "read"} token.`,
    parameters: [
      ...inPath.map((name) => ({ name, in: "path", required: true, schema: properties[name] })),
      ...inQuery.map((name) => ({ name, in: "query", required: required.includes(name), schema: properties[name] })),
    ],
    ...(inBody.length > 0 && {
      requestBody: {
        required: bodyRequired.length > 0,
        ...json({
          ...rest,
          properties: Object.fromEntries(inBody.map((name) => [name, properties[name]])),
          ...(bodyRequired.length > 0 && { required: bodyRequired }),
        }),
      },
    }),
    responses: {
      200: { description: "Success", ...json(jsonSchema(operation.output, "output")) },
      default: { description: "Error", ...json({ $ref: "#/components/schemas/Error" }) },
    },
  };
}

export function openApiDocument() {
  const paths: Record<string, Record<string, object>> = {};
  for (const operation of operations) {
    (paths[operation.path] ??= {})[operation.method.toLowerCase()] = describeOperation(operation);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Habit API",
      version: "1",
      description: "Habits and tasks. Dates and times are in Europe/Dublin.",
    },
    servers: [{ url: "/api/v1" }],
    security: [{ bearer: [] }],
    paths,
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", description: "A token from Settings → Integrations." } },
      schemas: { Error: jsonSchema(errorSchema, "output") },
    },
  };
}

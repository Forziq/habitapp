// How the operations look to an app that uses Claude's tools. All of it goes into each chat, so it's kept short.
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { operations, type Operation } from "./operations";
import { mapSchema, shapeOf, type Json } from "./shape";

/** Left out where the protocol takes it for granted. */
function hints({ scope, destructive, idempotent }: Operation): Tool["annotations"] {
  if (scope === "read") return { readOnlyHint: true, openWorldHint: false };
  return { destructiveHint: destructive ?? false, ...(idempotent && { idempotentHint: true }), openWorldHint: false };
}

/** A few words are quicker to repeat than to look up. */
const SHORT = 25;

function descriptionsIn(schema: Json): Set<string> {
  const found = new Set<string>();
  mapSchema(schema, (one) => {
    if (typeof one.description === "string") found.add(one.description);
    return one;
  });
  return found;
}

/** The tool that changes something has the fields of the one that adds it. Only one of them explains them. */
function withoutRepeats(schema: Json, explained: Json): Json {
  const said = descriptionsIn(explained);
  return mapSchema(schema, ({ description, ...one }) => (typeof description === "string" && !(description.length > SHORT && said.has(description)) ? { ...one, description } : one)) as Json;
}

function toolOf(operation: Operation): Tool {
  const { name, title, description, fieldsAs } = operation;
  const own = shapeOf(operation.listed ?? operation.input);
  const twin = fieldsAs && operations.find((one) => one.name === fieldsAs);
  return {
    name,
    title,
    description: twin ? `${description} The fields are explained in ${twin.name}.` : description,
    inputSchema: (twin ? withoutRepeats(own, shapeOf(twin.listed ?? twin.input)) : own) as Tool["inputSchema"],
    annotations: hints(operation),
  };
}

let made: Map<Operation, Tool> | undefined;

/** The tools of these operations. They're always the same, so they're made once. */
export function toolsOf(allowed: Operation[]): Tool[] {
  const tools = (made ??= new Map(operations.map((operation) => [operation, toolOf(operation)])));
  return allowed.map((operation) => tools.get(operation)!);
}

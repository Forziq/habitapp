// One question to OpenRouter over fetch, answered as JSON that follows a schema. The model and
// the key come from the environment. Prompts and answers are never logged.
import { z } from "zod";
import { dollarsToMicros } from "@/lib/ai";
import { env } from "./env";
import { reportError } from "./report-error";
import { ServiceError } from "./services/errors";

const ANSWER_TIMEOUT_MS = 90_000;
const INFO_TIMEOUT_MS = 10_000;
const INFO_TTL_MS = 60 * 60_000;

export type Question = {
  /** Names the answer's schema. */
  name: string;
  /** Every field is required, and null where there is nothing: strict modes don't take optional ones or limits. */
  schema: z.ZodType;
  system: string;
  user: string;
  /** WebP. Only for a model that takes images. */
  images?: Buffer[];
  maxTokens: number;
};

/** json is null when the answer couldn't be used. It was paid for all the same. */
export type Answer = { json: unknown; costMicros: number };

type ModelInfo = { takesImages: boolean; reasons: boolean; promptPrice: number; answerPrice: number };

const price = z.coerce.number().catch(0);
const infoResponse = z.object({
  data: z.object({
    architecture: z.object({ input_modalities: z.array(z.string()) }),
    endpoints: z.array(z.object({ supported_parameters: z.array(z.string()).catch([]), pricing: z.object({ prompt: price, completion: price }) })),
  }),
});
const answerResponse = z.object({
  choices: z.array(z.object({ finish_reason: z.string().nullish(), message: z.object({ content: z.string().nullish() }) })).nullish(),
  usage: z.object({ cost: z.number().nonnegative().nullish(), prompt_tokens: z.number().catch(0), completion_tokens: z.number().catch(0) }).nullish(),
  error: z.object({ code: z.union([z.number(), z.string()]).nullish() }).nullish(),
});

const known = new Map<string, { info: ModelInfo; until: number }>();

/** What the model can do, from OpenRouter's public list. Unknown for now: treated as text only. */
export async function modelInfo(model: string): Promise<ModelInfo> {
  const cached = known.get(model);
  if (cached && cached.until > Date.now()) return cached.info;
  try {
    const response = await fetch(`${env.openRouterUrl}/models/${model}/endpoints`, { signal: AbortSignal.timeout(INFO_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`Model lookup failed: ${response.status}`);
    const { architecture, endpoints } = infoResponse.parse(await response.json()).data;
    const info = {
      takesImages: architecture.input_modalities.includes("image"),
      reasons: endpoints.some((endpoint) => endpoint.supported_parameters.includes("reasoning")),
      promptPrice: Math.max(0, ...endpoints.map((endpoint) => endpoint.pricing.prompt)),
      answerPrice: Math.max(0, ...endpoints.map((endpoint) => endpoint.pricing.completion)),
    };
    known.set(model, { info, until: Date.now() + INFO_TTL_MS });
    return info;
  } catch (error) {
    reportError("[openrouter] model lookup failed", error);
    return { takesImages: false, reasons: false, promptPrice: 0, answerPrice: 0 };
  }
}

const REFUSALS: Record<string, string> = {
  "401": "OpenRouter didn’t accept the key. Check it on the server.",
  "402": "OpenRouter is out of credit, or the key has reached its limit.",
  "403": "OpenRouter refused this request.",
  "404": "OpenRouter can’t run this model for this job. Pick another one on the server.",
  "408": "OpenRouter took too long. Try again.",
  "429": "OpenRouter is busy. Try again in a minute.",
};

function refused(code: number | string): ServiceError {
  reportError("[openrouter] refused", new Error(`OpenRouter answered ${code}`));
  return new ServiceError("conflict", REFUSALS[String(code)] ?? "OpenRouter didn’t answer. Try again.");
}

export async function askOpenRouter(key: string, model: string, { name, schema, system, user, images = [], maxTokens }: Question): Promise<Answer> {
  const info = await modelInfo(model);
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema);
  void _;
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`${env.openRouterUrl}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: system },
          {
            role: "user",
            content: [
              { type: "text", text: user },
              ...images.map((image) => ({ type: "image_url", image_url: { url: `data:image/webp;base64,${image.toString("base64")}` } })),
            ],
          },
        ],
        response_format: { type: "json_schema", json_schema: { name, strict: true, schema: jsonSchema } },
        max_tokens: maxTokens,
        ...(info.reasons && { reasoning: { effort: "low" } }),
        // Only companies that support the schema and don't keep what they're sent to train on.
        provider: { require_parameters: true, data_collection: "deny" },
      }),
    });
    body = await response.json().catch(() => null);
  } catch (error) {
    reportError("[openrouter] no answer", new Error(error instanceof Error ? error.name : "Unknown"));
    throw new ServiceError("conflict", "OpenRouter didn’t answer. Try again.");
  }
  if (!response.ok) throw refused(response.status);
  const answer = answerResponse.safeParse(body);
  if (!answer.success) throw refused("something unreadable");
  const { choices, usage, error } = answer.data;
  // An error with no usage was never charged.
  if (error && !usage) throw refused(error.code ?? "an error");

  const costMicros = usage ? dollarsToMicros(usage.cost ?? usage.prompt_tokens * info.promptPrice + usage.completion_tokens * info.answerPrice) : 0;
  const choice = choices?.[0];
  const cutOff = choice?.finish_reason === "length" || choice?.finish_reason === "error";
  return { json: cutOff ? null : readJson(choice?.message.content), costMicros };
}

function readJson(content: string | null | undefined): unknown {
  if (!content) return null;
  try {
    // A few models wrap it in a code block whatever they're asked.
    return JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
}

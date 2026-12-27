// Stands in for OpenRouter in every test: the real one is never called. In vitest it starts inside
// the test; the browser tests run it as a program: tsx tests/fake-openrouter.ts <port>
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";

export const VISION_MODEL = "fake/vision-1";
export const TEXT_MODEL = "fake/text-1";

type Part = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type Asked = {
  model: string;
  messages: [{ role: "system"; content: string }, { role: "user"; content: Part[] }];
  response_format: { json_schema: { name: string; strict: boolean; schema: Record<string, unknown> } };
  provider: object;
  reasoning?: object;
  max_tokens: number;
};
type Reply = { status?: number; body?: unknown; json?: unknown; content?: string; finish?: string; cost?: number };

const NO_FIELDS = { instrument: null, direction: null, entryPrice: null, stopPrice: null, targetPrice: null, size: null, setup: null };

/** What it answers unless a test says otherwise, by the name of the schema. */
export const ANSWERS: Record<string, object> = {
  steps: { steps: ["Open the document", "Write down three headings", "Fill in the first one"] },
  energy: { energy: "low" },
  place: { destination: "task", title: "Sort this note", list: null, dueDate: null, dueTime: null, priority: "none", brainKind: null },
  lesson: { text: "Wait for the candle to close before you enter.", note: "This entry came two minutes early." },
  idea: { steps: ["Start with one page", "Show it to someone"], tasks: ["Sketch the first page", "Write down who it is for"] },
  links: { links: [] },
  review: {
    wentWrong: "The entry came before the candle closed.",
    didWell: "The stop was where the idea was wrong.",
    nextTime: "Wait for the close, then enter.",
    headline: "A good stop on a late entry",
    couldntRead: null,
    tradeFields: { ...NO_FIELDS, entryAt: null, exitAt: null, exitPrice: null, pnl: null },
    planFields: { ...NO_FIELDS, priceAfter: null },
  },
  entries: {
    entries: [{ kind: "expense", amount: "3.80", currency: "EUR", date: "2026-12-21", note: "Coffee", list: null, category: "eating_out", profit: null }],
    readable: true,
  },
  tasks: {
    tasks: [
      { title: "Hand in the marketing essay", dueDate: "2027-01-15", dueTime: "17:00", priority: "high", list: "Work", notes: "2,000 words, Harvard referencing. Submit as a PDF.", energy: "high" },
      { title: "Book a slot with the tutor", dueDate: "2027-01-08", dueTime: null, priority: "none", list: null, notes: null, energy: "low" },
      { title: "Buy a graphing calculator", dueDate: null, dueTime: null, priority: "low", list: null, notes: null, energy: null },
    ],
  },
};

const COST = 0.0004;

async function bodyOf(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

export async function startFakeOpenRouter(port = 0) {
  const asked: Asked[] = [];
  const replies: Reply[] = [];
  const server = createServer(async (request, response) => {
    const send = (status: number, body: unknown) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
    if (request.method === "GET") {
      const sees = request.url!.includes(VISION_MODEL);
      const price = { prompt: "0.000001", completion: "0.000002" };
      return send(200, {
        data: { architecture: { input_modalities: sees ? ["text", "image"] : ["text"] }, endpoints: [{ supported_parameters: sees ? ["structured_outputs", "reasoning"] : ["structured_outputs"], pricing: price }] },
      });
    }
    if (request.headers.authorization !== "Bearer fake-key") return send(401, { error: { code: 401, message: "No auth" } });
    const question = JSON.parse(await bodyOf(request)) as Asked;
    asked.push(question);
    const reply = replies.shift() ?? {};
    if (reply.body !== undefined || reply.status) return send(reply.status ?? 200, reply.body ?? { error: { code: reply.status, message: "Refused" } });
    const content = reply.content ?? JSON.stringify(reply.json ?? ANSWERS[question.response_format.json_schema.name]);
    send(200, {
      choices: [{ finish_reason: reply.finish ?? "stop", message: { role: "assistant", content } }],
      usage: { cost: reply.cost ?? COST, prompt_tokens: 400, completion_tokens: 100 },
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "localhost", resolve));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    /** The questions so far. */
    asked,
    /** The next answer. Without one it's the usual one from ANSWERS. */
    reply: (next: Reply) => void replies.push(next),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void startFakeOpenRouter(Number(process.argv[2])).then(({ url }) => console.log(`Fake OpenRouter on ${url}`));
}

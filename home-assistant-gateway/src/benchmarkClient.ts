import { request } from "node:http";
import { z } from "zod";

export type BenchmarkOptions = { temperature: number; num_predict: number; reasoning_budget?: number };
export type BenchmarkBody = {
  model: string;
  messages: { role: string; content: string }[];
  stream: false;
  options: BenchmarkOptions;
  tools?: {
    type: "function";
    function: { name: string; description: string; parameters: Record<string, unknown> };
  }[];
};

const responseSchema = z.object({
  error: z.string().optional(),
  message: z.object({
    content: z.string().optional(),
    thinking: z.string().optional(),
    tool_calls: z.array(z.object({
      function: z.object({
        name: z.string(),
        arguments: z.union([z.record(z.unknown()), z.string()]),
      }).passthrough(),
    }).passthrough()).optional(),
  }).passthrough().optional(),
  done_reason: z.string().optional(),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
}).passthrough();

export class BenchmarkTimeoutError extends Error {
  constructor(milliseconds: number) {
    super(`Benchmark exceeded its ${milliseconds / 1000}-second deadline`);
    this.name = "BenchmarkTimeoutError";
  }
}

export function researchBenchmarkBody(model: string, question: string, options: BenchmarkOptions): BenchmarkBody {
  return { model, messages: [{ role: "user", content: question }], stream: false, options };
}

export async function runBenchmark(
  gatewayUrl: string,
  apiKey: string,
  body: BenchmarkBody,
  options: { timeoutMs?: number; signal?: AbortSignal } = {},
) {
  const started = performance.now();
  const response = await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const serialized = JSON.stringify(body);
    const req = request(`${gatewayUrl.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      signal: options.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(serialized),
      },
    }, res => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("error", reject);
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }));
    });
    const timeoutMs = options.timeoutMs;
    const timer = timeoutMs
      ? setTimeout(() => req.destroy(new BenchmarkTimeoutError(timeoutMs)), timeoutMs)
      : undefined;
    req.on("close", () => { if (timer) clearTimeout(timer); });
    req.on("error", reject);
    req.end(serialized);
  });
  const decoded = responseSchema.safeParse(JSON.parse(response.body) as unknown);
  if (!decoded.success) throw new Error(`Invalid gateway response (HTTP ${response.status}): ${decoded.error.message}`);
  const result = decoded.data;
  return {
    response: result,
    output: {
      model: body.model,
      parameters: body.options,
      status: response.status,
      wall_seconds: Math.round((performance.now() - started) / 1000),
      answer: result.message?.content ?? "",
      thinking: result.message?.thinking ?? "",
      error: result.error,
      done_reason: result.done_reason,
      prompt_eval_count: result.prompt_eval_count,
      eval_count: result.eval_count,
    },
  };
}

export function benchmarkJson(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(/[^\x20-\x7e\r\n]/g,
    character => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

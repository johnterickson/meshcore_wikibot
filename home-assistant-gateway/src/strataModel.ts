import { ToolCallRequestError, type ChatMessageInput, type Tool, type ToolCallRequest } from "@lmstudio/sdk";
import { z } from "zod";
import { getRefs, parseDef, zodToJsonSchema } from "zod-to-json-schema";
import type { ActionOptions, InferenceModel, PredictionOptions, ResearchPrediction } from "./inferenceModel.js";

const completionSchema = z.object({
  model: z.string(),
  choices: z.array(z.object({
    message: z.object({
      content: z.string().nullable().optional(),
      reasoning_content: z.string().nullable().optional(),
      reasoning: z.string().nullable().optional(),
      tool_calls: z.array(z.object({
        id: z.string().min(1),
        type: z.literal("function"),
        function: z.object({ name: z.string().min(1), arguments: z.string() }),
      })).optional(),
    }),
    finish_reason: z.enum(["stop", "length", "tool_calls"]),
  })).length(1),
  usage: z.object({
    prompt_tokens: z.number().nonnegative().optional(),
    completion_tokens: z.number().nonnegative().optional(),
  }).optional(),
});
const modelsSchema = z.object({ data: z.array(z.object({ id: z.string().min(1) })) });
type Completion = z.infer<typeof completionSchema>;
type OpenAiMessage = {
  role: string;
  content: string | null;
  tool_calls?: Completion["choices"][number]["message"]["tool_calls"];
  tool_call_id?: string;
};

function textMessages(messages: ChatMessageInput[]): OpenAiMessage[] {
  return messages.map(message => {
    if (typeof message.content !== "string" || !message.role || !["system", "user", "assistant"].includes(message.role)) {
      throw new Error("The Strata research backend supports text system/user/assistant messages only");
    }
    return { role: message.role, content: message.content };
  });
}

function toolDefinitions(tools: Tool[]) {
  return tools.map(tool => {
    if (tool.type !== "function" && tool.type !== "rawFunction") {
      throw new Error(`Unsupported Strata research tool type: ${tool.type}`);
    }
    const parameters = tool.type === "function"
      ? parseDef(tool.parametersSchema._def, getRefs({ $refStrategy: "none" }))
      : tool.parametersJsonSchema;
    if (!parameters) throw new Error(`Cannot convert Strata tool schema: ${tool.name}`);
    return {
      type: "function",
      function: {
        name: tool.name,
        description: tool.description,
        parameters,
      },
    };
  });
}

function sampling(options: PredictionOptions) {
  const fields = options.raw?.fields ?? [];
  const supportedKeys = new Set(["llm.prediction.reasoning.enableThinking", "llm.prediction.reasoning.budgetTokens"]);
  for (const field of fields) {
    if (!supportedKeys.has(field.key)) throw new Error(`Unsupported Strata prediction setting: ${field.key}`);
  }
  const rawThinking = fields.find(field => field.key === "llm.prediction.reasoning.enableThinking")?.value;
  const thinking = rawThinking === undefined ? undefined : z.boolean().parse(rawThinking);
  const rawBudget = fields.find(field => field.key === "llm.prediction.reasoning.budgetTokens")?.value;
  const budget = rawBudget === undefined ? undefined
    : z.object({ checked: z.literal(true), value: z.number().int().nonnegative() }).parse(rawBudget).value;
  if (options.contextOverflowPolicy && options.contextOverflowPolicy !== "stopAtLimit") {
    console.warn(JSON.stringify({
      event: "strata_context_policy",
      requested: options.contextOverflowPolicy,
      applied: "Strata server configuration; no per-request truncation override",
    }));
  }
  return {
    temperature: options.temperature,
    max_tokens: options.maxTokens === false ? 0 : options.maxTokens,
    top_k: options.topKSampling,
    top_p: options.topPSampling,
    min_p: options.minPSampling,
    repeat_penalty: options.repeatPenalty,
    ...(thinking === false || budget === 0 ? { chat_template_kwargs: { enable_thinking: false } }
      : thinking === true ? { reasoning_effort: "medium" } : {}),
    ...(budget !== undefined && budget > 0 ? { reasoning_budget_tokens: budget } : {}),
  };
}

function prediction(completion: Completion): ResearchPrediction {
  const choice = completion.choices[0];
  return {
    nonReasoningContent: choice.message.content ?? "",
    reasoningContent: choice.message.reasoning_content ?? choice.message.reasoning ?? "",
    stats: {
      stopReason: choice.finish_reason === "length" ? "maxPredictedTokensReached"
        : choice.finish_reason === "tool_calls" ? "toolCalls" : "eosFound",
      promptTokensCount: completion.usage?.prompt_tokens,
      predictedTokensCount: completion.usage?.completion_tokens,
    },
  };
}

export class StrataClient {
  readonly baseUrl: string;
  private readonly headers: Record<string, string>;

  constructor(baseUrl: string, apiKey?: string) {
    const url = new URL(baseUrl);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
      throw new Error("STRATA_BASE_URL must be an HTTP(S) API base URL without credentials, query or fragment");
    }
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.headers = { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) };
  }

  async listModels() {
    const response = await fetch(`${this.baseUrl}/models`, { headers: this.headers, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Strata model list failed with HTTP ${response.status}`);
    return modelsSchema.parse(await response.json()).data;
  }

  async model(name: string): Promise<InferenceModel> {
    if (!(await this.listModels()).some(model => model.id === name)) {
      throw new Error(`Strata model not found: ${name}`);
    }
    return new StrataModel(this, name);
  }

  async complete(model: string, messages: OpenAiMessage[], options: PredictionOptions, tools: Tool[] = [], structured?: z.ZodTypeAny) {
    options.signal?.throwIfAborted();
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.headers,
      signal: options.signal,
      body: JSON.stringify({
        model, messages, stream: false, ...sampling(options),
        ...(tools.length ? { tools: toolDefinitions(tools), tool_choice: "auto", parallel_tool_calls: false } : {}),
        ...(structured ? { response_format: {
          type: "json_schema",
          json_schema: { name: "research_response", strict: true, schema: zodToJsonSchema(structured, { $refStrategy: "none" }) },
        } } : {}),
      }),
    });
    if (!response.ok) throw new Error(`Strata prediction failed with HTTP ${response.status}: ${(await response.text()).slice(0, 2000)}`);
    const completion = completionSchema.parse(await response.json());
    if (completion.model !== model) throw new Error(`Strata returned the wrong model: expected ${model}, got ${completion.model}`);
    return completion;
  }
}

class StrataModel implements InferenceModel {
  constructor(private readonly client: StrataClient, private readonly name: string) {}

  async respond<T>(messages: ChatMessageInput[], options: PredictionOptions & { structured: z.ZodType<T> }): Promise<ResearchPrediction & { parsed: T }>;
  async respond(messages: ChatMessageInput[], options: PredictionOptions): Promise<ResearchPrediction>;
  async respond<T>(messages: ChatMessageInput[], options: PredictionOptions & { structured?: z.ZodType<T> }) {
    const completion = await this.client.complete(this.name, textMessages(messages), options, [], options.structured);
    if (completion.choices[0].message.tool_calls?.length) throw new Error("Strata requested tools during a tool-free prediction");
    const result = prediction(completion);
    if (options.structured) {
      if (completion.choices[0].finish_reason === "length") throw new Error("Strata structured output exhausted its token limit");
      return { ...result, parsed: options.structured.parse(JSON.parse(result.nonReasoningContent) as unknown) };
    }
    return result;
  }

  async act(messages: ChatMessageInput[], tools: Tool[], options: ActionOptions) {
    const started = performance.now();
    const history = textMessages(messages);
    const rounds = options.maxPredictionRounds ?? 24;
    if (!Number.isInteger(rounds) || rounds < 1) throw new Error("maxPredictionRounds must be a positive integer");
    if (options.allowParallelToolExecution) throw new Error("Strata research requires serial tool execution");
    let callId = 0;
    const signal = options.signal ?? new AbortController().signal;
    for (let round = 0; round < rounds; round += 1) {
      signal.throwIfAborted();
      const completion = await this.client.complete(this.name, history, options, round === rounds - 1 ? [] : tools);
      const choice = completion.choices[0];
      options.onPredictionCompleted?.(prediction(completion));
      const calls = choice.message.tool_calls ?? [];
      if (!calls.length) {
        if (choice.finish_reason === "tool_calls") throw new Error("Strata reported tool_calls without tool requests");
        return { totalExecutionTimeSeconds: (performance.now() - started) / 1000 };
      }
      if (choice.finish_reason !== "tool_calls") throw new Error(`Strata returned tool requests with finish_reason ${choice.finish_reason}; refusing execution`);
      if (round === rounds - 1) throw new Error("Strata requested tools after the prediction-round limit");
      if (new Set(calls.map(call => call.id)).size !== calls.length) throw new Error("Strata returned duplicate tool call IDs");
      history.push({ role: "assistant", content: choice.message.content ?? null, tool_calls: calls });
      for (const call of calls) {
        signal.throwIfAborted();
        const id = callId++;
        const request: ToolCallRequest = { type: "function", id: call.id, name: call.function.name };
        const tool = tools.find(tool => tool.name === request.name);
        let invalid: ToolCallRequestError | undefined;
        try {
          request.arguments = z.record(z.unknown()).parse(JSON.parse(call.function.arguments) as unknown);
          if (!tool || (tool.type !== "function" && tool.type !== "rawFunction")) {
            throw new Error(`Unknown research tool: ${request.name}`);
          }
          tool.checkParameters(request.arguments);
        } catch (error) {
          invalid = new ToolCallRequestError(error instanceof Error ? error.message : String(error), call.function.arguments);
        }
        options.onToolCallRequestFinalized?.(round, id, { toolCallRequest: request });
        let result: unknown;
        if (invalid) {
          console.warn(JSON.stringify({ event: "strata_invalid_tool_call", name: request.name, error: invalid.message }));
          result = options.handleInvalidToolRequest
            ? await options.handleInvalidToolRequest(invalid, request)
            : invalid.message;
          if (result === undefined) throw invalid;
        } else {
          if (!tool || (tool.type !== "function" && tool.type !== "rawFunction") || !request.arguments) {
            throw new Error(`Unvalidated Strata tool: ${request.name}`);
          }
          result = await tool.implementation(request.arguments, {
            signal, callId: id,
            status: text => console.info(JSON.stringify({ event: "strata_tool_status", name: request.name, text })),
            warn: text => console.warn(JSON.stringify({ event: "strata_tool_warning", name: request.name, text })),
          });
        }
        signal.throwIfAborted();
        const content = typeof result === "string" ? result : JSON.stringify(result);
        if (content === undefined) throw new Error(`Research tool ${request.name} returned no result`);
        history.push({ role: "tool", tool_call_id: call.id, content });
      }
    }
    throw new Error("Strata research exhausted its prediction rounds");
  }
}

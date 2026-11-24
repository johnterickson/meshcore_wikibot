import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { test, type TestContext } from "node:test";
import { rawFunctionTool, tool } from "@lmstudio/sdk";
import { z } from "zod";
import type { ResearchPrediction } from "./inferenceModel.js";
import { StrataClient } from "./strataModel.js";

type RequestBody = Record<string, unknown>;
async function fixture(t: TestContext, reply: (body: RequestBody, index: number) => unknown) {
  const requests: RequestBody[] = [];
  const server = createServer(async (request, response) => {
    if (request.url === "/v1/models") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ data: [{ id: "inkling" }] }));
      return;
    }
    assert.equal(request.url, "/v1/chat/completions");
    assert.equal(request.headers.authorization, "Bearer test-key");
    let serialized = "";
    for await (const chunk of request) serialized += chunk.toString();
    const body = JSON.parse(serialized) as RequestBody;
    requests.push(body);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(reply(body, requests.length - 1)));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => close(server));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const client = new StrataClient(`http://127.0.0.1:${address.port}/v1`, "test-key");
  return { model: await client.model("inkling"), requests, client };
}
async function close(server: Server) {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
function completion(content: string | null, finish = "stop", calls?: unknown[]) {
  return {
    model: "inkling",
    choices: [{ message: { content, reasoning_content: "Retained reasoning.", ...(calls ? { tool_calls: calls } : {}) }, finish_reason: finish }],
    usage: { prompt_tokens: 15, completion_tokens: 8 },
  };
}
function call(id: string, name: string, arguments_: string) {
  return { id, type: "function", function: { name, arguments: arguments_ } };
}
const messages = [{ role: "user" as const, content: "Research the question." }];

test("Strata executes existing Zod and raw tools serially, preserves tool IDs and sampling, and returns final reasoning/stats", async t => {
  const executed: string[] = [];
  const { model, requests } = await fixture(t, (_body, index) => index === 0
    ? completion(null, "tool_calls", [call("a", "research_question", '{"question":"Mariners"}'), call("b", "wiki_fetch", '{"path":"article"}')])
    : completion("Seattle Mariners."));
  const predictions: ResearchPrediction[] = [];
  const finalized: string[] = [];
  const tools = [
    tool({
      name: "research_question", description: "Research a question",
      parameters: { question: z.string().min(1).describe("Exact question") },
      implementation: async ({ question }) => { executed.push(question); return { evidence: question }; },
    }),
    rawFunctionTool({
      name: "wiki_fetch", description: "Fetch a page",
      parametersJsonSchema: { type: "object", required: ["path"], properties: { path: { type: "string" } } },
      implementation: async ({ path }) => { executed.push(String(path)); return "Fetched evidence."; },
    }),
  ];
  await model.act(messages, tools, {
    temperature: 0, maxTokens: 2048, topKSampling: 20, topPSampling: 0.9, minPSampling: 0.1, repeatPenalty: 1.1,
    maxPredictionRounds: 3, allowParallelToolExecution: false,
    onPredictionCompleted: value => predictions.push(value),
    onToolCallRequestFinalized: (_round, _id, result) => finalized.push(result.toolCallRequest.name),
  });
  assert.deepEqual(executed, ["Mariners", "article"]);
  assert.deepEqual(finalized, ["research_question", "wiki_fetch"]);
  assert.equal(requests[0].temperature, 0);
  assert.equal(requests[0].max_tokens, 2048);
  assert.equal(requests[0].top_k, 20);
  assert.equal(requests[0].top_p, 0.9);
  assert.equal(requests[0].min_p, 0.1);
  assert.equal(requests[0].repeat_penalty, 1.1);
  assert.equal(requests[0].parallel_tool_calls, false);
  assert.equal(requests[0].chat_template_kwargs, undefined);
  assert.match(JSON.stringify(requests[0].tools), /"minLength":1/);
  assert.deepEqual(requests[1].messages, [
    ...messages,
    { role: "assistant", content: null, tool_calls: [call("a", "research_question", '{"question":"Mariners"}'), call("b", "wiki_fetch", '{"path":"article"}')] },
    { role: "tool", tool_call_id: "a", content: '{"evidence":"Mariners"}' },
    { role: "tool", tool_call_id: "b", content: "Fetched evidence." },
  ]);
  assert.equal(predictions[1].nonReasoningContent, "Seattle Mariners.");
  assert.equal(predictions[1].reasoningContent, "Retained reasoning.");
  assert.equal(predictions[1].stats.predictedTokensCount, 8);
});

test("Strata validates structured output and maps thinking-off and positive/zero reasoning budgets explicitly", async t => {
  const { model, requests } = await fixture(t, () => completion('{"items":["Geri Halliwell"]}'));
  const schema = z.object({ items: z.array(z.string()) });
  const result = await model.respond(messages, {
    temperature: 0, maxTokens: 1536, structured: schema,
    raw: { fields: [{ key: "llm.prediction.reasoning.enableThinking", value: false }] },
  });
  assert.deepEqual(result.parsed, { items: ["Geri Halliwell"] });
  assert.deepEqual(requests[0].chat_template_kwargs, { enable_thinking: false });
  assert.match(JSON.stringify(requests[0].response_format), /"json_schema"/);
  for (const budget of [100, 0]) {
    await model.respond(messages, { raw: { fields: [
      { key: "llm.prediction.reasoning.enableThinking", value: true },
      { key: "llm.prediction.reasoning.budgetTokens", value: { checked: true, value: budget } },
    ] } });
  }
  assert.equal(requests[1].reasoning_budget_tokens, 100);
  assert.equal(requests[1].reasoning_effort, "medium");
  assert.deepEqual(requests[2].chat_template_kwargs, { enable_thinking: false });
  assert.equal(requests[2].reasoning_budget_tokens, undefined);
});

test("Strata rejects malformed or truncated structured outputs rather than treating HTTP 200 as success", async t => {
  const { model } = await fixture(t, (_body, index) => index === 0
    ? completion('{"items":[3]}') : completion('{"items":[]}', "length"));
  const options = { structured: z.object({ items: z.array(z.string()) }) };
  await assert.rejects(async () => await model.respond(messages, options), /Expected string/);
  await assert.rejects(async () => await model.respond(messages, options), /token limit/);
});

test("Strata invalid arguments and unknown tools produce corrective results without execution", async t => {
  let executed = 0;
  const { model, requests } = await fixture(t, (_body, index) => index === 0
    ? completion(null, "tool_calls", [call("a", "lookup", '{"name":7}'), call("b", "unknown", "{}"), call("c", "lookup", "{")])
    : completion("Cannot verify."));
  await model.act(messages, [tool({
    name: "lookup", description: "Lookup", parameters: { name: z.string() },
    implementation: () => { executed++; return "Must not execute"; },
  })], { maxPredictionRounds: 3 });
  assert.equal(executed, 0);
  const history = z.array(z.object({ role: z.string(), content: z.string().nullable(), tool_call_id: z.string().optional() })).parse(requests[1].messages);
  assert.deepEqual(history.filter(message => message.role === "tool").map(message => message.tool_call_id), ["a", "b", "c"]);
  assert.match(history[3].content ?? "", /Unknown research tool/);
});

test("Strata removes tools on the final allowed prediction and refuses truncated tool calls", async t => {
  let executed = 0;
  const { model, requests } = await fixture(t, (_body, index) => index === 0
    ? completion(null, "tool_calls", [call("a", "lookup", "{}")])
    : index === 1 ? completion("Supported partial answer.", "length")
      : completion(null, "length", [call("b", "lookup", "{}")]));
  const tools = [rawFunctionTool({ name: "lookup", description: "Lookup", parametersJsonSchema: { type: "object" }, implementation: () => { executed++; return "Evidence"; } })];
  await model.act(messages, tools, { maxPredictionRounds: 2 });
  assert.equal(requests[1].tools, undefined);
  await assert.rejects(() => model.act(messages, tools, { maxPredictionRounds: 2 }), /refusing execution/);
  assert.equal(executed, 1);
});

test("Strata surfaces HTTP/model identity failures and missing model names", async t => {
  const { model, client } = await fixture(t, () => ({ ...completion("Wrong model."), model: "substitute" }));
  await assert.rejects(async () => await model.respond(messages, {}), /wrong model/);
  await assert.rejects(() => client.model("not-installed"), /not found/);
  const server = createServer((_request, response) => { response.writeHead(503); response.end("Backend unavailable"); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => close(server));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await assert.rejects(() => new StrataClient(`http://127.0.0.1:${address.port}/v1`).listModels(), /HTTP 503/);
});

test("Strata aborts HTTP inference and does not start another prediction after a tool cancellation", async t => {
  const abort = new AbortController();
  const { model, requests } = await fixture(t, () => completion(null, "tool_calls", [call("a", "lookup", "{}")]));
  await assert.rejects(() => model.act(messages, [rawFunctionTool({
    name: "lookup", description: "Lookup", parametersJsonSchema: { type: "object" },
    implementation: () => { abort.abort(); return "Evidence"; },
  })], { signal: abort.signal }), /abort/i);
  assert.equal(requests.length, 1);
  const server = createServer((_request, response) => { response.writeHead(200); response.flushHeaders(); });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => close(server));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  await assert.rejects(() => new StrataClient(`http://127.0.0.1:${address.port}/v1`).complete("inkling", messages, { signal: AbortSignal.timeout(50) }), /timeout|abort/i);
});

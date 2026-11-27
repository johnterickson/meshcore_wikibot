import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import test from "node:test";
import express from "express";
import { Server as McpServer } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

async function listen(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
}
async function close(server: Server) {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
type ModelRequest = {
  messages: { role: string; content: string | null }[];
  tools?: { function: { name: string } }[];
  temperature?: number;
  max_tokens?: number;
  top_k?: number;
  top_p?: number;
  min_p?: number;
  repeat_penalty?: number;
};
function completion(content: string | null, toolName?: string, arguments_: unknown = {}) {
  return {
    model: "test-model",
    choices: [{ message: {
      content, reasoning_content: "Final reasoning.",
      ...(toolName ? { tool_calls: [{ id: `call_${toolName}`, type: "function", function: { name: toolName, arguments: JSON.stringify(arguments_) } }] } : {}),
    }, finish_reason: toolName ? "tool_calls" : content === null ? "length" : "stop" }],
    usage: { prompt_tokens: 20, completion_tokens: 5 },
  };
}

test("wiki gateway runs direct queries and keeps map evidence server-side", async t => {
  const evidence = "RAW_EVIDENCE_STAYS_SERVER_SIDE ".repeat(500);
  const mcpApp = express();
  mcpApp.use(express.json());
  mcpApp.post("/mcp", async (request, response) => {
    assert.equal(request.headers.authorization, "Bearer wiki-test-token");
    const server = new McpServer({ name: "test-wiki", version: "1.0.0" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{
      name: "wiki_fetch",
      inputSchema: { type: "object", properties: {
        path: { type: "string" }, section_id: { type: "string" }, section_page: { type: "integer", minimum: 1 },
      }, required: ["path", "section_id", "section_page"] },
    }] }));
    server.setRequestHandler(CallToolRequestSchema, async request => {
      assert.equal(request.params.name, "wiki_fetch");
      return { content: [{ type: "text", text: JSON.stringify({ content: evidence, next: null }) }] };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    response.once("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  });
  const mcp = createServer(mcpApp);
  const mcpUrl = await listen(mcp);
  t.after(() => close(mcp));

  const requests: ModelRequest[] = [];
  let scenario = "query";
  let abortPredictionStarted: (() => void) | undefined;
  let abortPredictionClosed: (() => void) | undefined;
  const source = { path: "Verified_article", section_id: "Facts", section_page: 1 };
  const upstreamApp = express();
  upstreamApp.use(express.json({ limit: "1mb" }));
  upstreamApp.get("/v1/models", (_request, response) => response.json({ data: [{ id: "test-model" }] }));
  upstreamApp.post("/v1/chat/completions", (request, response) => {
    const index = requests.length;
    requests.push(request.body);
    if (scenario === "abort") {
      response.once("close", () => abortPredictionClosed?.());
      abortPredictionStarted?.();
      return;
    }
    if (scenario === "ungrounded") {
      response.json(completion("Unsupported answer from memory."));
      return;
    }
    if (scenario === "verification") {
      if (index === 0) response.json(completion("Unsupported first answer."));
      else if (index === 1) response.json(completion(null, "wiki_fetch", source));
      else {
        assert.equal(index, 2, "Unexpected parent prediction after verified research");
        response.json(completion("Grounded answer."));
      }
      return;
    }
    if (scenario === "failure") {
      response.status(503).json({ error: "Internal model failure" });
      return;
    }
    if (scenario === "map") {
      const replies = [
        completion(null, "research_list", { question: "Who are the members?", purpose: "entity_attributes" }),
        completion(null, "wiki_fetch", source),
        completion("Alpha is the only member, supported by Verified_article / Facts."),
        completion('{"items":["Alpha"]}'),
        completion(null, "research_map", { dataset: "D1", questionTemplate: "What is {item}'s date?", requiredFields: [{ name: "date", requirement: "YYYY/MM/DD" }] }),
        completion(null, "wiki_fetch", source),
        completion("Alpha: 2001/02/03, supported by Verified_article / Facts."),
        completion(null, "research_reduce", { map: "M1", question: "List every member and date YYYY/MM/DD." }),
        completion(JSON.stringify({ assessments: [{ item: "Alpha", fields: [{ field: "date", satisfied: true, reason: "Grounded and correctly formatted." }] }], retries: [], additions: [], exclusions: [] })),
        completion("Alpha: 2001/02/03."),
        completion("Alpha: 2001/02/03."),
      ];
      assert.ok(replies[index], `Unexpected map prediction ${index}`);
      response.json(replies[index]);
      return;
    }
    if (index === 0) response.json(completion(null, "wiki_fetch", source));
    else if (scenario === "synthesis" && index === 1) response.json(completion(null));
    else {
      assert.ok(index === 1 || (scenario === "synthesis" && index === 2), "Unexpected parent prediction after direct research");
      response.json(completion("Grounded answer."));
    }
  });
  const upstream = createServer(upstreamApp);
  const upstreamUrl = await listen(upstream);
  t.after(() => close(upstream));
  Object.assign(process.env, {
    INFERENCE_BACKEND: "strata", STRATA_BASE_URL: `${upstreamUrl}/v1`, DEFAULT_MODEL: "test-model",
    GATEWAY_API_KEY: "gateway-test-key", CONTROL_GATEWAY_API_KEY: "control-test-key",
    LOCALWIKI_MCP_URL: `${mcpUrl}/mcp`, LOCALWIKI_MCP_AUTH_TOKEN: "wiki-test-token",
  });
  const { app } = await import("./server.js");
  const gateway = createServer(app);
  const url = await listen(gateway);
  t.after(() => close(gateway));
  const chat = (body: unknown, signal?: AbortSignal) => fetch(`${url}/api/chat`, {
    method: "POST", headers: { authorization: "Bearer gateway-test-key", "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

  await t.test("query preserves history, user formatting instructions, options and token accounting without parent predictions", async () => {
    requests.length = 0;
    const response = await chat({
      stream: false,
      messages: [
        { role: "system", content: "Use YYYY/MM/DD." },
        { role: "user", content: "Earlier subject." },
        { role: "assistant", content: "Earlier response." },
        { role: "user", content: "/query What about that subject?" },
      ],
      options: { temperature: 0, num_predict: 2000, top_k: 20, top_p: 0.5, min_p: 0.1, repeat_penalty: 1.1 },
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.message.content, "Grounded answer.");
    assert.equal(result.message.thinking, "Final reasoning.");
    assert.equal(result.done_reason, "stop");
    assert.equal(result.prompt_eval_count, 20);
    assert.equal(result.eval_count, 10);
    assert.ok(result.total_duration > 0);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0].tools?.map(tool => tool.function.name), ["wiki_fetch"]);
    assert.match(requests[0].messages[0].content ?? "", /Use YYYY\/MM\/DD/);
    assert.deepEqual(requests[0].messages.slice(1), [
      { role: "user", content: "Earlier subject." },
      { role: "assistant", content: "Earlier response." },
      { role: "user", content: "What about that subject?" },
    ]);
    assert.equal(requests[0].temperature, 0);
    assert.equal(requests[0].max_tokens, 1536);
    assert.equal(requests[0].top_k, 20);
    assert.equal(requests[0].top_p, 0.5);
    assert.equal(requests[0].min_p, 0.1);
    assert.equal(requests[0].repeat_penalty, 1.1);
    assert.ok(JSON.stringify(requests[1].messages).includes(evidence));
  });

  await t.test("new resets query history while retaining system instructions and streams one final result", async () => {
    requests.length = 0;
    const response = await chat({ stream: true, messages: [
      { role: "system", content: "Preserve requested fields." },
      { role: "user", content: "Old unrelated request." },
      { role: "assistant", content: "Old unrelated answer." },
      { role: "user", content: "/new /query Current request." },
    ] });
    assert.match(response.headers.get("content-type") ?? "", /application\/x-ndjson/);
    const lines = (await response.text()).trim().split("\n").map(line => JSON.parse(line));
    assert.ok(lines.some(line => !line.done && line.message.thinking));
    assert.equal(lines.filter(line => line.done).length, 1);
    assert.equal(lines.at(-1).message.content, "Grounded answer.");
    assert.deepEqual(requests[0].messages.slice(1), [{ role: "user", content: "Current request." }]);
    assert.match(requests[0].messages[0].content ?? "", /Preserve requested fields/);
  });

  await t.test("query uses evidence synthesis only for an empty researcher answer", async () => {
    requests.length = 0;
    scenario = "synthesis";
    const response = await chat({ stream: false, messages: [{ role: "user", content: "/query Current request." }] });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.message.content, "Grounded answer.");
    assert.equal(result.eval_count, 15);
    assert.equal(requests.length, 3);
    assert.equal(requests[2].tools, undefined);
    assert.equal(requests[2].max_tokens, 1024);
  });

  await t.test("failed research remains an explicit error, not a successful unsupported answer", async () => {
    requests.length = 0;
    scenario = "failure";
    const response = await chat({ stream: false, messages: [{ role: "user", content: "/query Current request." }] });
    assert.equal(response.status, 503);
    const result = await response.json();
    assert.match(result.error, /Research was interrupted/);
    assert.equal(result.message, undefined);
  });

  await t.test("direct factual queries still reject answers without fetched evidence", async () => {
    requests.length = 0;
    scenario = "ungrounded";
    const response = await chat({ stream: false, messages: [{ role: "user", content: "/query Current request." }] });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /Research was interrupted/);
    assert.equal(requests.length, 2);
    assert.match(requests[1].messages.at(-1)?.content ?? "", /no successfully fetched Wikipedia evidence/);
  });

  await t.test("missing evidence gets one corrective verification retry rather than repeating the original prompt", async () => {
    requests.length = 0;
    scenario = "verification";
    const response = await chat({ stream: false, messages: [{ role: "user", content: "/query Current request." }] });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.message.content, "Grounded answer.");
    assert.equal(result.eval_count, 15);
    assert.equal(requests.length, 3);
    assert.deepEqual(requests[1].messages.at(-2), { role: "assistant", content: "Unsupported first answer." });
    assert.match(requests[1].messages.at(-1)?.content ?? "", /wiki_fetch/);
    assert.match(JSON.stringify(requests[2].messages), /RAW_EVIDENCE_STAYS_SERVER_SIDE/);
  });

  await t.test("query cancellation aborts inference and releases the model for the next request", { timeout: 5000 }, async () => {
    requests.length = 0;
    scenario = "abort";
    const started = new Promise<void>(resolve => { abortPredictionStarted = resolve; });
    const closed = new Promise<void>(resolve => { abortPredictionClosed = resolve; });
    const controller = new AbortController();
    const pending = chat({ stream: false, messages: [{ role: "user", content: "/query Cancel this request." }] }, controller.signal);
    await started;
    controller.abort();
    await assert.rejects(pending, /abort/i);
    await closed;
    assert.equal(requests.length, 1);
    scenario = "query";
    requests.length = 0;
    const response = await chat({ stream: false, messages: [{ role: "user", content: "/query Next request." }] });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).message.content, "Grounded answer.");
    assert.equal(requests.length, 2);
  });

  await t.test("map keeps its planner but extraction, map context and reduction receive compact citations only", async () => {
    requests.length = 0;
    scenario = "map";
    const response = await chat({ stream: false, messages: [{ role: "user", content: "/map List members and dates YYYY/MM/DD." }] });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).message.content, "Alpha: 2001/02/03.");
    assert.equal(requests.length, 11);
    assert.deepEqual(requests[0].tools?.map(tool => tool.function.name), ["research_list", "research_map", "research_reduce"]);
    for (const index of [3, 5, 8, 9]) {
      const context = JSON.stringify(requests[index].messages);
      assert.doesNotMatch(context, /RAW_EVIDENCE_STAYS_SERVER_SIDE/);
      assert.match(context, /Verified_article/);
      assert.ok(Buffer.byteLength(context) < 10000);
    }
    for (const index of [2, 6]) assert.match(JSON.stringify(requests[index].messages), /RAW_EVIDENCE_STAYS_SERVER_SIDE/);
  });
});

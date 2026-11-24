import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { benchmarkJson, BenchmarkTimeoutError, researchBenchmarkBody, runBenchmark } from "./benchmarkClient.js";
import { gradeHaToolCall } from "./modelMatrixPlan.js";

async function listen(server: Server) {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

test("benchmark client preserves request, authentication, response shape, and Unicode", async () => {
  const body = researchBenchmarkBody("test-model", "/new /query a question", { temperature: 0.2, num_predict: 2048 });
  const server = createServer((req, res) => {
    assert.equal(req.url, "/api/chat");
    assert.equal(req.headers.authorization, "Bearer test-key");
    let text = "";
    req.on("data", chunk => { text += chunk; });
    req.on("end", () => {
      assert.deepEqual(JSON.parse(text), body);
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({
        message: { content: "Seattle \u2014 only", thinking: "reasoning" },
        done_reason: "stop", prompt_eval_count: 123, eval_count: 45,
      }));
    });
  });
  try {
    const url = await listen(server);
    const result = await runBenchmark(url, "test-key", body);
    assert.deepEqual(result.output, {
      model: "test-model", parameters: body.options, status: 200, wall_seconds: result.output.wall_seconds,
      answer: "Seattle \u2014 only", thinking: "reasoning", error: undefined,
      done_reason: "stop", prompt_eval_count: 123, eval_count: 45,
    });
    assert.ok(Number.isInteger(result.output.wall_seconds));
    assert.match(benchmarkJson(result.output), /\\u2014/);
    assert.deepEqual(JSON.parse(benchmarkJson(result.output)), JSON.parse(JSON.stringify(result.output)));
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("benchmark total deadline also covers a response that never sends headers", async () => {
  const server = createServer(() => {});
  try {
    const url = await listen(server);
    const started = performance.now();
    await assert.rejects(
      runBenchmark(url, "test-key", researchBenchmarkBody("model", "question", { temperature: 0.2, num_predict: 2048 }), { timeoutMs: 50 }),
      BenchmarkTimeoutError,
    );
    assert.ok(performance.now() - started < 2000);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("benchmark deadline covers a response body that stalls after headers", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.write('{"message":');
  });
  try {
    const url = await listen(server);
    await assert.rejects(
      runBenchmark(url, "test-key", researchBenchmarkBody("model", "question", { temperature: 0.2, num_predict: 2048 }), { timeoutMs: 50 }),
      BenchmarkTimeoutError,
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("HTTP errors remain explicit and HA grading requires exact arguments", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(503, { "Content-Type": "application/json" });
    res.end('{"error":"model interrupted"}');
  });
  try {
    const url = await listen(server);
    const result = await runBenchmark(url, "test-key",
      researchBenchmarkBody("model", "question", { temperature: 0.2, num_predict: 2048 }));
    assert.equal(result.output.status, 503);
    assert.equal(result.output.error, "model interrupted");
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  const response = (name: string) => ({
    message: { tool_calls: [{ function: { name: "HassGetState", arguments: { name } } }] },
  });
  assert.equal(gradeHaToolCall(200, response("Desk lamp")).status, "pass");
  assert.equal(gradeHaToolCall(200, response("desk_lamp")).status, "fail");
  assert.equal(gradeHaToolCall(503, response("Desk lamp")).status, "fail");
  assert.equal(gradeHaToolCall(200, { message: { tool_calls: [] } }).status, "fail");
  assert.equal(gradeHaToolCall(200, { message: {
    tool_calls: [
      { function: { name: "HassGetState", arguments: { name: "Desk lamp" } } },
      { function: { name: "HassGetState", arguments: { name: "Desk lamp" } } },
    ],
  } }).status, "fail");
});

test("an external abort cancels an outstanding benchmark request", async () => {
  const abort = new AbortController();
  const server = createServer(() => { abort.abort(new Error("Test interrupt")); });
  try {
    const url = await listen(server);
    await assert.rejects(
      runBenchmark(url, "test-key", researchBenchmarkBody("model", "question", { temperature: 0.2, num_predict: 2048 }),
        { signal: abort.signal }),
      { name: "AbortError" },
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

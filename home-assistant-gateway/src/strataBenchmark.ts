import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { appendFile, mkdir, open, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { benchmarkJson, BenchmarkTimeoutError, runBenchmark } from "./benchmarkClient.js";
import { csvCell, gradeHaToolCall, matrixCases } from "./modelMatrixPlan.js";
import { StrataClient } from "./strataModel.js";

const args = process.argv.slice(2);
function option(name: string, fallback: string): string {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}
const model = option("--model", process.env.DEFAULT_MODEL ?? "");
if (!model) throw new Error("--model or DEFAULT_MODEL is required");
const timeoutSeconds = z.coerce.number().int().positive().parse(option("--timeout-seconds", "1200"));
const temperature = z.coerce.number().min(0).max(2).parse(option("--temperature", "0.2"));
const numPredict = z.coerce.number().int().positive().parse(option("--num-predict", "2048"));
const outputDirectory = resolve(option("--output-directory", `/results/${new Date().toISOString().replace(/[:.]/g, "-")}-strata`));
const configuredBaseUrl = process.env.STRATA_BASE_URL ?? "http://host.docker.internal:8080/v1";
const endpoint = new URL(configuredBaseUrl);
if (endpoint.hostname === "host.docker.internal") {
  endpoint.hostname = (await lookup(endpoint.hostname, { family: 4 })).address;
}
const baseUrl = endpoint.href.replace(/\/$/, "");
const wikiKey = process.env.GATEWAY_API_KEY;
if (!wikiKey) throw new Error("GATEWAY_API_KEY is required");
const controlKey = process.env.CONTROL_GATEWAY_API_KEY || wikiKey;
const selected = option("--cases", "").split(",").filter(Boolean);
const allCases = matrixCases(model, { temperature, num_predict: numPredict });
for (const name of selected) {
  if (!allCases.some(test => test.label === name)) throw new Error(`Unknown benchmark case: ${name}`);
}
const cases = allCases.filter(test => !selected.length || selected.includes(test.label));
const client = new StrataClient(baseUrl, process.env.STRATA_API_KEY);
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => stop.abort(new Error(`Strata benchmark interrupted by ${signal}`)));
}
type Cell = {
  model: string; case: string; execution_status: string; grade: string;
  http_status?: number; wall_seconds?: number; answer?: string; error?: string; done_reason?: string;
};
const cells: Cell[] = [];
const started = new Date().toISOString();
await mkdir(dirname(outputDirectory), { recursive: true });
const lockPath = join(dirname(outputDirectory), ".model-matrix.lock");
const lock = await open(lockPath, "wx");
let gateway: ReturnType<typeof spawn> | undefined;
let gatewayExit: Promise<void> | undefined;
let gatewayFailure: Error | undefined;
const logs: string[] = [];
let created = false;
let finished = false;

async function saveJson(name: string, value: unknown) {
  const path = join(outputDirectory, name);
  await writeFile(`${path}.tmp`, `${benchmarkJson(value)}\n`, "utf8");
  await rename(`${path}.tmp`, path);
}
async function event(name: string, details: Record<string, unknown> = {}) {
  const record = JSON.stringify({ utc: new Date().toISOString(), event: name, ...details });
  console.log(record);
  await appendFile(join(outputDirectory, "runner.jsonl"), `${record}\n`, "utf8");
}
async function summary(state: string, current?: string) {
  await saveJson("status.json", { state, started, updated: new Date().toISOString(), completed_cells: cells.length, total_cells: cases.length, current });
  await saveJson("summary.json", cells);
  const columns: (keyof Cell)[] = ["model", "case", "execution_status", "http_status", "wall_seconds", "grade", "done_reason", "error", "answer"];
  await writeFile(join(outputDirectory, "summary.csv"),
    [columns.map(csvCell).join(","), ...cells.map(cell => columns.map(column => csvCell(cell[column])).join(","))].join("\r\n") + "\r\n", "utf8");
}
async function ready(url: string) {
  const deadline = performance.now() + 30_000;
  while (true) {
    stop.signal.throwIfAborted();
    if (gatewayFailure) throw gatewayFailure;
    try {
      const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
      if (response.ok) {
        const health = z.object({ status: z.literal(true), backend: z.literal("strata") }).parse(await response.json());
        return health;
      }
      if (response.status !== 503) throw new Error(`Gateway preflight returned HTTP ${response.status}`);
    } catch (error) {
      if (!(error instanceof TypeError && error.message === "fetch failed") &&
        !(error instanceof DOMException && error.name === "TimeoutError")) throw error;
    }
    if (performance.now() >= deadline) throw new Error(`Strata gateway did not become ready at ${url} within 30 seconds`);
    await delay(200, undefined, { signal: stop.signal });
  }
}
async function inspectModel() {
  await client.model(model);
  const propsUrl = new URL(client.baseUrl);
  propsUrl.pathname = "/props";
  const response = await fetch(propsUrl, {
    headers: process.env.STRATA_API_KEY ? { authorization: `Bearer ${process.env.STRATA_API_KEY}` } : {},
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Strata /props failed with HTTP ${response.status}`);
  const props = z.object({
    model_path: z.string().min(1), model_alias: z.string().min(1),
    total_slots: z.number().int().positive(),
    default_generation_settings: z.object({ n_ctx: z.number().int().positive() }),
  }).parse(await response.json());
  if (props.model_alias !== model) throw new Error(`Strata alias mismatch: expected ${model}, got ${props.model_alias}`);
  return props;
}

try {
  await lock.writeFile(benchmarkJson({ pid: process.pid, started, outputDirectory, backend: "strata" }));
  await mkdir(outputDirectory, { recursive: false });
  created = true;
  const props = await inspectModel();
  await saveJson("settings.json", {
    started, backend: "strata", configured_endpoint: configuredBaseUrl, endpoint: client.baseUrl, model, props,
    temperature, num_predict: numPredict, reasoning_budget: null, timeout_seconds: timeoutSeconds,
    cases: cases.map(test => test.label),
    routing: "Isolated gateway -> direct Strata OpenAI HTTP; existing LocalWiki MCP for all research",
    workflow: "single-agent-query-compact-citations-v2",
    gateway_image: process.env.STRATA_BENCHMARK_GATEWAY_IMAGE,
    grounding_retry: "One explicit wiki_fetch verification correction when the initial /query answer lacks evidence; no extra attempt or increased token/round cap",
    prompts: "Single-agent /query; /map retains planning/review/reduction with grounded answers and compact citations; unchanged per-stage token caps",
    context_overflow: "Inherited Strata server policy; no per-request LM Studio truncateMiddle override",
    gpu_kv_profile: "Inherited Strata configuration; not asserted to match LM Studio full-GPU profile",
    model_management: "Already-loaded Strata model only; no loading, unloading, restart, or shared settings changes",
    semantic_grading: "HA tool emission graded exactly; all research/common-sense answers require manual review",
    production_configuration_changed: false,
  });
  await summary("starting");
  gateway = spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "server.js")], {
    env: { ...process.env, INFERENCE_BACKEND: "strata", DEFAULT_MODEL: model, STRATA_BASE_URL: client.baseUrl,
      LISTEN_HOST: "127.0.0.1", PORT: "18080", CONTROL_PORT: "18081" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  gateway.stdout?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
  gateway.stderr?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
  gatewayExit = new Promise(resolve => {
    gateway?.once("error", error => { gatewayFailure = error; resolve(); });
    gateway?.once("close", (code, signal) => {
      gatewayFailure = new Error(`Isolated gateway exited (code=${code}, signal=${signal})`);
      resolve();
    });
  });
  const wikiUrl = "http://127.0.0.1:18080";
  const controlUrl = "http://127.0.0.1:18081";
  await ready(wikiUrl);
  await ready(controlUrl);
  await event("benchmark_started", { model, cases: cases.map(test => test.label) });
  for (const test of cases) {
    stop.signal.throwIfAborted();
    if (gatewayFailure) throw gatewayFailure;
    await inspectModel();
    await summary("running", test.label);
    await event("case_started", { model, case: test.label });
    const start = new Date().toISOString();
    const logStart = logs.length;
    const wallStarted = performance.now();
    const cell: Cell = { model, case: test.label, execution_status: "error", grade: "not_run" };
    try {
      const result = await runBenchmark(test.gateway === "wiki" ? wikiUrl : controlUrl,
        test.gateway === "wiki" ? wikiKey : controlKey, test.body,
        { timeoutMs: timeoutSeconds * 1000, signal: stop.signal });
      const success = result.output.status === 200 && result.output.done_reason !== "error" && !result.output.error;
      Object.assign(cell, {
        execution_status: success ? "completed" : "http_or_model_error",
        http_status: result.output.status, wall_seconds: result.output.wall_seconds,
        answer: result.output.answer, done_reason: result.output.done_reason,
        error: success ? undefined : result.output.error ?? `HTTP ${result.output.status}`,
      });
      const grade = success && test.label === "ha-control" ? gradeHaToolCall(result.output.status, result.response)
        : { status: success ? "needs_review" : "not_run" };
      cell.grade = grade.status;
      await saveJson(`${test.label}.json`, { backend: "strata", request: test.body, ...result, grade });
    } catch (error) {
      cell.execution_status = error instanceof BenchmarkTimeoutError ? "timeout" : "error";
      cell.error = error instanceof Error ? error.message : String(error);
      cell.wall_seconds = Math.round((performance.now() - wallStarted) / 1000);
      await saveJson(`${test.label}.json`, { backend: "strata", request: test.body, error: cell.error, execution_status: cell.execution_status });
    }
    cells.push(cell);
    await saveJson(`${test.label}-window.json`, { start, end: new Date().toISOString() });
    await writeFile(join(outputDirectory, `${test.label}-gateway.log`), logs.slice(logStart).join(""), "utf8");
    await summary("running");
    await event("case_completed", { ...cell, answer: undefined });
    if (cell.execution_status === "timeout" || cell.execution_status === "error") {
      throw new Error("Stopping after cancellation/transport failure; shared Strata inference is not restarted or assumed idle");
    }
  }
  finished = true;
} catch (error) {
  process.exitCode = 1;
  console.error(error);
  if (created) await event("benchmark_failed", { error: error instanceof Error ? error.message : String(error) });
} finally {
  try {
    if (gateway && gateway.exitCode === null && gateway.signalCode === null) {
      gateway.kill("SIGTERM");
      await Promise.race([gatewayExit, delay(5000)]);
      if (gateway.exitCode === null && gateway.signalCode === null) {
        gateway.kill("SIGKILL");
        await gatewayExit;
      }
    }
    if (created) {
      for (const test of cases) {
        if (!cells.some(cell => cell.case === test.label)) {
          cells.push({ model, case: test.label, execution_status: "not_run", grade: "not_run", error: "Batch stopped before this case" });
        }
      }
      await writeFile(join(outputDirectory, "gateway.log"), logs.join(""), "utf8");
      await summary(finished ? cells.some(cell => cell.execution_status !== "completed") ? "completed_with_errors" : "completed"
        : stop.signal.aborted ? "interrupted" : "failed");
      await event("benchmark_finished", { completed: finished, model, shared_model_unchanged: true });
    }
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

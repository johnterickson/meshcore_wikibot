import { execFile } from "node:child_process";
import { appendFile, mkdir, open, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { LMStudioClient, type LLMLoadModelConfig } from "@lmstudio/sdk";
import { benchmarkJson, BenchmarkTimeoutError, runBenchmark } from "./benchmarkClient.js";
import { csvCell, gradeHaToolCall, matrixCases, matrixCliFallbackKey, matrixDirectoryName, matrixInventory, matrixLoadArguments, ModelVerificationError, verifyMatrixModel, type MatrixModel } from "./modelMatrixPlan.js";

const execute = promisify(execFile);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
function option(name: string, fallback: string): string {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${name} requires a value`);
  return value;
}
function positiveNumber(name: string, fallback: string): number {
  const value = Number(option(name, fallback));
  if (!Number.isFinite(value) || value <= 0) throw new Error(`${name} must be positive`);
  return value;
}
const timeoutSeconds = positiveNumber("--timeout-seconds", "1200");
const loadTimeoutSeconds = positiveNumber("--load-timeout-seconds", "600");
const contextLength = positiveNumber("--context-length", "32768");
const numPredict = positiveNumber("--num-predict", "2048");
const temperature = Number(option("--temperature", "0.2"));
if (!Number.isFinite(temperature) || temperature < 0) throw new Error("--temperature must be non-negative");
const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const outputDirectory = resolve(root, option("--output-directory", `test-runs\\${timestamp}-all-models`));
const cli = process.env.LMS_CLI ?? (process.platform === "win32" ? "lms.exe" : "lms");
const dryRun = args.includes("--dry-run");
const requireEmptyInitial = process.env.MATRIX_REQUIRE_EMPTY_INITIAL_MODELS === "true";
const gatewayContainer = process.env.MATRIX_GATEWAY_CONTAINER?.trim();
const onlyModels = option("--models", "").split(",").filter(Boolean);
const inventoryResult = await execute(cli, ["ls", "--llm", "--variants", "--json"], {
  cwd: root, timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
});
const allModelsResult = await execute(cli, ["ls", "--llm", "--json"], {
  cwd: root, timeout: 30_000, maxBuffer: 16 * 1024 * 1024,
});
const inventory = matrixInventory(JSON.parse(inventoryResult.stdout) as unknown, JSON.parse(allModelsResult.stdout) as unknown);
const models = onlyModels.length ? inventory.models.filter(model => onlyModels.includes(model.modelKey)) : inventory.models;
for (const key of onlyModels) {
  if (!models.some(model => model.modelKey === key)) throw new Error(`Requested model not found in inventory: ${key}`);
}
if (dryRun) {
  console.log(benchmarkJson({ models, excluded: inventory.excluded, cases: matrixCases("<loaded-model>", { temperature, num_predict: numPredict }), timeoutSeconds, contextLength }));
  process.exit(0);
}
function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required; run scripts\\benchmark-all-models.ps1 to load the ignored .env`);
  return value;
}
const wikiKey = required("HOME_ASSISTANT_GATEWAY_API_KEY");
const controlKey = process.env.HOME_ASSISTANT_CONTROL_GATEWAY_API_KEY?.trim() || wikiKey;
const wikiUrl = process.env.MATRIX_WIKI_URL ?? `http://127.0.0.1:${process.env.HOME_ASSISTANT_GATEWAY_PORT || "11435"}`;
const controlUrl = process.env.MATRIX_CONTROL_URL ?? `http://127.0.0.1:${process.env.HOME_ASSISTANT_CONTROL_GATEWAY_PORT || "11436"}`;
const client = new LMStudioClient({
  baseUrl: process.env.MATRIX_LM_STUDIO_WS_URL ?? "ws://127.0.0.1:1234",
  apiToken: process.env.LM_STUDIO_API_KEY?.trim() || undefined,
});
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    console.error(`Received ${signal}; aborting the current case and restoring initial model state.`);
    stop.abort(new Error(`Matrix interrupted by ${signal}`));
  });
}
const loadConfig: LLMLoadModelConfig = {
  contextLength,
  maxParallelPredictions: 1,
  gpu: { ratio: "max" },
  gpuStrictVramCap: false,
  autoFit: false,
  speculativeDraftMtp: false,
  speculativeDraftSimple: false,
  engineConfigFileContents: "",
};
type Cell = {
  model: string; directory: string; case: string; execution_status: string;
  http_status?: number; wall_seconds?: number; grade: string; error?: string; answer?: string;
};
const cells: Cell[] = [];
const started = new Date().toISOString();
const lockPath = join(resolve(process.env.MATRIX_LOCK_DIRECTORY ?? join(root, "test-runs")), ".model-matrix.lock");
await mkdir(dirname(lockPath), { recursive: true });
const lock = await open(lockPath, "wx");
await lock.writeFile(benchmarkJson({ pid: process.pid, started, outputDirectory }));
const initial: { key: string; identifier: string; config: LLMLoadModelConfig }[] = [];
let activeIdentifier: string | undefined;
let finished = false;
let outputCreated = false;

class MatrixStateError extends Error {}

async function cliLoad(key: string, identifier: string, config: LLMLoadModelConfig, benchmark = true) {
  try {
    return await execute(cli, matrixLoadArguments(key, identifier, config), {
      cwd: root, timeout: loadTimeoutSeconds * 1000, maxBuffer: 16 * 1024 * 1024,
      ...(benchmark ? { signal: stop.signal } : {}),
    });
  } catch (error) {
    if (stop.signal.aborted && benchmark) throw error;
    if (error && typeof error === "object" && "killed" in error && error.killed) {
      throw new MatrixStateError(`CLI load exceeded ${loadTimeoutSeconds} seconds; stopping because load cancellation cannot be verified`);
    }
    const message = error instanceof Error ? error.message : String(error);
    if (/permission denied|ECONNREFUSED|ENOENT|required permission/i.test(message)) throw new MatrixStateError(message);
    throw error;
  }
}

async function administrative<T>(label: string, operation: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new MatrixStateError(`${label} did not complete within 120 seconds; stopping to avoid overlapping inference`)), 120_000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function saveJson(path: string, value: unknown) {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${benchmarkJson(value)}\n`, "utf8");
  await rename(temporary, path);
}
async function event(name: string, details: Record<string, unknown> = {}) {
  const entry = { utc: new Date().toISOString(), event: name, ...details };
  console.log(JSON.stringify(entry));
  await appendFile(join(outputDirectory, "runner.jsonl"), `${JSON.stringify(entry)}\n`, "utf8");
}
async function saveSummary(state: string, current?: Record<string, unknown>) {
  await saveJson(join(outputDirectory, "status.json"), {
    state, pid: process.pid, started, updated: new Date().toISOString(), model_count: models.length,
    completed_cells: cells.length, total_cells: models.length * 4, current,
  });
  await saveJson(join(outputDirectory, "summary.json"), cells);
  const columns: (keyof Cell)[] = ["model", "case", "execution_status", "http_status", "wall_seconds", "grade", "error", "directory", "answer"];
  await writeFile(join(outputDirectory, "summary.csv"),
    [columns.map(csvCell).join(","), ...cells.map(cell => columns.map(column => csvCell(cell[column])).join(","))].join("\r\n") + "\r\n", "utf8");
}
async function health(url: string) {
  const response = await fetch(`${url}/health`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`${url}/health returned HTTP ${response.status}`);
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("status" in body) || body.status !== true) {
    throw new Error(`${url}/health did not report a healthy service`);
  }
  if (!("backend" in body) || body.backend !== "lmstudio") {
    throw new MatrixStateError(`Native matrix requires an LM Studio gateway at ${url}; use isolated native gateways or scripts\\benchmark-matched-models.ps1.`);
  }
}
async function unloadActive() {
  if (!activeIdentifier) return;
  const identifier = activeIdentifier;
  await execute(cli, ["unload", identifier], { cwd: root, timeout: 120_000 });
  const remaining = await administrative("Verify unload", client.llm.listLoaded());
  if (remaining.some(model => model.identifier === identifier)) throw new MatrixStateError(`Model still loaded after unload: ${identifier}`);
  activeIdentifier = undefined;
}
async function load(model: MatrixModel, identifier: string, directory: string) {
  stop.signal.throwIfAborted();
  const unexpected = await administrative("Inspect loaded models", client.llm.listLoaded());
  if (unexpected.length) throw new MatrixStateError(`Unexpected loaded models before matrix load: ${unexpected.map(model => model.identifier).join(", ")}`);
  activeIdentifier = identifier;
  await event("model_loading", { model: model.modelKey, identifier });
  const loadStarted = performance.now();
  let loadResult;
  try {
    loadResult = await cliLoad(model.modelKey, identifier, loadConfig);
  } catch (error) {
    const fallback = matrixCliFallbackKey(model);
    if (!fallback || error instanceof MatrixStateError || stop.signal.aborted
      || !/model not found|no model found/i.test(error instanceof Error ? error.message : String(error))) throw error;
    await event("model_alias_resolution", { model: model.modelKey, cli_key: fallback, verification: "GGUF file or unambiguous loaded variant identity must match before any benchmark" });
    loadResult = await cliLoad(fallback, identifier, loadConfig);
  }
  await writeFile(join(directory, "load-cli.log"), loadResult.stdout + loadResult.stderr, "utf8");
  const loaded = await client.llm.model(identifier);
  const actual = await administrative("Read loaded profile", loaded.getLoadConfig());
  const info = await administrative("Read loaded model identity", loaded.getModelInfo());
  await saveJson(join(directory, "load.json"), {
    model, info, load_seconds: (performance.now() - loadStarted) / 1000,
    profile: {
      contextLength: actual.contextLength, maxParallelPredictions: actual.maxParallelPredictions,
      gpu: actual.gpu, gpuStrictVramCap: actual.gpuStrictVramCap,
      offloadKVCacheToGpu: actual.offloadKVCacheToGpu, flashAttention: actual.flashAttention,
      speculativeDraftMtp: actual.speculativeDraftMtp, speculativeDraftSimple: actual.speculativeDraftSimple,
    },
  });
  const verification = verifyMatrixModel(model, info, inventory.models);
  await saveJson(join(directory, "verification.json"), verification);
  if (actual.contextLength !== contextLength || actual.maxParallelPredictions !== 1
    || (actual.gpu?.ratio !== 1 && actual.gpu?.ratio !== "max")
    || actual.gpuStrictVramCap === true
    || actual.speculativeDraftMtp || actual.speculativeDraftSimple) {
    throw new ModelVerificationError(`Loaded settings do not match the requested full-GPU benchmark profile: ${model.modelKey}`);
  }
  await health(wikiUrl);
  await event("model_loaded", { model: model.modelKey, load_seconds: (performance.now() - loadStarted) / 1000 });
}
async function removeFailedLoad() {
  if (!activeIdentifier) return;
  const loaded = await administrative("Inspect failed load", client.llm.listLoaded());
  if (loaded.some(model => model.identifier === activeIdentifier)) await unloadActive();
  else activeIdentifier = undefined;
}

try {
  await mkdir(outputDirectory, { recursive: false });
  outputCreated = true;
  await health(wikiUrl);
  await health(controlUrl);
  for (const [url, key] of [[wikiUrl, wikiKey], [controlUrl, controlKey]]) {
    const response = await fetch(`${url}/api/tags`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Gateway authentication/preflight failed at ${url}: HTTP ${response.status}`);
  }
  const initialModels = await administrative("Snapshot initial models", client.llm.listLoaded());
  if (requireEmptyInitial && initialModels.length) {
    throw new MatrixStateError("Matched benchmark requires an empty LM Studio state; refusing to unload unrelated models");
  }
  for (const model of initialModels) {
    const info = await model.getModelInfo();
    initial.push({ key: info.modelKey, identifier: model.identifier, config: await model.getLoadConfig() });
  }
  await saveJson(join(outputDirectory, "inventory.json"), inventory);
  const git = await execute("git", ["rev-parse", "HEAD"], { cwd: root });
  await saveJson(join(outputDirectory, "settings.json"), {
    started, git_head: git.stdout.trim(), model_count: models.length, models: models.map(model => model.modelKey),
    load_profile: loadConfig, timeout_seconds: timeoutSeconds, load_timeout_seconds: loadTimeoutSeconds,
    temperature, num_predict: numPredict, reasoning_budget: null, wikiUrl, controlUrl,
    workflow: process.env.MATRIX_WORKFLOW ?? "Configured gateway workflow; not asserted by this runner",
    gateway_image: process.env.MATRIX_GATEWAY_IMAGE,
    gateway_container: gatewayContainer,
    initial_models: initial.map(model => ({ key: model.key, identifier: model.identifier })),
    semantic_grading: "Research and common-sense answers require manual review; HA arguments are graded exactly",
    model_management: "Authorized local LM Studio CLI; SDK is used for read-only profile inspection",
    kv_cache_placement: "Inherited from saved LM Studio load settings and recorded per model",
    model_verification: "Canonical GGUF file identity or unambiguous loaded variant identity; aggregate byte counts are diagnostic only",
    production_configuration_changed: false,
  });
  await event("matrix_started", { model_count: models.length, outputDirectory });
  const modelsBeforeUnload = await administrative("Inspect initial models for unload", client.llm.listLoaded());
  if (requireEmptyInitial && modelsBeforeUnload.length) {
    throw new MatrixStateError("Models appeared before matched benchmark loading; refusing to unload them");
  }
  for (const model of modelsBeforeUnload) {
    await execute(cli, ["unload", model.identifier], { cwd: root, timeout: 120_000 });
  }
  modelLoop: for (const [index, model] of models.entries()) {
    stop.signal.throwIfAborted();
    const directory = join(outputDirectory, matrixDirectoryName(index, model.modelKey));
    await mkdir(directory);
    const identifier = `matrix-${process.pid}-${index + 1}`;
    const cases = matrixCases(identifier, { temperature, num_predict: numPredict });
    await saveSummary("running", { model: model.modelKey, phase: "loading" });
    try {
      await load(model, identifier, directory);
    } catch (error) {
      if (stop.signal.aborted || error instanceof MatrixStateError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const verificationFailed = error instanceof ModelVerificationError;
      await event(verificationFailed ? "model_verification_failed" : "model_load_failed", { model: model.modelKey, error: message });
      await saveJson(join(directory, verificationFailed ? "verification-error.json" : "load-error.json"), { model, error: message });
      for (const test of cases) cells.push({
        model: model.modelKey, directory, case: test.label,
        execution_status: verificationFailed ? "verification_failed" : "load_failed", grade: "not_run", error: message,
      });
      await removeFailedLoad();
      await saveSummary("running");
      continue;
    }
    let reloadRequired = false;
    for (const [caseIndex, test] of cases.entries()) {
      stop.signal.throwIfAborted();
      if (reloadRequired) {
        try {
          await unloadActive();
          await load(model, identifier, directory);
        } catch (error) {
          if (stop.signal.aborted || error instanceof MatrixStateError) throw error;
          const message = error instanceof Error ? error.message : String(error);
          await event("model_recovery_failed", { model: model.modelKey, error: message });
          await saveJson(join(directory, "recovery-error.json"), { error: message });
          for (const pending of cases.slice(caseIndex)) {
            cells.push({ model: model.modelKey, directory, case: pending.label, execution_status: "recovery_failed", grade: "not_run", error: message });
          }
          await removeFailedLoad();
          await saveSummary("running");
          continue modelLoop;
        }
        reloadRequired = false;
      }
      const start = new Date().toISOString();
      await event("case_started", { model: model.modelKey, case: test.label });
      await saveSummary("running", { model: model.modelKey, case: test.label, start });
      const cell: Cell = { model: model.modelKey, directory, case: test.label, execution_status: "error", grade: "not_run" };
      const cellStarted = performance.now();
      try {
        const result = await runBenchmark(test.gateway === "wiki" ? wikiUrl : controlUrl,
          test.gateway === "wiki" ? wikiKey : controlKey, test.body,
          { timeoutMs: timeoutSeconds * 1000, signal: stop.signal });
        cell.http_status = result.output.status;
        cell.wall_seconds = result.output.wall_seconds;
        cell.answer = result.output.answer;
        const success = result.output.status === 200 && result.output.done_reason !== "error" && !result.output.error;
        cell.execution_status = success ? "completed" : "http_or_model_error";
        const grade = success && test.label === "ha-control"
          ? gradeHaToolCall(result.output.status, result.response)
          : { status: success ? "needs_review" : "not_run" };
        cell.grade = grade.status;
        if (!success) {
          cell.error = result.output.error ?? `HTTP ${result.output.status}, done_reason=${result.output.done_reason}`;
          reloadRequired = true;
        }
        await saveJson(join(directory, `${test.label}.json`), {
          model_key: model.modelKey, request: test.body, ...result, grade,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        cell.execution_status = error instanceof BenchmarkTimeoutError ? "timeout" : "error";
        cell.error = message;
        cell.wall_seconds = Math.round((performance.now() - cellStarted) / 1000);
        reloadRequired = true;
        await saveJson(join(directory, `${test.label}.json`), { model_key: model.modelKey, request: test.body, error: message, execution_status: cell.execution_status });
      }
      const end = new Date().toISOString();
      await saveJson(join(directory, `${test.label}-window.json`), { start, end });
      cells.push(cell);
      await saveSummary("running", { model: model.modelKey, case: test.label, completed: true });
      await event("case_completed", { ...cell, answer: undefined });
      try {
        const logArgs = gatewayContainer
          ? ["logs", "--since", start, "--until", end, "--timestamps", gatewayContainer]
          : ["compose", "logs", "--since", start, "--until", end, "--timestamps", "--no-color", "home-assistant-gateway"];
        const logs = await execute("docker", logArgs, {
          cwd: root, timeout: 30_000, maxBuffer: 32 * 1024 * 1024,
        });
        await writeFile(join(directory, `${test.label}-gateway.log`), logs.stdout, "utf8");
      } catch (error) {
        await event("log_capture_failed", { model: model.modelKey, case: test.label, error: error instanceof Error ? error.message : String(error) });
      }
      stop.signal.throwIfAborted();
    }
    await unloadActive();
  }
  finished = true;
} catch (error) {
  console.error(error);
  if (outputCreated) {
    await event("matrix_failed", { error: error instanceof Error ? error.message : String(error) });
  }
  process.exitCode = 1;
} finally {
  try {
    await removeFailedLoad();
    const stillLoaded = await administrative("Inspect models before restoration", client.llm.listLoaded());
    for (const model of initial) {
      if (stillLoaded.some(loaded => loaded.identifier === model.identifier)) continue;
      await cliLoad(model.key, model.identifier, model.config, false);
    }
    if (outputCreated) {
      const hasErrors = cells.some(cell => cell.execution_status !== "completed");
      const state = finished ? hasErrors ? "completed_with_errors" : "completed" : stop.signal.aborted ? "interrupted" : "failed";
      await saveSummary(state);
      await event("matrix_finished", { state, restored_models: initial.map(model => model.identifier) });
    }
  } catch (error) {
    console.error("Failed to restore the initial model state:", error);
    process.exitCode = 1;
    if (outputCreated) {
      await saveSummary("restoration_failed");
      await event("restoration_failed", { error: error instanceof Error ? error.message : String(error) });
    }
  } finally {
    await lock.close();
    await unlink(lockPath);
  }
}

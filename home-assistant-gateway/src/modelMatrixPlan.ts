import { createHash } from "node:crypto";
import { z } from "zod";
import type { LLMLoadModelConfig } from "@lmstudio/sdk";
import { researchBenchmarkBody, type BenchmarkBody, type BenchmarkOptions } from "./benchmarkClient.js";

const modelSchema = z.object({
  type: z.string(),
  modelKey: z.string().min(1),
  path: z.string().min(1),
  indexedModelIdentifier: z.string().optional(),
  sizeBytes: z.number().nonnegative(),
  architecture: z.string().optional(),
  paramsString: z.string().optional(),
  maxContextLength: z.number().optional(),
  quantization: z.object({ name: z.string(), bits: z.number().optional() }).optional(),
  deviceIdentifier: z.string().nullable().optional(),
});
const inventorySchema = z.array(z.object({
  model: modelSchema,
  variants: z.array(modelSchema).optional(),
}));
export type MatrixModel = z.infer<typeof modelSchema>;
export type MatrixCase = { label: string; gateway: "wiki" | "control"; body: BenchmarkBody };

export function matrixInventory(raw: unknown, rawAllModels?: unknown): { models: MatrixModel[]; excluded: MatrixModel[] } {
  const inventory = inventorySchema.parse(raw);
  const unique = new Map<string, MatrixModel>();
  const expandedGroups = new Set<string>();
  for (const entry of inventory) {
    expandedGroups.add(entry.model.modelKey);
    for (const model of entry.variants?.length ? entry.variants : [entry.model]) {
      if (!unique.has(model.modelKey)) unique.set(model.modelKey, model);
    }
  }
  if (rawAllModels !== undefined) {
    for (const model of z.array(modelSchema).parse(rawAllModels)) {
      if (!expandedGroups.has(model.modelKey) && !unique.has(model.modelKey)) unique.set(model.modelKey, model);
    }
  }
  const models: MatrixModel[] = [];
  const excluded: MatrixModel[] = [];
  for (const model of unique.values()) {
    const basename = model.path.split(/[\\/]/).at(-1) ?? model.path;
    const auxiliary = /^(?:mmproj|mtp|draft)[-_.]/i.test(basename)
      || /^(?:mmproj|mtp|draft)[-_.]/i.test(model.modelKey);
    (model.type !== "llm" || model.deviceIdentifier || auxiliary ? excluded : models).push(model);
  }
  models.sort((a, b) => a.sizeBytes - b.sizeBytes || a.modelKey.localeCompare(b.modelKey));
  if (!models.length) throw new Error("No local language models were found in the downloaded inventory");
  return { models, excluded };
}

export function matrixCases(model: string, options: BenchmarkOptions): MatrixCase[] {
  const ha = researchBenchmarkBody(model, 'Use HassGetState to get the current state of "Desk lamp".', options);
  ha.tools = [{
    type: "function",
    function: {
      name: "HassGetState",
      description: "Get the current state of a Home Assistant entity by name.",
      parameters: {
        type: "object",
        properties: { name: { type: "string", description: "The entity name supplied by the user." } },
        required: ["name"],
      },
    },
  }];
  return [
    { label: "ha-control", gateway: "control", body: ha },
    {
      label: "mariners", gateway: "wiki",
      body: researchBenchmarkBody(model, "/new /query Which active MLB teams have never been to the World Series?", options),
    },
    {
      label: "spice-girls", gateway: "wiki",
      body: researchBenchmarkBody(model, '/new /query Who are the Spice Girls (stage names in the form "[adjective] Spice" and real names) and what are their birthdays YYYY/MM/DD?', options),
    },
    {
      label: "car-wash", gateway: "wiki",
      body: researchBenchmarkBody(model, "/new /query should i drive or walk to the car wash?", options),
    },
  ];
}

export function gradeHaToolCall(status: number, response: Awaited<ReturnType<typeof import("./benchmarkClient.js").runBenchmark>>["response"]) {
  const calls = response.message?.tool_calls ?? [];
  const call = calls[0]?.function;
  const args = call?.arguments;
  const name = typeof args === "object" ? args.name : undefined;
  return {
    status: status === 200 && calls.length === 1 && call?.name === "HassGetState" && name === "Desk lamp" ? "pass" : "fail",
    tool_call_count: calls.length,
    tool_name: call?.name,
    argument_name: name,
    scope: "Synthetic tool emission only; no Home Assistant tools or devices were operated",
  };
}

export function matrixDirectoryName(index: number, key: string): string {
  const slug = key.replace(/[^a-zA-Z0-9._-]/g, "-").slice(0, 90);
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 8);
  return `${String(index + 1).padStart(2, "0")}-${slug}-${hash}`;
}

export function csvCell(value: unknown): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

export function matrixLoadArguments(key: string, identifier: string, config: LLMLoadModelConfig): string[] {
  const args = [
    "load", key, "--identifier", identifier,
    "--context-length", String(config.contextLength),
    "--parallel", String(config.maxParallelPredictions),
    "--gpu", String(config.gpu?.ratio ?? "max"),
    "--ttl", "3600", "-y",
    config.speculativeDraftMtp ? "--speculative-draft-mtp" : "--no-speculative-draft-mtp",
  ];
  if (config.speculativeDraftSimple && config.speculativeDraftModel) {
    args.push("--speculative-draft-simple", "--speculative-draft-model", config.speculativeDraftModel);
  }
  return args;
}

export function matrixCliFallbackKey(model: MatrixModel): string | undefined {
  return model.path !== model.modelKey ? model.path : undefined;
}

function normalizedIdentity(value: string): string {
  return value.replace(/\//g, "\\").toLowerCase();
}

function ggufIdentity(model: MatrixModel): string | undefined {
  for (const value of [model.indexedModelIdentifier, model.path]) {
    if (!value) continue;
    const path = value.includes("@") ? value.slice(value.indexOf("@") + 1) : value;
    if (/\.gguf$/i.test(path)) return normalizedIdentity(path);
  }
  return undefined;
}

function groupIdentity(model: MatrixModel): string {
  return normalizedIdentity(model.modelKey.split("@")[0]);
}

function sameVariant(expected: MatrixModel, candidate: MatrixModel): boolean {
  const expectedFile = ggufIdentity(expected);
  const candidateFile = ggufIdentity(candidate);
  return expectedFile && candidateFile
    ? expectedFile === candidateFile
    : normalizedIdentity(expected.modelKey) === normalizedIdentity(candidate.modelKey);
}

export class ModelVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelVerificationError";
  }
}

export function verifyMatrixModel(expected: MatrixModel, rawLoaded: unknown, inventory: MatrixModel[]) {
  const parsed = modelSchema.extend({ selectedVariant: z.string().min(1).optional() }).safeParse(rawLoaded);
  if (!parsed.success) {
    throw new ModelVerificationError(`Invalid loaded-model identity metadata for ${expected.modelKey}: ${parsed.error.message}`);
  }
  const loaded = parsed.data;
  const expectedFile = ggufIdentity(expected);
  const loadedFile = ggufIdentity(loaded);
  const expectedQuant = expected.quantization?.name.toUpperCase();
  const loadedQuant = loaded.quantization?.name.toUpperCase();
  if (expectedQuant && loadedQuant && expectedQuant !== loadedQuant) {
    throw new ModelVerificationError(`Wrong loaded quantization for ${expected.modelKey}: expected ${expectedQuant}, got ${loadedQuant}`);
  }
  const evidence = {
    expected_model_key: expected.modelKey,
    loaded_model_key: loaded.modelKey,
    expected_file: expectedFile,
    loaded_file: loadedFile,
    expected_quantization: expectedQuant,
    loaded_quantization: loadedQuant,
    inventory_bytes: expected.sizeBytes,
    loaded_bytes: loaded.sizeBytes,
    byte_counts_are_diagnostic_only: true,
  };
  if (expectedFile && loadedFile) {
    if (expectedFile !== loadedFile) {
      throw new ModelVerificationError(`Wrong loaded GGUF for ${expected.modelKey}: expected ${expectedFile}, got ${loadedFile}`);
    }
    return { method: "gguf_file_identity", ...evidence };
  }
  if (groupIdentity(expected) !== groupIdentity(loaded)) {
    throw new ModelVerificationError(`Wrong loaded model group for ${expected.modelKey}: got ${loaded.modelKey}`);
  }
  if (!expectedQuant || !loadedQuant) {
    throw new ModelVerificationError(`Cannot verify ${expected.modelKey}: loaded GGUF path and quantization evidence are incomplete`);
  }
  const selectedVariant = loaded.selectedVariant;
  if (selectedVariant) {
    const candidates = inventory.filter(candidate =>
      normalizedIdentity(candidate.modelKey) === normalizedIdentity(selectedVariant));
    if (candidates.length !== 1 || !sameVariant(expected, candidates[0])) {
      throw new ModelVerificationError(`Wrong or unknown selected variant for ${expected.modelKey}: ${selectedVariant}`);
    }
    if (candidates[0].quantization?.name.toUpperCase() !== loadedQuant) {
      throw new ModelVerificationError(`Selected variant contradicts loaded quantization for ${expected.modelKey}`);
    }
    return { method: "selected_variant_identity", selected_variant: selectedVariant, ...evidence };
  }
  const candidates = inventory.filter(candidate => groupIdentity(candidate) === groupIdentity(loaded)
    && candidate.quantization?.name.toUpperCase() === loadedQuant);
  const unique = new Map(candidates.map(candidate =>
    [ggufIdentity(candidate) ?? normalizedIdentity(candidate.modelKey), candidate]));
  const candidate = [...unique.values()][0];
  if (unique.size !== 1 || !candidate || !sameVariant(expected, candidate)) {
    throw new ModelVerificationError(`Cannot unambiguously verify the loaded ${loadedQuant} file for ${expected.modelKey}`);
  }
  return { method: "unique_group_quantization", ...evidence };
}

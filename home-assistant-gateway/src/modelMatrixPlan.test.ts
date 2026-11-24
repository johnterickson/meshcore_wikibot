import assert from "node:assert/strict";
import test from "node:test";
import { csvCell, matrixCases, matrixCliFallbackKey, matrixDirectoryName, matrixInventory, matrixLoadArguments, verifyMatrixModel } from "./modelMatrixPlan.js";

function model(modelKey: string, path = modelKey, sizeBytes = 100) {
  return { type: "llm", modelKey, path, sizeBytes };
}

test("matrix inventory expands every downloaded variant without duplicating group defaults", () => {
  const result = matrixInventory([
    { model: model("group"), variants: [model("group@q4", "group", 200), model("group@q6", "group", 300)] },
    { model: model("group@q4", "group", 200) },
    { model: model("small", "small", 100) },
  ]);
  assert.deepEqual(result.models.map(item => item.modelKey), ["small", "group@q4", "group@q6"]);
});

test("matrix includes ungrouped models omitted by lms ls --variants", () => {
  const result = matrixInventory(
    [{ model: model("group"), variants: [model("group@q4"), model("group@q6")] }],
    [model("group"), model("standalone"), model("standalone-mtp-capable")],
  );
  assert.deepEqual(result.models.map(item => item.modelKey),
    ["group@q4", "group@q6", "standalone", "standalone-mtp-capable"]);
});

test("matrix excludes only auxiliary files, embeddings, and remote models, not MTP-capable main models", () => {
  const result = matrixInventory([
    { model: model("qwen-distill-mtp-apex", "Publisher/Repo/Qwen.Distill-MTP.gguf") },
    { model: model("draft-head", "Publisher/Repo/mtp-Qwen-Q8_0.gguf") },
    { model: model("vision", "Publisher/Repo/mmproj-Q8_0.gguf") },
    { model: { ...model("embedding"), type: "embedding" } },
    { model: { ...model("remote"), deviceIdentifier: "other-device" } },
  ]);
  assert.deepEqual(result.models.map(item => item.modelKey), ["qwen-distill-mtp-apex"]);
  assert.equal(result.excluded.length, 4);
  assert.throws(() => matrixInventory([{ model: { modelKey: "missing-fields" } }]));
  assert.throws(() => matrixInventory([]), /No local language models/);
});

test("four matrix questions use fresh context and preserve the established exact prompts", () => {
  const cases = matrixCases("model", { temperature: 0.2, num_predict: 2048 });
  assert.deepEqual(cases.map(item => item.label), ["ha-control", "mariners", "spice-girls", "car-wash"]);
  assert.equal(cases[3].body.messages[0].content, "/new /query should i drive or walk to the car wash?");
  assert.match(cases[1].body.messages[0].content, /never been to the World Series/);
  assert.match(cases[2].body.messages[0].content, /\[adjective\] Spice/);
  for (const item of cases) {
    assert.equal(item.body.messages.length, 1);
    assert.equal(item.body.model, "model");
    assert.deepEqual(item.body.options, { temperature: 0.2, num_predict: 2048 });
    assert.equal(item.body.stream, false);
    if (item.gateway === "wiki") assert.equal(item.body.tools, undefined);
  }
  assert.equal(cases[0].body.tools?.length, 1);
  assert.equal(cases[0].body.tools?.[0].function.name, "HassGetState");
});

test("zero-temperature comparisons preserve zero for all four benchmark requests", () => {
  const baseline = matrixCases("model", { temperature: 0.2, num_predict: 2048 });
  const comparison = matrixCases("model", { temperature: 0, num_predict: 2048 });
  assert.equal(comparison.length, 4);
  for (const [index, item] of comparison.entries()) {
    assert.deepEqual(item, {
      ...baseline[index],
      body: { ...baseline[index].body, options: { temperature: 0, num_predict: 2048 } },
    });
  }
});

test("result directory names cannot escape output paths and distinguish slug collisions", () => {
  const first = matrixDirectoryName(0, "qwen/a@q4");
  assert.doesNotMatch(first, /[\\/:@]/);
  assert.notEqual(first, matrixDirectoryName(0, "qwen-a-q4"));
  assert.equal(first, matrixDirectoryName(0, "qwen/a@q4"));
  assert.equal(csvCell('a,"b"\nc'), '"a,""b""\nc"');
});

test("CLI loading selects the exact quantization and disables MTP for the standard profile", () => {
  const args = matrixLoadArguments("qwen@q4_k_m", "matrix-1", {
    contextLength: 32768, maxParallelPredictions: 1, gpu: { ratio: "max" }, speculativeDraftMtp: false,
  });
  assert.equal(args[1], "qwen@q4_k_m");
  assert.ok(args.includes("--no-speculative-draft-mtp"));
  assert.ok(!args.includes("--no-engine-config-file"));
  assert.equal(args[args.indexOf("--context-length") + 1], "32768");
  assert.equal(args[args.indexOf("--parallel") + 1], "1");
  assert.equal(args[args.indexOf("--gpu") + 1], "max");
});

test("grouped CLI aliases have a verified fallback while standalone aliases do not change", () => {
  assert.equal(matrixCliFallbackKey(model("nvidia/nemotron@q6_k", "nvidia/nemotron")), "nvidia/nemotron");
  assert.equal(matrixCliFallbackKey(model("spark")), undefined);
});

function variant(key = "qwen/group@q4_k_m", file = "community/Qwen/Qwen-Q4_K_M.gguf", quant = "Q4_K_M") {
  return {
    ...model(key, "qwen/group", 22_069_769_172),
    indexedModelIdentifier: `qwen/group@${file}`,
    quantization: { name: quant },
  };
}

test("the same Empero GGUF passes despite package-versus-loaded byte accounting", () => {
  const path = "empero-ai/Qwen3.8-35B-A3B-Distill-GGUF/Qwen3.8-35B-A3B-Q4_K_M.gguf";
  const expected = {
    ...model("qwen3.8-35b-a3b-distill", path, 22_612_746_464),
    indexedModelIdentifier: path, quantization: { name: "Q4_K_M" },
  };
  const loaded = { ...expected, sizeBytes: 21_713_462_944 };
  const result = verifyMatrixModel(expected, loaded, [expected]);
  assert.equal(result.method, "gguf_file_identity");
  assert.equal(result.byte_counts_are_diagnostic_only, true);
});

test("the grouped Qwen3.6 selected variant passes despite unequal byte counters", () => {
  const expected = variant("qwen/qwen3.6-35b-a3b@q4_k_m");
  const loaded = {
    ...model("qwen/qwen3.6-35b-a3b", "qwen/qwen3.6-35b-a3b", 21_166_947_156),
    selectedVariant: expected.modelKey, quantization: { name: "Q4_K_M" },
  };
  assert.equal(verifyMatrixModel(expected, loaded, [expected]).method, "selected_variant_identity");
});

test("GGUF identity normalizes Windows separators and case, not just basenames", () => {
  const expected = variant();
  const loaded = {
    ...expected, modelKey: "different-display-alias",
    indexedModelIdentifier: "COMMUNITY\\QWEN\\QWEN-Q4_K_M.GGUF",
  };
  assert.equal(verifyMatrixModel(expected, loaded, [expected]).method, "gguf_file_identity");
  assert.throws(() => verifyMatrixModel(expected, {
    ...loaded, indexedModelIdentifier: "other-publisher/Qwen/Qwen-Q4_K_M.gguf",
  }, [expected]), /Wrong loaded GGUF/);
});

test("matching bytes cannot hide a wrong file or wrong Nemotron quantization", () => {
  const expected = variant("nvidia/nemotron@q6_k", "community/Nemotron/Nemotron-Q6_K.gguf", "Q6_K");
  const wrongQuant = {
    ...model("nvidia/nemotron", "nvidia/nemotron", expected.sizeBytes),
    quantization: { name: "Q4_K_M" },
  };
  assert.throws(() => verifyMatrixModel(expected, wrongQuant, [expected]), /Wrong loaded quantization/);
  assert.throws(() => verifyMatrixModel(expected, {
    ...expected, indexedModelIdentifier: "other/Nemotron/Nemotron-Q6_K.gguf",
  }, [expected]), /Wrong loaded GGUF/);
});

test("missing selectedVariant requires exactly one known group-and-quant file", () => {
  const expected = variant();
  const loaded = { ...model("qwen/group"), quantization: { name: "Q4_K_M" } };
  assert.equal(verifyMatrixModel(expected, loaded, [expected]).method, "unique_group_quantization");
  const duplicateQuant = variant("qwen/group@other-q4", "other/Qwen/Qwen-Q4_K_M.gguf");
  assert.throws(() => verifyMatrixModel(expected, loaded, [expected, duplicateQuant]), /unambiguously verify/);
  assert.throws(() => verifyMatrixModel(expected, { ...model("qwen/group") }, [expected]), /evidence are incomplete/);
  assert.throws(() => verifyMatrixModel(expected, {
    ...model("other/group"), quantization: { name: "Q4_K_M" },
  }, [expected]), /Wrong loaded model group/);
});

test("a wrong or unknown selectedVariant is rejected even with the same quant label", () => {
  const expected = variant();
  const other = variant("qwen/group@other-q4", "other/Qwen/Qwen-Q4_K_M.gguf");
  const loaded = {
    ...model("qwen/group"), quantization: { name: "Q4_K_M" }, selectedVariant: other.modelKey,
  };
  assert.throws(() => verifyMatrixModel(expected, loaded, [expected, other]), /Wrong or unknown selected variant/);
  assert.throws(() => verifyMatrixModel(expected, {
    ...loaded, selectedVariant: "qwen/group@not-downloaded",
  }, [expected]), /Wrong or unknown selected variant/);
});

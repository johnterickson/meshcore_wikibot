import { benchmarkJson, researchBenchmarkBody, runBenchmark } from "./benchmarkClient.js";

const args = process.argv.slice(2);
const model = args.shift();
if (!model) {
  console.error("Usage: node dist/benchmark.js <model> [--question text] [--num-predict n] [--temperature n] [--reasoning-budget n]");
  process.exit(2);
}

function option(name: string, fallback: string): string {
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}

const question = option("--question", "");
if (!question) {
  console.error("--question is required");
  process.exit(2);
}
const numPredict = Number(option("--num-predict", "2048"));
const temperature = Number(option("--temperature", "0.2"));
const reasoningBudgetValue = option("--reasoning-budget", "");
const reasoningBudget = reasoningBudgetValue === "" ? undefined : Number(reasoningBudgetValue);
const gatewayUrl = process.env.GATEWAY_URL ?? "http://localhost:8080";
const apiKey = process.env.GATEWAY_API_KEY;
if (!apiKey) throw new Error("GATEWAY_API_KEY is required");

const body = researchBenchmarkBody(model, question, {
  temperature,
  num_predict: numPredict,
  ...(reasoningBudget === undefined ? {} : { reasoning_budget: reasoningBudget }),
});
const { output } = await runBenchmark(gatewayUrl, apiKey, body);
console.log(benchmarkJson(output));
if (output.status < 200 || output.status >= 300) process.exitCode = 1;
# Offline Wikipedia AI stack

This project runs a fully local Wikipedia research and Home Assistant stack:

- Kiwix Serve reads every `.zim` archive under `ZIM_PATH`.
- LocalWiki MCP exposes `wiki_search`, `wiki_sections`, and `wiki_fetch` over internal authenticated HTTP.
- The public Ollama-compatible gateway uses Inkling on Strata to orchestrate grounded Wikipedia research.
- The private Ollama-compatible gateway translates Home Assistant tools to Strata's OpenAI-compatible API and verifies state-changing actions.

OpenZIM MCP is no longer part of the active Compose graph. Its commented block remains in `compose.yaml` only as historical configuration. LocalWiki MCP is the sole Wikipedia tool service.

## Architecture

```text
Home Assistant / API client
	   |
	   +-- :11435 wiki gateway -- Strata OpenAI API (Inkling)
	   |                              |
	   |                        research tools
	   |                              |
	   |                    LocalWiki MCP (internal)
	   |                              |
	   |                            Kiwix
	   |
	   +-- :11436 control gateway -- Strata OpenAI API (same Inkling)
						   |
					   Home Assistant tools
```

The two gateway listeners share one abort-aware FIFO mutex. Wiki research and device control therefore never run the shared model concurrently.

## Start

Docker Desktop must use the WSL 2 backend. Verify GPU access:

```powershell
docker run --rm --gpus all nvidia/cuda:12.8.0-base-ubuntu24.04 nvidia-smi
```

Copy `.env.example` to the ignored `.env`, set independent random gateway keys, set the LocalWiki bearer token, and point `ZIM_PATH` at the archive directory. The environment variable is still named `OPENZIM_MCP_AUTH_TOKEN` for compatibility, but it now protects LocalWiki MCP.

The official shared backend is **Inkling-2-Mini UD-Q4_K_XL on Strata**, model alias `inkling-2-mini-ud-q4_k_xl`, at 32,768 context and one slot. Both gateways use it directly; LM Studio and its generator plugin are not required. Keep `INFERENCE_BACKEND=strata`, `STRATA_BASE_URL=http://host.docker.internal:8080/v1`, and `HOME_ASSISTANT_MODEL=inkling-2-mini-ud-q4_k_xl` in `.env`.

Strata is managed by a separate Compose project, not this repository's Compose graph. Start that deployment first. On the current workstation:

```powershell
docker compose -f D:\src\4gbVramStrata\compose.inkling.yaml --env-file D:\src\4gbVramStrata\.env.inkling up -d
Invoke-RestMethod http://localhost:8080/v1/models
```

Then start the Wikipedia/HA stack:

```powershell
docker compose pull
docker compose up -d --build
docker compose ps
```

Active endpoints:

| Service | URL | Exposure |
| --- | --- | --- |
| Kiwix | `http://localhost:8081` | Host loopback only |
| Strata API | `http://localhost:8080/v1` | Separate Docker project, host loopback only |
| Public wiki gateway | `http://localhost:11435` | LAN, API key required under `/api` |
| Private HA control gateway | `http://localhost:11436` | LAN, separate API key required |

LocalWiki MCP is intentionally not published to a host port. The gateway reaches it at `http://localwiki-mcp:8080/mcp` on the Compose network.

The gateways listen on all host interfaces. Use `http://<lan-ip>:11435` and `http://<lan-ip>:11436` from Home Assistant. Strata must accept connections from `host.docker.internal`. Never expose Strata or the private control gateway to untrusted networks.

### Startup after a reboot

Strata and the Wikipedia/HA containers use `restart: unless-stopped`. On the current workstation, Docker Desktop uses WSL 2 and is configured to start at Windows sign-in. Running containers therefore restart when Docker Desktop starts after sign-in; this is **not** an unattended pre-login boot service. A container explicitly stopped by the user stays stopped until started again. No Windows startup or Strata restart settings were changed by the backend switch.

Verify after sign-in with `docker ps` and both gateway `/health` endpoints. Both should report `backend: strata`. Strata's first model load may take time; gateways report unhealthy until its API is available and recover without needing LM Studio.

## Models

**Inkling/Strata is the official shared default as of November 26, 2026.** Across three matched-workflow four-case trials it delivered 12/12 required-task passes, versus Qwen Q4's 5/12. The car-wash answers remain overlong/caveated, and these four fixed prompts do not establish general reliability. See the [updated benchmark report](test-runs/2026-11-03-model-benchmark-summary.md).

LM Studio remains an explicit alternative for comparisons: set `INFERENCE_BACKEND=lmstudio`, set `HOME_ASSISTANT_MODEL` to the exact loaded native identifier, and start its server on port 1234 with network access. Nemotron and Spark were qualified on earlier workflows, not the current production choice.

`spark-x2.6-4b` Q4_K_M was tested on 2026-11-02 at 32,768 context and parallel 1. It returned the correct Mariners answer set in 233 seconds (with an overcautious completeness caveat and evidence fallback), all five Spice Girls names and birthdays in 165 seconds, and the exact synthetic HA tool call in 3.546 seconds. These are single runs, not a reliability study or a controlled speed comparison with older models. The gateway now uses `@lmstudio/sdk` 2.1.0 to resolve a protocol mismatch with the installed LM Studio server. See [the experiment details](MODEL_EXPERIMENTS.md#spark-x26-4b-2026-11-02) and [saved results](test-runs/2026-11-02-spark26/).

Qwen3.8 Distill 4B Q4_K_M is fastest at 8,192 context, parallel 1, with GPU KV enabled, but it is not the shared default because it failed the Mariners predicate. `granite-4.2-8b` runs at 12,288 context but requires partial GPU offload. Detailed results and saved artifacts are in `MODEL_EXPERIMENTS.md`, `manual_runs/`, and `test-runs/`.

The gateway defaults to temperature 0.2, a 2,048-token prediction limit, and at most 24 prediction rounds. Common sampling options can be overridden per request. The optional `options.reasoning_budget` extension maps through the selected backend adapter and is unset by default. Tool arguments and bounded metadata are logged; article bodies are not.

## Home Assistant

Add two **Ollama** integration instances in Home Assistant:

| Setting | Public Wikipedia agent | Private control agent |
| --- | --- | --- |
| Name | Offline Wikipedia | Private Home Control |
| URL | `http://<this-computer-lan-ip>:11435` | `http://<this-computer-lan-ip>:11436` |
| API key | `HOME_ASSISTANT_GATEWAY_API_KEY` | `HOME_ASSISTANT_CONTROL_GATEWAY_API_KEY` |
| Model | `inkling-2-mini-ud-q4_k_xl` | `inkling-2-mini-ud-q4_k_xl` |
| Control Home Assistant | Off | On |

When migrating existing integrations from LM Studio, reselect `inkling-2-mini-ud-q4_k_xl` in both Home Assistant agents; an explicitly supplied old model identifier is not remapped by the gateway.

Route the public room only to Offline Wikipedia and the private room only to Private Home Control. Enforce that allowlist in Home Assistant or the chat bridge because the inference backend does not receive trustworthy room identity. Use independent random API keys, firewall port 11436 to Home Assistant, and expose only carefully selected entities to the private agent.

The public endpoint rejects client-supplied tools. The private endpoint receives Home Assistant tools but never receives the wiki prompt or tools. `HOME_ASSISTANT_CONTROL_GATEWAY_API_KEY` falls back to the public key for compatibility; use a distinct key in production. Home Assistant's `num_ctx`, `keep_alive`, and `think` values are not forwarded because model context, residency, and reasoning are controlled by the inference server.

The control gateway enforces exact action semantics: open, close, stop, pause, toggle, on, and off are never substituted for one another. A tool request alone is not treated as success. The gateway reads Home Assistant's `data.success` and `data.failed`, requires `HassGetState` verification after state changes, and rechecks moving covers up to three observations. Its final success or unconfirmed-state message is generated deterministically from observed state rather than model confidence.

The example MeshCore automation in `scripts/ha.automation.yml` consumes signed raw contact events. Shared-room messages expose the room server as the transport sender, while `txt_type: 2` includes the first eight hex characters of the participant's public key in `signature`. The automation keys each conversation by room public key plus participant signature, routes the private room public key to HA control, and replies through the room server. Known signatures map to contact names for a visible `@name` prefix; unknown participants fall back to `@<signature>`. Exact `help` and `/help` requests bypass the `[thinking]` message. Replies remain within 100 characters and are paced ten seconds apart, beyond the observed MeshCore ACK timeout, for reliable radio delivery.

## Research

`/query` runs one tool-using Wikipedia researcher and returns its grounded answer directly, without a parent planning or final-synthesis prediction. `/map` retains a parent planner with three request-scoped tools:

- `research_list` discovers and stores canonical set members behind a dataset handle.
- `research_map` applies one field-preserving question to every stored member.
- `research_reduce` reviews, repairs, and reduces the complete map.

Research has two explicit modes:

- `/query` is the default for a single subject or an aggregate set-filter question. It preserves client system instructions, retained conversation references, and requested sampling settings.
- `/map` runs membership-only discovery followed by per-item mapping and reduction.
- `/new` discards earlier conversation history and composes with either mode.
- `help` or `/help` returns the local command summary without invoking the model.

Examples:

```text
/new /query Was George H. W. Bush left-handed?
/new /query Which active MLB teams have never appeared in the World Series?
/new /map Who are the Spice Girls and what are their birthdays?
```

The query researcher first seeks authoritative aggregate evidence for set-filter questions rather than enumerating every entity unnecessarily. Attribute-oriented `/map` uses membership-only discovery so aliases and requested fields cannot become accidental list members.

Each researcher receives LocalWiki's MCP tool names, descriptions, and JSON schemas dynamically. The gateway no longer redefines `wiki_fetch` parameters, so `section_id`, `section_page`, and the returned `next` pointer pass through unchanged. LocalWiki returns focused errors for missing paths, invalid sections, and out-of-range pages.

Fetched Markdown is block-aware, preserves internal article links, keeps table rows intact, and repeats headers when tables span pages. Only successful, nonempty `wiki_fetch` content counts as evidence. Full evidence is retained in request-scoped server memory for grounding and fallback synthesis; no new persistent store or retrieval endpoint is exposed. Parent, list extraction, discovery context, review, and reduction receive grounded answers plus deduplicated article-path/section/page citations, not raw passages. Citations identify successful fetch arguments because LocalWiki does not return canonical source URLs.

Empty or malformed researcher answers are synthesized again from collected evidence. Transient inference failures reacquire the model and retry the researcher once. When `/query` produces an answer without fetched evidence, its existing retry supplies explicit verification feedback instead of repeating the same prompt. `/query` returns an explicit error when research fails, rather than an unsupported successful answer. `/map` parent inference also retries once; if synthesis still fails, the gateway returns the latest grounded researcher answer instead of losing completed research. Raw SDK failures are logged internally and replaced with a stable public message. Removing the parent does not bound over-research or introduce a separate common-sense/no-evidence route; Wikipedia grounding remains required.

For `/map`, reduction assesses every requested field on every record. Omitted or unsatisfied assessments become deterministic repairs. The repair budget scales with record-field cells from 8 to 24 calls; review output is capped between 1,536 and 4,096 tokens. Researchers and repairs remain serial because the model runs at parallel 1.

The public compatibility surface includes `/api/chat`, `/api/tags`, `/api/show`, `/api/version`, and `/api/ps`. Bearer authentication and `x-api-key` are supported. Streaming requests receive Ollama-compatible NDJSON progress in `message.thinking`, followed by one final `done:true` record. Non-streaming requests receive one JSON response.

## Verify and operate

```powershell
Invoke-RestMethod http://localhost:8080/v1/models
Invoke-RestMethod http://localhost:8081/catalog/v2/entries
Invoke-RestMethod http://localhost:11435/health
Invoke-RestMethod http://localhost:11436/health
docker compose logs -f home-assistant-gateway localwiki-mcp
```

Run the reproducible gateway benchmark from the container. It intentionally has no response-header deadline because local multi-round inference can take more than five minutes.

```powershell
docker compose exec -T home-assistant-gateway `
	node dist/benchmark.js inkling-2-mini-ud-q4_k_xl --question "<question>" --num-predict 2048 --temperature 0.2
```

Benchmark JSON escapes non-ASCII characters so PowerShell redirection and `Tee-Object` preserve output without code-page corruption. JSON parsers decode those escapes back to the original text.

Future candidate comparisons should use the standing [test matrix](TEST_CASES.md), including the common-sense question "should i drive or walk to the car wash?" alongside Wikipedia research and HA tool calling. Its expected answer is to drive because the car must be brought to the wash; Wikipedia evidence is not required for that case.

The [November 3 benchmark executive summary and full results](test-runs/2026-11-03-model-benchmark-summary.md) reviews all 27 original model entries with the corrected Qwen reruns, successful Nemotron Q6_K retry, and separate Qwen temperature-zero comparison. It covers 120 effective cases, separates answer quality from execution/compatibility failures, and identifies three provisional recommendations and prioritized follow-up experiments.

To benchmark every downloaded local language-model quantization sequentially:

```powershell
.\scripts\benchmark-all-models.ps1 -DryRun
.\scripts\benchmark-all-models.ps1
```

The native runner requires Node 22+ and the LM Studio CLI. It builds the gateway benchmark client locally and reads authentication from the ignored `.env` without printing keys. It requires LM Studio-backed gateways and rejects the Strata production endpoints before any model loading/unloading. Use the matched launcher below, or point `MATRIX_WIKI_URL` and `MATRIX_CONTROL_URL` at isolated native gateways; do not switch production just to benchmark. It snapshots the downloaded inventory, includes every quantization variant, excludes embeddings/projectors/standalone draft heads, and tests smaller downloads first. The authorized local CLI loads/unloads models; the SDK reads their identities and profiles without requiring guest model-management permissions. Each model is explicitly loaded with 32,768 context, parallel 1, full GPU offload with RAM spill allowed, and MTP disabled. KV placement and other saved load settings are inherited from LM Studio and recorded per model. Sampling remains temperature 0.2 with a 2,048-token prediction limit; reasoning budget is unset. It does not silently lower the profile for a model that fails to load.

Before benchmarking, the runner verifies canonical GGUF file identity or an unambiguous loaded variant from the inventory and quantization metadata. It rejects wrong files, wrong quantizations, and ambiguous group aliases. Inventory/package byte counts and loaded-model byte counts are retained as diagnostics, not compared for equality; they can account for different assets. Each accepted model has a `verification.json` explaining the evidence used. Verification rejections are labeled `verification_failed` and saved in `verification-error.json`, separately from genuine `load_failed` errors.

For the selected-quant/lower-temperature follow-up:

```powershell
.\scripts\benchmark-quant-temperature.ps1 -DryRun
.\scripts\benchmark-quant-temperature.ps1
```

This runs Nemotron Nano 4B Q6_K at the original temperature 0.2, then Qwen3.8 Distill 4B Q4_K_M, Q6_K, and Q8_0 at temperature 0.0, sequentially in separate `nemotron-q6-t02` and `qwen4-quants-t00` result folders under a fresh timestamped directory. All four questions, 32K context, full GPU offload, MTP disabled, and 20-minute question deadlines are unchanged. The exact Nemotron variant must pass verification; selecting it in LM Studio does not bypass the guard. Temperature zero is forwarded to HA and Wikipedia researchers without a default-value substitution. This is an exploratory single-run sweep, not a repeatability measurement; repeat finalists before concluding that quantization or temperature caused an improvement. Production temperature/model defaults are not changed.

The four cases are synthetic HA tool calling, Mariners, Spice Girls `/query`, and car wash `/query`. The synthetic HA case never executes tools or controls devices. HA arguments are graded exactly; research and common-sense responses are marked `needs_review`, not passed on keyword matches. The car-wash case still exercises the existing wiki gateway and its research prompt; no common-sense routing exception is introduced.

By default each question has a 20-minute total deadline, and each CLI load has a 10-minute deadline. Override with `-TimeoutSeconds`, `-LoadTimeoutSeconds`, `-ContextLength`, `-NumPredict`, or `-Temperature`. Use `-Models @("spark-x2.6-4b", "<exact-variant-key>")` to select models, or `-OutputDirectory "test-runs\<run-name>"` for a new named output folder. Question timeout/error cases are recorded, and the model is unloaded and reloaded before continuing; load/recovery failures are recorded for the remaining cases rather than silently skipped. Infrastructure/permission failures or an unverified CLI load cancellation stop the batch rather than risk overlapping inference.

Each timestamped run folder contains `inventory.json`, `settings.json`, live `status.json`, `runner.jsonl`, `summary.json`, `summary.csv`, and per-model responses, load profiles, and timestamp-bounded gateway logs. The runner temporarily owns model loading: avoid interactive LM Studio/HA requests during a run. It leaves `.env` unchanged and restores initially loaded model identities, context, parallelism, and GPU offload on normal completion or a graceful interrupt, inheriting other saved settings; if none were initially loaded, it leaves none loaded. A lock at `test-runs\.model-matrix.lock` prevents two matrix runners from starting together. After a force-kill, inspect that file's PID and confirm the runner has exited before removing the stale lock; force-kills cannot perform restoration.

The original all-model run remains under `test-runs/2026-11-02-model-matrix`. Its Qwen3.6 Q4_K_M and Empero Qwen3.8 35B Distill rejections came from the former byte-equality guard; corrected reruns are stored separately. Ternary Bonsai 2 27B was removed from the local inventory because it requires its own runtime fork; its original load failure is historical compatibility data, not a quality grade.

### Benchmark Strata directly

The harness can use Strata's OpenAI-compatible endpoint without LM Studio or a generator plugin:

```powershell
.\scripts\benchmark-strata.ps1
.\scripts\benchmark-strata.ps1 -Model "inkling-2-mini-ud-q4_k_xl" `
    -OutputDirectory "test-runs\my-strata-run"
```

Strata must already be serving the selected model, and the existing LocalWiki/Docker services must be healthy. The launcher builds a new gateway image and runs an isolated, automatically removed container on the existing Compose network. It does not recreate the production gateways, edit `.env`, publish benchmark listeners to the host, or load/unload/restart Strata. Both Wikipedia inference and synthetic HA tool emission go directly to Strata; Wikipedia retrieval still uses LocalWiki MCP.

The same four cases, serial research tools, per-stage token caps, temperature 0.2, and 20-minute question deadlines are retained. Override `-BaseUrl` (default `http://host.docker.internal:8080/v1`), `-Model`, `-Temperature`, `-NumPredict`, or `-TimeoutSeconds`. Use `-Cases @("ha-control", "car-wash")` for a focused run. An authenticated Strata server can read `STRATA_API_KEY` from the launcher's environment; the key is not written to evidence.

Inside Docker, the runner resolves `host.docker.internal` to its numeric IPv4 address and records both configured and actual endpoints. Strata permits IP-literal requests but can reject that hostname through DNS-rebinding protection. This uses the server's permitted address directly; no Host-header spoofing, allowlist changes, or authentication-policy changes are made.

Each fresh output directory contains settings, model file/alias/context metadata from Strata, status, summaries, per-case responses, and gateway/tool traces. HA is emission-only and never operates a device. Research/common-sense grades remain `needs_review` pending manual grading. The shared matrix lock prevents concurrent harness runs. A timeout or transport/cancellation failure stops the batch rather than restarting a shared model or assuming its inference has stopped; remaining cases are explicitly marked not run. After a force-kill, inspect the one-off Docker container as well as the lock's container-local PID before removing a stale lock.

Strata's GPU/KV placement and context-overflow policy are inherited, not asserted equivalent to the LM Studio full-GPU profile. In particular, LM Studio's per-request `truncateMiddle` override is unavailable on Strata and is logged explicitly; no shared server setting is changed. Reasoning budget is unset in the standard benchmark. For gateway requests that specify one, positive budgets map to `reasoning_budget_tokens` with medium reasoning effort; zero disables thinking because Strata's numeric zero means *unlimited*, not zero reasoning.

For separately configured gateway instances, `INFERENCE_BACKEND=strata`, `STRATA_BASE_URL` (including `/v1`), optional `STRATA_API_KEY`, and explicit `DEFAULT_MODEL` select this backend. `INFERENCE_BACKEND=lmstudio` remains the default. Public compatibility routes and the private control safety policy are unchanged; structured research output is validated against the existing schemas.

New runs identify the workflow as `single-agent-query-compact-citations-v2` in their settings, including the missing-evidence verification retry. `/query` no longer includes parent planning/synthesis, and `/map` handoffs no longer include raw passages. Compare these as a workflow experiment, not a model-only rerun of the historical parent/research pipeline; previous results are preserved.

### Matched three-candidate screen

```powershell
.\scripts\benchmark-matched-models.ps1
```

This runs one fresh four-case trial for Inkling/Strata, Nemotron Nano 4B Q4_K_M, and Qwen 4B Q4_K_M using the updated gateway image and identical questions, temperature, context, and caps. Strata must already serve Inkling at 32,768 context with one slot. LM Studio must initially have no loaded models; the matched runner refuses to unload unrelated models, loads only its selected native candidates, and restores the initial empty state. For grouped models such as Nemotron, select the requested Q4_K_M variant in LM Studio first: some CLI versions reject the quantized alias and fall back to the group's selected variant. Preflight rejects a conflicting selection, and post-load identity verification remains mandatory. The runner does not change or restore preferred-variant selections; restore any manual selection afterward. Avoid other inference while it runs.

The runner holds the shared matrix lock across both phases. It does not recreate production gateways or modify Strata. The native phase publishes only its isolated gateway's temporary loopback ports and captures that container's logs rather than production conversations. The output contains combined status/results plus each backend's original evidence and native identity/load verification. GPU/KV/backend differences remain recorded, so matched workflow is not a fully controlled model-only comparison. After a force-kill, inspect both locks, the explicitly named benchmark container, and native model state before cleanup.

To benchmark Spark instead, load it in LM Studio and replace the model identifier with `spark-x2.5-4b`. For models that support a constrained private reasoning budget:

```powershell
docker compose exec -T home-assistant-gateway `
	node dist/benchmark.js <model> --question "<question>" --num-predict 2048 --temperature 0.2 --reasoning-budget 64
```

Run the test suites before rebuilding:

```powershell
Set-Location home-assistant-gateway
npm test
Set-Location ..\localwiki-mcp
npm test
Set-Location ..
docker compose config --quiet
```

Configuration and secrets live in the ignored `.env`. To change the ZIM folder, model identifier, or host ports, edit `.env` and run `docker compose up -d --build` again.

To stop the Wikipedia/HA Docker services, run `docker compose down`. The separately managed Strata deployment remains running; stop it through its own Compose project when intended. Native LM Studio models are also managed separately.
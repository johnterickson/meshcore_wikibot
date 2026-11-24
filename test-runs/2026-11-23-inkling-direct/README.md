# Inkling 2 Mini: direct Strata smoke test

Tested November 23, 2026, using `inkling-2-mini-ud-q4_k_xl` at `http://127.0.0.1:8080/v1/chat/completions`. This is the local model/endpoint configured for the LM Studio `will-lms/openai-compat-endpoint` generator.

**This is not the full Wikipedia-research benchmark.** Requests went directly to Strata with no system prompt, fresh conversation messages, temperature 0.2, and a 2,048-token output limit. Only the synthetic HA question included tools; no tool was executed. Context was reported as 32,768 by the backend. GPU offload and KV placement were not changed or verified.

| Case | Result | Wall time | Details |
| --- | --- | ---: | --- |
| HA tool call | Pass | 7.00s | Exactly one `HassGetState` with `{"name":"Desk lamp"}` |
| Mariners | No visible answer | 86.91s | HTTP 200, `finish_reason: length`, all 2,048 completion tokens consumed, visible content null |
| Spice Girls | No visible answer | 91.35s | HTTP 200, `finish_reason: length`, all 2,048 completion tokens consumed, visible content null |
| Car wash | Fail | 18.90s | Recommends walking to a nearby "walk-in full-service wash"; does not consistently recognize the need to bring the car |

The first two text requests hit the **output-token limit**, not the 20-minute time deadline. Their reasoning fields were not retained by the probe, so these results do not establish whether generation was productive reasoning or a loop. They establish failure to deliver a visible answer within the chosen output budget.

Both LM Studio API port 1234 and its SDK failed to resolve the generator identifier. Explicit attempts with the actual Inkling name also failed: API returned HTTP 400 ("No models loaded"), SDK could not find the model, and `lms load inkling-2-mini-ud-q4_k_xl` returned "Model not found." The direct Strata endpoint accepted that exact model name and returned HTTP 200 for all four requests.

[Saved result summary](summary.json)

## Interpretation

Tool emission works on this direct path, but there is no evidence yet that this model improves the research stack. The current smoke test delivered only one clean pass, with two token-limit/no-visible-answer outcomes and one wrong common-sense answer.

Before any comparable full-matrix run, the research gateway needs a supported route to this OpenAI-compatible backend. Testing a higher output budget or a documented reasoning-budget control could help diagnose the empty answers, but must be labeled a separate configuration rather than silently compared with the prior 2,048-token runs.

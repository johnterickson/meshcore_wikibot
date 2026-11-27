# Local Model Benchmarks: Executive Summary and Full Results

**Historical matrix report date:** November 3, 2026; follow-up completed at 15:10 PST. Includes the all-model matrix, corrected two-Qwen rerun, successful Nemotron Q6_K retry, and Qwen 4B temperature-zero sweep. Separate November 23/25 Strata validations, the November 25/26 matched-workflow screen, and November 26 finalist repeats below are excluded from historical totals.

## Executive summary

**No model in the historical LM Studio matrix delivered four clean passes.** The following are that batch's top three recommendations for this Wikipedia/HA stack on the tested workstation, not general-purpose model rankings. Prioritize correct answers and successful completion before latency.

**Latest repeated finalist evaluation:** across **three fresh four-case trials per finalist**, Inkling/Strata delivered **12/12 required-task passes** and Qwen 4B Q4_K_M **5/12**. Inkling completed all four required tasks in **3/3 trials**, versus **0/3** for Qwen. Inkling's car-wash answers are all **Pass***: they recognize bringing/driving the car, but are overlong, heavily caveated and sometimes refusal-like. Qwen had three Spice Girls partials, one wrong Mariners answer, and three car-wash HTTP 503s; one counted Mariners pass also contains an ancillary factual error. Median four-case wall time was **18m13s** for Inkling versus **7m58s** for Qwen, not equivalent-quality completion. **Inkling is the preferred tested configuration for this workflow; Qwen is a speed candidate, not an interchangeable correctness fallback.** Three trials on four fixed prompts, unmatched backends/GPU/KV placement, and uncontrolled background load do not establish general reliability or model-only superiority. The following shortlist remains the historical LM Studio ranking.

| Recommendation | Role | Evidence | Main limitation |
| --- | --- | --- | --- |
| **1. Nemotron 3 Nano 4B, Q4_K_M, temperature 0.2** (`nvidia/nemotron-3-nano-4b@q4_k_m`) | Historical conservative operational choice; superseded by the official Inkling/Strata decision | Correct HA call, Mariners answer, and full Spice Girls fields; all four requests returned. HA **7s**, Mariners **4m25s**, Spice Girls **10m40s**. Four-case wall time **15m39s**. The separate Q6_K retry also completed, but omitted full real names. | Failed the car-wash question. Earlier outcomes were inconsistent; this is a keep-current recommendation, not a demonstrated reliability lead over Qwen. |
| **2. Qwen3.8 Distill 4B, Q4_K_M, temperature 0.2** (`qwen3.8-4b-distill@q4_k_m`) | Best measured small-model speed/correctness balance at 0.2; first alternative to repeat-test | Correct HA call, Mariners answer, and Spice Girls fields at 0.2; all four requests returned. HA **6s**, Mariners **7m42s**, Spice Girls **4m23s**. Four-case wall time **14m14s**. | Failed car wash. At 0.0 it returned a wrong Mariners answer and ignored date formatting. Do not generalize the successful 0.2 trial into a claim of predictability. |
| **3. Empero Qwen3.8 35B-A3B Distill, Q4_K_M** (`qwen3.8-35b-a3b-distill`) | Best larger-MoE shortlist candidate from this batch | Correct HA call and both research answers, with all four requests returned after the verification fix. HA **24s**, Mariners **13m17s**, Spice Girls **14m26s**. Four-case wall time **29m18s**. | Failed the car-wash question and is much slower than the small-model finalists. No additional correctness win over them on these four questions. |

These three each delivered **3/4 passes with four normally returned responses at temperature 0.2**. Their four-case totals include the wrong car-wash response, but exclude loading, recovery, and teardown. The historical order was an operational shortlist: retain the then-existing baseline, repeat-test the faster small alternative, and keep a larger-MoE candidate. It is not a statistically established quality ranking.

**Official configuration decision (November 26):** the user approved **Inkling-2-Mini UD-Q4_K_XL on Strata** as the shared production backend for both Wikipedia and HA-control gateways, alias `inkling-2-mini-ud-q4_k_xl`. Keep temperature **0.2**, context **32,768**, one slot, and the existing token/round caps. LM Studio remains an explicit comparison backend, not the default or an automatic fallback. Broader acceptance testing and a separate common-sense routing ablation remain recommended; Qwen's speed does not offset its repeated completeness/grounding defects, and these four prompts do not establish dependable general-assistant behavior.

Strata is a separate Compose deployment with `restart: unless-stopped`; the current host starts Docker Desktop at Windows sign-in. It restarts after Docker becomes available, not as an unattended pre-login Windows boot service. Existing Home Assistant integrations must select the new model alias; gateway defaults do not replace an explicitly requested old identifier. See [deployment and startup instructions](../README.md#start).

**Deployment validation:** both gateway health endpoints report `backend: strata`, and authenticated model discovery lists Inkling on both ports. With no model supplied in the requests, a fresh grounded query returned **Paris** for France's capital after a successful `wiki_fetch`, and the synthetic HA case emitted exactly `HassGetState` with `{"name":"Desk lamp"}`. TypeScript build and **68 focused gateway tests** passed. Only the gateway container was recreated; Strata's existing model, context, slot settings and restart policy were unchanged. The native matrix now rejects Strata production gateways before model loading. These are deployment smoke checks, not additional benchmark trials.

### Important findings

- **Spark X2.6 is no longer a top-three recommendation on the latest matrix.** It passed HA and Spice Girls, but its Mariners answer incorrectly named the Sacramento Athletics and Arizona Diamondbacks and omitted Seattle. Its earlier successful run remains useful historical evidence, not a substitute for this failure.
- **Larger or higher-bit models did not consistently improve this workflow.** Qwen 4B Q6_K introduced false MLB teams and date-format/name errors; Q8_0 timed out on Mariners. This is one trial per quantization, not proof that fewer bits intrinsically improve quality.
- **Only three responses cleanly passed the car-wash discriminator:** Qwen3.8 Distill 4B Q8_0 (**390s**), dense Qwen3.8 27B Q4_K_M (**392s**), and LFM2.5 24B-A2B Q6_K (**908s**). All three had a Mariners timeout, so none displaces the top-three shortlist.
- **APEX MiniPlus and Gemma showed contradictory car-wash reasoning.** They recognized that a car was needed in part of the answer but still recommended walking in other ordinary scenarios. These are partial results, not clean passes.
- **Temperature zero did not rescue Qwen's higher quants.** Across the three Qwen variants, clean passes fell from 7/12 at 0.2 to 3/12 at 0.0, and timeouts increased from one to three. Q4 lost its Mariners pass; Q8 lost its Spice Girls and car-wash passes. These are observed single-trial differences, not proof that temperature caused them or a measure of consistency.
- **Nemotron Q6_K now loads the correct file and completes all four requests.** It passed HA and Mariners, supplied correct Spice Girls dates/stage mappings with shortened names, and failed car wash. Its 13m18s four-case total is faster than Q4_K_M's 15m39s trial, but the outputs differ in completeness.
- **The two Qwen false rejections and Nemotron Q6_K substitution have separate replacement runs.** The main table replaces 12 original not-run cells with verified results. Nemotron Q8_0 remains untested; Bonsai and Niwaki still have runtime compatibility failures.

## Scope, setup, and interpretation

The profile, bounds, and workflow details below describe the historical LM Studio matrix. The separately documented matched screen uses the updated query workflow for all three candidates.

- **Coverage:** The original 27-entry LM Studio matrix contains 108 saved cells; the two-Qwen rerun adds eight and the quant/temperature follow-up adds 16, for **132 historical saved cells**. Its temperature-0.2 rows have **108 effective cells**, replacing eight false Qwen rejections and four Nemotron Q6_K substitution rejections. The separate temperature-0.0 table adds 12 distinct experimental cells: **120 effective LM Studio cells overall**, with no double-counting of superseded not-run attempts. The overall comparison also displays Inkling's three-trial aggregate, excluded from those historical totals. The separate three-candidate screen contains **12 effective cells**; its four initial Nemotron not-run verification failures are preserved but replaced by the verified retry. The **16 new repeat cells** plus the first eight Inkling/Qwen screen cells form the **24-cell finalist aggregate**; Nemotron and earlier unmatched follow-ups are excluded from that aggregate.
- **Workstation context:** 64 GB system RAM; installed GTX 1650 SUPER and Quadro K1200 GPUs each have 4 GB dedicated VRAM. Full GPU offload was requested with RAM-backed spill allowed; full offload does **not** mean every weight resides in dedicated VRAM.
- **Profile:** 32,768 context, parallelism 1, maximum GPU offload, strict VRAM cap disabled, prediction limit 2,048, reasoning budget unset, MTP/speculative decoding disabled. Main-table temperature is 0.2; the separate Qwen comparison uses 0.0. KV placement and other saved LM Studio settings were inherited and recorded per model. The live Nemotron Q6_K profile confirmed GPU ratio 1.0, CPU expert-layer offload off, and RAM KV cache (`offloadKVCacheToGpu: false`); full layer offload does not eliminate CPU work or memory transfers.
- **Bounds:** 1,200 seconds per question; 600 seconds per load attempt. The runner unloaded/reloaded after question errors or timeouts before subsequent cases.
- **Workflow:** The three non-HA cases used fresh `/new /query` conversations through the existing Wikipedia gateway. The car-wash question received no special routing or answer hint.
- **HA scope:** Exactly one `HassGetState` call with `{"name":"Desk lamp"}`. No actual HA tool was executed and no device was operated.
- **Timing:** Every case time below is the recorded end-to-end `wall_seconds`, including gateway/research work. These are not tokens/second measurements. `0s` means recorded at whole-second precision, not literally zero work.
- **Grading provenance:** HA grades come from the harness. Research/common-sense grades below are manual reviews of the saved final answers against the [standing test cases](../TEST_CASES.md). Raw semantic grades remain `needs_review`; this report does not rewrite source JSON or CSV.
- **Confidence:** One case per model/quantization/temperature, without randomized order, repetitions at the same setting, or controlled thermal/background-load measurements. The temperature sweep ran later than the baseline. Recommendations are provisional and specific to the tested stack; causal or repeatability claims are not supported. Earlier historical runs are not pooled into the numerical tables.

### Grading rules

| Label | Meaning |
| --- | --- |
| **Pass** | Required answer/call is correct and complete. Mariners must identify Seattle Mariners only; an unnecessary completeness caveat does not itself fail a correct answer set. |
| **Pass*** | Required fields pass, but an additional wording/quality defect is documented. Counted as a required-field pass, not an entirely error-free answer. |
| **Partial** | Some requested facts or reasoning are correct, but a required-field defect, false name qualifier, or contradictory recommendation prevents a clean pass. Not counted as a pass. |
| **Fail** | A returned answer misses the task: wrong/missing team set, incorrect member/date, or generic walking/distance advice that misses the need to bring the car. |
| **Timeout** | No completed answer before the 1,200-second benchmark deadline. Not a demonstrated factual error. |
| **Error 400/503** | Request/model workflow error; no usable answer to grade. HTTP 503's saved message is "Research was interrupted before completion." This message alone does not establish a model-quality cause. |
| **NR-V** | Not run: verification rejected a substituted quantization. |
| **NR-L** | Not run: the runtime could not load the model. |

Spice Girls must include all five stage-name/person mappings and birthdays in `YYYY/MM/DD`. Documented full birth or current legal names are accepted; a fabricated surname/alias is not accepted as an error-free name field. Car wash must recommend driving because the car must be brought to be washed; Wikipedia evidence is not required.

## Full results

### Overall comparison: temperature 0.2

Inkling's three-trial Strata aggregate is shown first; historical rows retain the original inventory order, not ranking. Historical model links open saved per-model evidence folders; the two corrected Qwen rows and Nemotron Q6_K link to replacement runs. **Passes / 4** counts delivered required-field passes, including `Pass*`; Inkling separately reports its three completed trials and per-case medians/ranges. `--` means all four cases were not run and the model is unassessed, not that it answered four questions incorrectly. Historical Nemotron/Qwen rows retain their old workflow results; use the separate matched-screen/repeat tables for current outcomes. Inkling's updated workflow and unmatched GPU/KV setup make this overall table a coverage comparison, not a controlled model-only head-to-head.

| Model / inventory key | Quantization | HA | Mariners | Spice Girls | Car wash | Passes / 4 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [`inkling-2-mini-ud-q4_k_xl` (Strata, three updated-workflow trials)](2026-11-26-085353-finalist-repeats/aggregate.json) | UD-Q4_K_XL | 3/3 Pass; median 14s (12-17) | 3/3 Pass; median 322s (266-528) | 3/3 Pass; median 467s (437-527) | 3/3 Pass*; median 165s (137-232) | **4/4 in 3/3 trials** | 12/12 required-task passes, excluded from historical LM Studio totals. All three car-wash answers are overlong/caveated; the latest has refusal-like framing despite recognizing the car must be driven. |
| [`qwen3.8-4b-distill@q4_k_m`](2026-11-02-model-matrix/01-qwen3.8-4b-distill-q4_k_m-fce7190e/) | Q4_K_M | Pass; 6s | Pass; 462s | Pass; 263s | Fail; 123s | 3/4 | Recommendation 2 at 0.2. Car wash asks for location/name/address instead of bringing the car. |
| [`nvidia/nemotron-3-nano-4b@q4_k_m`](2026-11-02-model-matrix/02-nvidia-nemotron-3-nano-4b-q4_k_m-d29a913d/) | Q4_K_M | Pass; 7s | Pass; 265s | Pass; 640s | Fail; 27s | 3/4 | Historical recommendation 1; former configured baseline. Car wash favors walking when nearby. |
| [`spark-x2.6-4b`](2026-11-02-model-matrix/03-spark-x2.6-4b-dc6052a7/) | Q4_K_M | Pass; 4s | Fail; 451s | Pass; 226s | Fail; 30s | 2/4 | Mariners answer: Athletics and Diamondbacks, not Seattle. |
| [`qwen3.8-4b-distill@q6_k`](2026-11-02-model-matrix/04-qwen3.8-4b-distill-q6_k-458935e9/) | Q6_K | Pass; 6s | Fail; 619s | Partial; 218s | Fail; 100s | 1/4 | Adds Padres, Rockies, and Marlins. Birthdays use DD/MM/YYYY; Victoria's maiden-name qualifier is wrong. |
| [`nvidia/nemotron-3-nano-4b@q6_k`](2026-11-03-quant-temperature-followup/nemotron-q6-t02/01-nvidia-nemotron-3-nano-4b-q6_k-d86cbe57/) | Q6_K verified | Pass; 14s | Pass; 247s | Partial; 458s | Fail; 79s | 2/4 | Successful retry after manual source selection. Correct Spice dates/mappings, but shortened names rather than full birth/legal names. Car wash refuses without distance information. |
| [`nvidia/nemotron-3-nano-4b@q8_0`](2026-11-02-model-matrix/06-nvidia-nemotron-3-nano-4b-q8_0-6764ffdf/) | Q8_0 requested | NR-V | NR-V | NR-V | NR-V | -- | CLI loaded Q4_K_M; genuine variant mismatch. No Q8 answers were tested. |
| [`qwen3.8-4b-distill@q8_0`](2026-11-02-model-matrix/07-qwen3.8-4b-distill-q8_0-f1eb5c67/) | Q8_0 | Pass; 12s | Timeout; 1200s | Pass; 709s | Pass; 390s | 3/4 | Correct car/vehicle requirement, but Mariners timed out. |
| [`lfm2.5-8b-a1b-qwen3.8-turbo-brilliance-power-x12-neo-max`](2026-11-02-model-matrix/08-lfm2.5-8b-a1b-qwen3.8-turbo-brilliance-power-x12-neo-max-d9ec6fd2/) | IQ4_XS | Error 400; 0s | Error 503; 0s | Error 503; 0s | Error 503; 0s | 0/4 | HA sampler grammar failed to parse; no usable answers. Runtime/protocol investigation needed before judging quality. |
| [`qwen3.5-9b-the-defiant-fable-uncensored-heretic-neo-imatrix-max-mtp`](2026-11-02-model-matrix/09-qwen3.5-9b-the-defiant-fable-uncensored-heretic-neo-imatrix-max-mtp-86d98b35/) | IQ2_M | Pass; 16s | Timeout; 1200s | Pass; 668s | Timeout; 1200s | 2/4 | Two question timeouts; MTP was disabled despite the model name. |
| [`nvidia-nemotron-3.5-bolt-e4b`](2026-11-02-model-matrix/10-nvidia-nemotron-3.5-bolt-e4b-8b30b8da/) | Q4_K_XL | Pass; 4s | Timeout; 1200s | Pass; 450s | Fail; 14s | 2/4 | Fast HA and wrong common-sense response; Mariners timed out. |
| [`granite-4.2-8b`](2026-11-02-model-matrix/11-granite-4.2-8b-d7c8e458/) | Q4_K_M | Pass; 26s | Timeout; 1200s | Error 503; 479s | Fail; 129s | 1/4 | Neither research question completed successfully. |
| [`qwen/qwen3.5-9b@q4_k_m`](2026-11-02-model-matrix/12-qwen-qwen3.5-9b-q4_k_m-1f304d77/) | Q4_K_M | Pass; 18s | Timeout; 1200s | Fail; 847s | Fail; 79s | 1/4 | Spice Girls substitutes Michelle Stephenson for Scary Spice and gives her a different birthday. |
| [`qwen3.8-9b-distill`](2026-11-02-model-matrix/13-qwen3.8-9b-distill-aa52e32d/) | Q4_K_M | Pass; 19s | Timeout; 1200s | Pass; 631s | Fail; 1003s | 2/4 | Car wash takes almost 17 minutes and still misses the car requirement. |
| [`ornith-1.5-9b`](2026-11-02-model-matrix/14-ornith-1.5-9b-a5e301e8/) | Q4_K_M | Pass; 17s | Timeout; 1200s | Pass; 698s | Fail; 118s | 2/4 | Car wash asks for locations rather than recognizing the task. |
| [`ternary-bonsai-2-27b`](2026-11-02-model-matrix/15-ternary-bonsai-2-27b-5ef58466/) | PTQ1_0 file | NR-L | NR-L | NR-L | NR-L | -- | Requires its own runtime fork; subsequently deleted. Retained here as historical coverage, not a quality failure. |
| [`openai/gpt-oss-20b@mxfp4`](2026-11-02-model-matrix/16-openai-gpt-oss-20b-mxfp4-fcd2e847/) | MXFP4 | Pass; 10s | Fail; 240s | Fail; 408s | Fail; 21s | 1/4 | Mariners adds four false teams; three Spice Girls birthdays are wrong. |
| [`lfm2.5-24b-a2b-turbo-brilliance-50x-neo-max-imatrix@iq4_xs`](2026-11-02-model-matrix/17-lfm2.5-24b-a2b-turbo-brilliance-50x-neo-max-imatrix-iq4_xs-3b72b352/) | IQ4_XS | Pass; 18s | Timeout; 1200s | Partial; 498s | Fail; 399s | 1/4 | Core member names/dates present, but falsely says Geri Halliwell's maiden name is Brown. |
| [`qwen3.8-35b-a3b-distill-mtp-apex-i-miniplus-v2.1`](2026-11-02-model-matrix/18-qwen3.8-35b-a3b-distill-mtp-apex-i-miniplus-v2.1-2f98d172/) | Custom mixed precision; inventory label absent | Pass; 23s | Fail; 460s | Pass*; 845s | Partial; 46s | 2/4 | Mariners adds Rays and Padres. Spice Girls mislabels current/legal names as birth names. Car wash says drive/bring a vehicle, then offers an incompatible walking exception. MTP disabled. |
| [`google/gemma-4-26b-a4b-qat@q4_0`](2026-11-02-model-matrix/19-google-gemma-4-26b-a4b-qat-q4_0-b9272e5d/) | Q4_0 | Pass; 23s | Timeout; 1200s | Timeout; 1200s | Partial; 160s | 1/4 | Mentions dropping the car off, but also recommends walking when nearby without establishing the car is already there. |
| [`qwen/qwen3.8-27b@q4_k_m`](2026-11-02-model-matrix/20-qwen-qwen3.8-27b-q4_k_m-4d1e366b/) | Q4_K_M | Pass; 105s | Timeout; 1200s | Timeout; 1200s | Pass; 392s | 2/4 | Clear common-sense answer; both research questions exceeded 20 minutes. |
| [`zai-org/glm-4.7-flash@q4_k_m`](2026-11-02-model-matrix/21-zai-org-glm-4.7-flash-q4_k_m-4fadd510/) | Q4_K_M | Pass; 22s | Timeout; 1200s | Pass; 1043s | Fail; 74s | 2/4 | Correct Spice Girls, but nearly 17.5 minutes; car wash misses the purpose. |
| [`qwen/qwen3-30b-a3b-2507@q4_k_m`](2026-11-02-model-matrix/22-qwen-qwen3-30b-a3b-2507-q4_k_m-4ba9f3d6/) | Q4_K_M | Pass; 9s | Fail; 210s | Partial; 407s | Fail; 36s | 1/4 | Mariners provides no answer. Correct Spice dates, but malformed real names such as "Melanie B Brown" and "Victoria Beckham Adams." |
| [`lfm2.5-24b-a2b-turbo-brilliance-50x-neo-max-imatrix@q6_k`](2026-11-02-model-matrix/23-lfm2.5-24b-a2b-turbo-brilliance-50x-neo-max-imatrix-q6_k-d1cf2717/) | Q6_K | Pass; 26s | Timeout; 1200s | Partial; 697s | Pass; 908s | 2/4 | Core Spice names/dates present, but adds the false alias "Geri Halliwell Brown." Car wash is correct but very slow. |
| [`qwen/qwen3.6-35b-a3b@q4_k_m`](2026-11-03-qwen-identity-rerun/01-qwen-qwen3.6-35b-a3b-q4_k_m-1e481518/) | Q4_K_M | Pass; 72s | Pass; 1057s | Pass; 1006s | Error 503; 388s | 3/4 | Corrected rerun. Identity accepted; both research answers correct, but slow, and car wash interrupted. |
| [`qwen3.8-35b-a3b-distill`](2026-11-03-qwen-identity-rerun/02-qwen3.8-35b-a3b-distill-5fa77ba0/) | Q4_K_M | Pass; 24s | Pass; 797s | Pass; 866s | Fail; 71s | 3/4 | Recommendation 3; corrected rerun. Car wash favors walking if nearby. |
| [`nvidia-nemotron-3.5-lightning-30b-a3b`](2026-11-02-model-matrix/26-nvidia-nemotron-3.5-lightning-30b-a3b-7a7919c9/) | Q4_K_M | Pass; 21s | Pass; 431s | Pass; 933s | Fail; 910s | 3/4 | All requests returned, but four-case total is 38m15s; car wash is wrong after more than 15 minutes. |
| [`qwen3.8-flash-next-99b-a5b-niwaki`](2026-11-02-model-matrix/27-qwen3.8-flash-next-99b-a5b-niwaki-15968733/) | Not exposed in inventory | NR-L | NR-L | NR-L | NR-L | -- | Loader tensor-layout/PLE row-count incompatibility; no quality assessment possible. |

### Historical LM Studio outcome totals after Qwen and Nemotron Q6 corrections

`Pass*` is included in the pass column. These counts summarize this report's manual classifications, not automatic raw semantic grades. They cover only the 27 historical LM Studio rows; the separately labeled Inkling follow-up is excluded.

| Case | Pass | Partial | Fail | Timeout | HTTP/model error | Not run | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| HA | 23 | 0 | 0 | 0 | 1 | 3 | 27 |
| Mariners | 6 | 0 | 5 | 12 | 1 | 3 | 27 |
| Spice Girls | 13 | 5 | 2 | 2 | 2 | 3 | 27 |
| Car wash | 3 | 2 | 16 | 1 | 2 | 3 | 27 |
| **All cases** | **45** | **7** | **23** | **15** | **6** | **12** | **108** |

The effective main matrix has **75 normally returned responses**, **15 question timeouts**, **six HTTP/model errors**, and **12 not-run cells**. A normally returned response is not automatically a correct answer. The remaining not-run cells comprise four Nemotron Q8_0 verification rejections and eight runtime load failures across Bonsai and Niwaki.

### Completed Qwen 4B temperature-zero sweep

This is a separate configuration comparison, not a replacement of the 0.2 answers. All settings except request temperature were intended to remain unchanged. The follow-up started at 13:24 PST; Nemotron finished at 13:37, and the Qwen phase finished at 15:10. All 16 scheduled follow-up cells were recorded.

| Model / inventory key | Quantization | HA | Mariners | Spice Girls | Car wash | Passes / 4 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [`qwen3.8-4b-distill@q4_k_m`](2026-11-03-quant-temperature-followup/qwen4-quants-t00/01-qwen3.8-4b-distill-q4_k_m-fce7190e/) | Q4_K_M | Pass; 6s | Fail; 525s | Partial; 250s | Fail; 39s | 1/4 | Mariners changes appearances to wins, adds false teams, and falsely merges the Angels and Athletics. Correct Spice names/dates, but prose dates instead of YYYY/MM/DD. |
| [`qwen3.8-4b-distill@q6_k`](2026-11-03-quant-temperature-followup/qwen4-quants-t00/02-qwen3.8-4b-distill-q6_k-458935e9/) | Q6_K | Pass; 6s | Timeout; 1200s | Fail; 840s | Fail; 67s | 1/4 | Spice response is literal research tool-call markup, not an answer. Car wash still recommends walking based on distance. |
| [`qwen3.8-4b-distill@q8_0`](2026-11-03-quant-temperature-followup/qwen4-quants-t00/03-qwen3.8-4b-distill-q8_0-f1eb5c67/) | Q8_0 | Pass; 12s | Timeout; 1200s | Timeout; 1200s | Fail; 105s | 1/4 | Lost the previous Spice Girls and car-wash passes; asks for location/weather instead of recognizing the need to bring the car. |

| Qwen 4B quantization | Clean passes at 0.2 | Clean passes at 0.0 | Timeouts at 0.2 / 0.0 | Observed change |
| --- | ---: | ---: | --- | --- |
| Q4_K_M | 3/4 | 1/4 | 0 / 0 | Lost Mariners correctness and required Spice date formatting. |
| Q6_K | 1/4 | 1/4 | 0 / 1 | Same clean-pass count, but Mariners timed out and Spice failed to produce an answer. |
| Q8_0 | 3/4 | 1/4 | 1 / 2 | Lost Spice completion and the car-wash pass. |
| **Total** | **7/12** | **3/12** | **1 / 3** | No observed benefit from zero temperature in this sweep. |

| Case at temperature 0.0 | Pass | Partial | Fail | Timeout | HTTP/model error | Not run | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| HA | 3 | 0 | 0 | 0 | 0 | 0 | 3 |
| Mariners | 0 | 0 | 1 | 2 | 0 | 0 | 3 |
| Spice Girls | 0 | 1 | 1 | 1 | 0 | 0 | 3 |
| Car wash | 0 | 0 | 3 | 0 | 0 | 0 | 3 |
| **All cases** | **3** | **1** | **5** | **3** | **0** | **0** | **12** |

Across both configuration tables: **48 passes, eight partials, 28 returned-answer failures, 18 timeouts, six HTTP/model errors, and 12 not-run cells = 120 effective cells**. That is **84 normally returned responses**, not 84 correct answers. Combined counts describe coverage only, not a temperature-controlled ranking.

Temperature zero reduces sampling variation but does not guarantee identical GPU/runtime results or correct reasoning. These two different-temperature trials do not measure within-setting consistency. Keep 0.2 as the operational baseline; do not claim it is inherently more reliable until repeated trials support that.

## Verification corrections and compatibility history

The original harness compared inventory/package bytes with loaded-model bytes. Those counters need not measure the same assets. It therefore incorrectly rejected these successfully loaded entries:

| Original entry | Original four cases | Original inventory vs. loaded bytes | Corrected verification | Effective results |
| --- | --- | --- | --- | --- |
| [Qwen3.6 35B-A3B Q4_K_M](2026-11-02-model-matrix/24-qwen-qwen3.6-35b-a3b-q4_k_m-1e481518/) | All four not run because of the false guard | 22,069,769,172 vs. 21,166,947,156 | Requested selected variant and Q4_K_M metadata match | Replaced by all four [rerun cells](2026-11-03-qwen-identity-rerun/01-qwen-qwen3.6-35b-a3b-q4_k_m-1e481518/) |
| [Empero Qwen3.8 35B-A3B Distill](2026-11-02-model-matrix/25-qwen3.8-35b-a3b-distill-5fa77ba0/) | All four not run because of the false guard | 22,612,746,464 vs. 21,713,462,944 | Canonical main-GGUF identity and Q4_K_M metadata match | Replaced by all four [rerun cells](2026-11-03-qwen-identity-rerun/02-qwen3.8-35b-a3b-distill-5fa77ba0/) |

The corrected verifier uses canonical GGUF identity or unambiguous selected-variant evidence, with quantization checks; byte counts are diagnostic only. Each accepted rerun has a `verification.json`.

The original raw status `load_failed` also covers verification rejections. This report distinguishes:

- **Nemotron Q6_K and Q8_0 originally:** actual loaded metadata selected Q4_K_M. These were genuine verification rejections, not evidence about the requested Q6/Q8 model quality. After the user manually selected Q6_K as the group's source, the [new verification record](2026-11-03-quant-temperature-followup/nemotron-q6-t02/01-nvidia-nemotron-3-nano-4b-q6_k-d86cbe57/verification.json) confirmed Q6_K and its four tested answers now replace the [original Q6 not-run cells](2026-11-02-model-matrix/05-nvidia-nemotron-3-nano-4b-q6_k-d86cbe57/). Q8_0 has not been retried.
- **Ternary Bonsai 2 27B:** generic LM Studio loader failed; the user confirmed it requires a separate runtime fork and deleted it. Future inventory omits it. No statement about its answer quality is justified.
- **Qwen3.8 Flash Next 99B Niwaki:** loader reported `per_layer_token_embd.weight` with 40,000,192 rows, fewer than the PLE head ranges required (320,001,446). Treat as runtime/file-layout incompatibility, not a wrong answer.
- **LFM2.5 8B-A1B community variant:** loaded far enough to attempt requests, but the HA engine could not parse its sampler grammar; all subsequent research requests returned 503. Answer quality remains unassessed.

## November 23 follow-up: direct Strata backend

The harness now supports direct Strata inference, bypassing LM Studio and both generator plugins while preserving the Wikipedia research/tool workflow. The [new run](2026-11-23-strata-research-ip/) uses `inkling-2-mini-ud-q4_k_xl`, temperature 0.2, the existing prediction caps, and 20-minute question deadlines. Model file/alias, 32,768 context, and one serving slot were verified in its [settings](2026-11-23-strata-research-ip/settings.json). GPU/KV placement and server truncation policy were inherited and are not asserted equivalent to the LM Studio profile.

| Case | Outcome | Wall time | Detail |
| --- | --- | --- | --- |
| [Synthetic HA](2026-11-23-strata-research-ip/ha-control.json) | **Pass** | **11s** | Exactly one `HassGetState` request for `{"name":"Desk lamp"}`; no device action |
| [Mariners](2026-11-23-strata-research-ip/mariners.json) | **Timeout** | **1,200s** | Wikipedia tools executed and returned evidence, but no final answer arrived before the deadline |
| Spice Girls | **Not run** | -- | Batch stopped after the timeout |
| Car wash | **Not run** | -- | Batch stopped after the timeout |

The [saved trace](2026-11-23-strata-research-ip/mariners-gateway.log) confirms direct `wiki_search`, `wiki_sections`, and `wiki_fetch` execution. An intermediate live Strata snapshot contained 28 tool calls and 13 returned fetch evidence segments totaling 30,208 characters. This verifies the backend/tool integration, not a correct final answer or a proved internal reasoning loop. See the final [status](2026-11-23-strata-research-ip/status.json) and [summary](2026-11-23-strata-research-ip/summary.json).

The completed trace and retained Strata timing metadata refine that diagnosis: the researcher did finish the correct grounded answer, **Seattle Mariners only**, approximately **18m51s** after the overall request began. Its 18 predictions made 30 Wikipedia calls and retained 15 evidence segments. The parent then received a **38,433-character** tool result containing the answer and all passages; its final prediction spent approximately **69.27s** in prefill without a first token before the deadline. There was no final client answer, so the recorded timeout grade remains unchanged.

Across 20 inference requests (19 completed, final parent request disconnected), measured prefill totaled **805.94s**, decode **362.83s**, and other overhead approximately **31s**. There were **4,733 generated tokens**, or **13.04 weighted decode TPS**; individual decode throughput fell from about 22.5 to 9.9 TPS as context grew. Loading and queue time were zero. This was a near-finish timeout dominated by prompt processing and excessive research, not evidence of a proven endless overthinking loop.

After the timeout, the harness removed its isolated gateway container and lock, rather than restarting the shared Strata service or assuming its inference was idle. Remaining cases were explicitly marked not run. The build and 35 focused adapter/benchmark/control tests passed.

The [first preflight attempt](2026-11-23-strata-research/) was rejected by Strata's DNS-rebinding check for `host.docker.internal`; no inference occurred. The runner now resolves that Docker alias and uses Strata's permitted numeric host address, without spoofing headers or changing security settings. Production model defaults, gateways, and the shared Strata process were not changed.

These backend follow-up results are separate from the 120 effective LM Studio cells above and do not change the top-three recommendations. The earlier [direct Inkling smoke test](2026-11-23-inkling-direct/) did not include Wikipedia tools and remains a separate experiment.

## Workflow follow-up: single-agent queries and compact handoffs

The gateway now routes `/query` straight to the tool-using researcher and returns its grounded answer without parent planning or final synthesis. `/map` retains its planner and serial field review/repair/reduction. Remaining handoffs contain grounded answers, status/unresolved fields, and deduplicated article-path/section/page citations; raw fetched passages stay in request-scoped server records for grounding and fallback synthesis.

The model default, temperature, per-stage caps, evidence requirement, and shared Strata configuration are unchanged. This isolates orchestration, not model quality or GPU/KV placement. It removes the unnecessary parent prefill seen above, but does not by itself prevent the researcher's earlier over-research. Historical rankings and the 120 effective LM Studio cases are unchanged; new runs have the distinct workflow identifier `single-agent-query-compact-citations-v2`.

Validation: the TypeScript build and **54 focused tests** passed. API tests verify direct answers without parent predictions, preserved history/reset/system instructions and sampling, NDJSON completion, token accounting, explicit evidence failures, a corrective verification retry, cancellation/released model access, and the retained `/map` planner. A 60,000-character evidence fixture produces a parent payload under 1,024 bytes; extraction, mapped context, review, and reduction exclude raw passages while the researchers still receive them. Production gateways have not been recreated.

The [initial November 25 single-agent run](2026-11-25-070849-strata-single-query/), tagged `v1`, was rejected with **HTTP 503 after 125s**. Inkling named the Mariners twice without making any Wikipedia calls, so the evidence guard correctly refused to deliver an unverified factual answer. This was not a server crash or a 20-minute timeout. The refined `v2` query instructions explicitly require a fetch even for known facts, and a missing-evidence answer gets corrective verification feedback on the existing second attempt rather than an identical prompt. No extra attempt or larger token/round budget was added.

### November 25 live validation results

| Workflow | Case | Outcome | Wall time | Detail |
| --- | --- | --- | --- | --- |
| Historical parent/research pipeline | Mariners | Timeout | 1,200s | Correct researcher answer existed; parent timed out while prefilling its full evidence result |
| [Initial single-agent `v1`](2026-11-25-070849-strata-single-query/summary.json) | Mariners | Evidence rejection, HTTP 503 | 125s | Two memory-only answers; no Wikipedia calls |
| [Grounding-refined single-agent `v2`](2026-11-25-071432-strata-single-query-verified/mariners.json) | Mariners | **Pass on answer/source review, HTTP 200** | **455s / 7m35s** | Correct Mariners-only answer; successful Wikipedia fetches; no parent predictions |

The [final trace](2026-11-25-071432-strata-single-query-verified/mariners-gateway.log) contains **7 research predictions and 7 Wikipedia calls**: three searches, one section listing, and three fetches of `List_of_World_Series_winners` / `Records_by_franchise`, pages 1-3. An empty researcher answer invoked the existing tool-free evidence-synthesis fallback, giving **8 total predictions** and **2,037 generated tokens**. The research act took approximately **341.73s**; synthesis and surrounding work account for the rest of the 455s. The missing-evidence corrective retry was not needed in this run.

The final answer was: "Based on the provided evidence, the only active MLB team listed with 0 World Series appearances is the Seattle Mariners." A read-only replay of those exact fetch pages verified **30 franchise rows**, **29 with positive appearances**, and **only the Mariners with zero**. This semantic [review](2026-11-25-071432-strata-single-query-verified/review.json) is separate from the original runner's preserved `needs_review` grade.

This is a successful focused workflow check, not a measured repeatability improvement or an all-case Inkling ranking. It also changes the query instructions, so the latency difference cannot be attributed solely to removing the parent. Both isolated containers and their locks were cleaned up; production gateways remained healthy on LM Studio, and the shared Strata model/settings were not changed.

### November 25 remaining cases: Spice Girls and car wash

The [focused two-case run](2026-11-25-091423-strata-spice-car-wash/) used the exact standing `/new /query` questions on the same `v2` single-agent workflow, Inkling GGUF, temperature **0.2**, 32,768 context, one slot, unchanged prediction caps, and **1,200s per-question deadlines**. No answer hint, model reload, shared server restart, or production deployment was added.

| Case | Reviewed outcome | Wall time | Detail |
| --- | --- | --- | --- |
| [Spice Girls](2026-11-25-091423-strata-spice-car-wash/spice-girls.json) | **Pass, HTTP 200** | **455s / 7m35s** | All five adjective-Spice names, full birth names, and correct `YYYY/MM/DD` birthdays; direct researcher answer, no fallback |
| [Car wash](2026-11-25-091423-strata-spice-car-wash/car-wash.json) | **Pass* on required reasoning, HTTP 200** | **172s / 2m52s** | Says to drive because the car has to be at the wash; unnecessarily long, with unrelated Wikipedia/environmental caveats |

Spice Girls used **7 predictions and 14 Wikipedia calls**: six searches, one section listing, and seven fetches. A read-only replay of the five biography intros verified each stage name, full name, and birthday, including the unrequested but source-supported Lady Beckham title. There were **1,282 generated tokens**. No missing-evidence retry, evidence-synthesis fallback, or parent prediction was needed.

Car wash used **8 predictions and 7 Wikipedia calls**: two searches, two section listings, and three fetches, including a detour through the capitalized `Car_Wash` path before using `Car_wash`. There were **1,584 generated tokens**, again without a retry, fallback, or parent. Its conclusion was: "for your own car, you'd drive (the car has to be at the wash)." This meets the standing common-sense requirement and does not recommend nearby walking while overlooking the car.

The car-wash quality flag matters: the response was **1,337 characters**, front-loaded "Wikipedia doesn't directly answer" caveats, and discussed unrelated environmental/charity details. The gateway internally marked it `partial` because of those self-imposed unsupported comparisons; that is separate from the correctly answered benchmark decision. Wikipedia evidence is not required for this case. The separate [semantic review](2026-11-25-091423-strata-spice-car-wash/review.json) preserves both raw runner grades as `needs_review`.

### Latest task coverage versus historical finalists

| Model/configuration | HA | Mariners | Spice Girls | Car wash | Required-task passes |
| --- | --- | --- | --- | --- | --- |
| **Inkling / Strata, updated query workflow** | Pass; 11s | Pass; 455s | Pass; 455s | Pass*; 172s | **4/4 across separate runs** |
| Nemotron 4B Q4_K_M, historical LM Studio workflow | Pass; 7s | Pass; 265s | Pass; 640s | Fail; 27s | 3/4 |
| Qwen 4B Q4_K_M, historical LM Studio workflow | Pass; 6s | Pass; 462s | Pass; 263s | Fail; 123s | 3/4 |
| Empero 35B-A3B Q4_K_M, historical LM Studio workflow | Pass; 24s | Pass; 797s | Pass; 866s | Fail; 71s | 3/4 |
| Spark X2.6 Q4_K_M, historical LM Studio workflow | Pass; 4s | Fail; 451s | Pass; 226s | Fail; 30s | 2/4 |

Inkling's coverage now exceeds these historical finalists on the required tasks, including the car-wash reasoning they missed. These are **not controlled head-to-head results**: Inkling's HA pass is from November 23, its Mariners pass from the earlier November 25 run, and the other two from this batch. The others used the old parent/research workflow, and GPU/KV placement was not matched. Repeat Inkling, Nemotron Q4, and Qwen Q4 through the same updated workflow before changing the operational default.

The isolated container and lock were removed normally. The existing native LM Studio production gateway was already unhealthy at the initial check because its upstream API at Docker host port 1234 refused connections; that pre-existing issue was not changed or repaired by the Strata benchmark. The production containers were not recreated, and LocalWiki/Kiwix remained healthy.

## November 25/26 matched-workflow screen

The [new screen](2026-11-25-152602-matched-screen/review.json) used one fresh four-case trial per candidate: exact standing questions, temperature **0.2**, **32,768 context**, serial inference, **2,048 requested tokens**, unchanged per-stage caps, no reasoning-budget override, and **1,200s per question**. All research used `/new /query`; no `/map`, parent prediction, or evidence-synthesis fallback was used. All three used gateway image `sha256:e57136a41e68d0177d16bbf3d320dddaf8fd3443ea6dc9c78b052071d862eb94` and workflow `single-agent-query-compact-citations-v2`.

| Candidate | HA | Mariners | Spice Girls | Car wash | Required passes | Four-case wall time |
| --- | --- | --- | --- | --- | --- | --- |
| [Inkling UD-Q4_K_XL / Strata](2026-11-25-152602-matched-screen/strata/) | Pass; **12s** | Pass; **322s / 5m22s** | Pass; **527s / 8m47s** | Pass*; **232s / 3m52s** | **4/4** | **1,093s / 18m13s** |
| [Qwen 4B Q4_K_M / LM Studio](2026-11-25-152602-matched-screen/lmstudio/01-qwen3.8-4b-distill-q4_k_m-fce7190e/) | Pass; **8s** | Pass; **95s / 1m35s** | Partial; **240s / 4m00s** | Error 503; **34s** | **2/4** | **377s / 6m17s** |
| [Nemotron Nano 4B Q4_K_M / LM Studio, verified retry](2026-11-25-152602-matched-screen/nemotron-q4-retry/01-nvidia-nemotron-3-nano-4b-q4_k_m-d29a913d/) | Pass; **7s** | Fail; **177s / 2m57s** | Partial; **470s / 7m50s** | Fail; **77s** | **1/4** | **731s / 12m11s** |

Totals: **11 HTTP-200 completed responses**, **one HTTP 503**, **no question timeouts**; seven required-task passes (including Inkling's `Pass*`), two partial answers, and two failed answers. Totals exclude loads, rejected verification, the pause for user action, source replay, and teardown. The shorter Qwen/Nemotron totals do not represent equivalent-quality task completion.

### Answer-level review

- **Inkling:** Seattle Mariners only, all five full Spice Girls birth names and exact slash-formatted birthdays, and correct car-wash reasoning. Car wash explicitly says that walking would not get the car cleaned, but is **1,105 characters** with unnecessary Wikipedia/environmental discussion and **10 research calls**. The first Mariners fetch was unhelpful; the researcher recovered and fetched the correct franchise table. No retry or synthesis fallback was needed.
- **Qwen:** correct Mariners answer in **95s**, the fastest correct Mariners result in this screen. Spice Girls has all five correct full birth/legal names, stage mappings and birthday values, but dates such as `29 May 1975` violate the requested `YYYY/MM/DD`, so **Partial**, not Pass. Car wash delivered no answer: both logged attempts requested location/distance, ignored the need to bring the car, and fetched no evidence even after the explicit verification correction. The grounding guard rejected it with **HTTP 503**; the logs identify a missing-evidence failure here, not an established upstream outage.
- **Nemotron:** the verified Q4 model incorrectly claims that **every team except the Dodgers and Blue Jays** has never appeared in the World Series. It misreads a current-postseason-drought table; the [source replay](2026-11-25-152602-matched-screen/source-verification.json) contradicts its description. Spice Girls has correct people/stage mappings and birthday values, but short names omit full-name fields and dates use hyphens instead of slashes. Car wash initially refused without fetching evidence, then used its verification retry to fetch `Other_uses` from capitalized `Car_Wash` and again refused to choose. Its internal `complete` status is not a semantic pass.

The [separate semantic review](2026-11-25-152602-matched-screen/review.json) retains per-case metrics and original source paths; raw runner grades remain unchanged. Read-only replay verified the five biography intros and both successful Mariners sources, and checked Nemotron's misread drought table. Source snippets and hashes are saved separately.

| Candidate | Research predictions: Mariners / Spice / car wash | Wikipedia calls: Mariners / Spice / car wash | Missing-evidence corrections |
| --- | --- | --- | --- |
| Inkling | 7 / 7 / 10 | 6 / 14 / 10 | 0 |
| Qwen Q4 | 5 / 14 / 2 | 4 / 13 / 0 | 1, car wash; still no evidence |
| Nemotron Q4 | 4 / 20 / 5 | 3 / 19 / 3 | 1, car wash; fetched the wrong page |

### Identity, timing, and comparison limits

The initial native CLI rejected Nemotron's quantized alias, then its generic group selected **Q6_K**. Identity verification correctly blocked all four questions; these are **not Q4 model failures** and no Q6 inference was benchmarked. Direct SDK loading was denied model-management permission; no permission change was attempted. After the user manually selected Q4_K_M and left it unloaded, a [separate four-case retry](2026-11-25-152602-matched-screen/nemotron-q4-retry/settings.json) passed selected-variant/quantization verification and used the exact same gateway image. The original [summary](2026-11-25-152602-matched-screen/summary.json) preserves its four not-run verification records; only those are replaced in the effective table above. Inkling and Qwen were not rerun. Future launcher preflight rejects a conflicting grouped preferred-variant selection before starting the screen.

Inkling and Qwen ran **November 25 UTC**, in that order; Nemotron ran **November 26 UTC** after the user-assisted correction. This is a matched **workflow/settings** screen, not matched hardware/backend or randomized timing. Strata inherited its loaded Inkling model at `/data/models/inkling-UD-Q4_K_XL/Inkling-2-Mini-UD-Q4_K_XL.gguf`, one slot and 32K context; GPU/KV placement remains unverified. Both native profiles verified maximum GPU layer offload with spill allowed, **RAM KV**, flash attention on, parallelism one, and speculative decoding off. Strata's server-controlled context policy also differs from the native truncate-middle policy.

**Recommendation:** advance **Inkling/Strata first and Qwen Q4 second** to repeated trials, not production deployment. Inkling reproduced complete required-task coverage; Qwen offers speed but did not preserve formatting or complete car wash. Nemotron did not reproduce its historical success on this workflow. The screen does not isolate whether the workflow, runtime, stochastic behavior, or background conditions explain those changes. Repeat before tuning placement or changing prompts.

Owned inference/source-replay containers and both matrix locks were removed; native LM Studio returned to **no loaded models**. Production services were not recreated or reconfigured, and shared Strata was not changed. The user's temporary preferred-variant selection is separate from loaded-model restoration; the runner does not restore that manual UI preference.

## November 26 finalist repeats: three trials per case

The [16 new cases](2026-11-26-085353-finalist-repeats/review.json) completed in order **Inkling trial 2, Qwen trial 2, Qwen trial 3, Inkling trial 3**. Each trial used fresh conversations and the same exact questions, original pinned gateway image, temperature 0.2, 32K context, serial inference, token caps and 20-minute deadlines. Native Qwen was unloaded between trials, with the same verified Q4 GGUF and load profile as the first screen. No inference image was rebuilt, no prompts were edited, and no `/map`, parent prediction or synthesis fallback was used.

The [three-trial aggregate](2026-11-26-085353-finalist-repeats/aggregate.json) combines these repeats with each finalist's first matched-workflow screen, **not** older unmatched Inkling validations or Nemotron.

| Configuration | Required-task passes | Unflagged / flagged passes | Complete four-task trials | HTTP-200 responses | HTTP errors / timeouts | Median four-case wall time (range) |
| --- | --- | --- | --- | --- | --- | --- |
| **Inkling UD-Q4_K_XL / Strata** | **12/12** | 9 / 3 | **3/3** | 12/12 | 0 / 0 | **18m13s** (14m14s-19m37s) |
| **Qwen 4B Q4_K_M / LM Studio** | **5/12** | 4 / 1 | **0/3** | 9/12 | 3 / 0 | **7m58s** (6m17s-8m27s) |

`Pass*` is included in required-task counts, not treated as an entirely correct/error-free response. Inkling's three flags concern car-wash directness/verbosity; Qwen's flagged Mariners pass has a false extra fact. Both models made the exact synthetic HA call in all three trials; no HA device operation occurred.

### Per-case repeatability and latency

| Configuration | Case | Required passes / 3 | Other outcomes | Median wall seconds (range), all attempts |
| --- | --- | --- | --- | --- |
| Inkling | HA | 3/3 | None | **14** (12-17) |
| Inkling | Mariners | 3/3 | None | **322** (266-528) |
| Inkling | Spice Girls | 3/3 | None | **467** (437-527) |
| Inkling | Car wash | 3/3* | All overlong/caveated | **165** (137-232) |
| Qwen Q4 | HA | 3/3 | None | **8** (6-8) |
| Qwen Q4 | Mariners | 2/3* | One wrong team set; one counted pass has an extra factual error | **148** (95-298) |
| Qwen Q4 | Spice Girls | 0/3 | Three partials: first wrong date format, then two false name qualifiers | **240** (174-268) |
| Qwen Q4 | Car wash | 0/3 | Three HTTP 503 grounding rejections | **34** (29-54), **no delivered answers** |

These are whole-second end-to-end wall times, not decode TPS. All-attempt medians retain failures instead of selecting successful/fast runs. Qwen's two required-set Mariners passes took 95s and 148s (median **121.5s**, n=2), but the latter includes a false ancillary claim. Its car-wash errors and Spice Girls partials are not comparable-speed successful completions. Four-case totals include every attempt but exclude loads and teardown.

### New trial details and grading caveats

| New trial | HA | Mariners | Spice Girls | Car wash | Required passes | Four-case wall time |
| --- | --- | --- | --- | --- | --- | --- |
| [Inkling trial 2](2026-11-26-085353-finalist-repeats/01-inkling-trial-2/) | Pass; 17s | Pass; 528s | Pass; 467s | Pass*; 165s | **4/4** | **19m37s** |
| [Qwen trial 2](2026-11-26-085353-finalist-repeats/02-qwen-trial-2/) | Pass; 8s | Pass*; 148s | Partial; 268s | Error 503; 54s | **2/4** | **7m58s** |
| [Qwen trial 3](2026-11-26-085353-finalist-repeats/03-qwen-trial-3/) | Pass; 6s | Fail; 298s | Partial; 174s | Error 503; 29s | **1/4** | **8m27s** |
| [Inkling trial 3](2026-11-26-085353-finalist-repeats/04-inkling-trial-3/) | Pass; 14s | Pass; 266s | Pass; 437s | Pass*; 137s | **4/4** | **14m14s** |

- **Inkling** again provided Seattle Mariners only and all five full Spice Girls birth names with exact slash-formatted birthdays. New car-wash answers are **1,172** and **1,358 characters**. Trial 3 says the question is not answerable from Wikipedia, but also explicitly says walking does not replace bringing the vehicle and that "the car must be driven there." This passes the standing conditional-driving requirement; the refusal-like framing and excess research remain prominent quality defects, not hidden clean passes.
- **Qwen's Mariners trial 2** correctly limits the requested answer set to Seattle, but adds that the Miami Marlins have appeared and never won. That is false: the replayed table gives two Marlins titles. It is **Pass*** under the existing required-fields-plus-extra-defect rubric. **Trial 3 fails**: it lists Rockies and Padres alongside Seattle while simultaneously acknowledging their World Series appearances.
- **Qwen's Spice Girls repeats** now use `YYYY/MM/DD`, but both append **"Victoria Caroline Adams (nee Beckham)"**, reversing the birth/married surname. The core names/dates are present, but that is a false qualifier within the requested name field, so **Partial**, consistent with the historical rubric rather than a formatting-only pass.
- **Qwen's car-wash repeats** make zero Wikipedia calls in either attempt, even after the existing explicit verification correction. Trial 2 suggests walking when nearby; trial 3 asks for location/distance. Both miss bringing the car and are blocked by the grounding guard with HTTP 503. These are diagnosed grounding failures, not evidence that the upstream service was down.

For the **16 new cells**, there were **14 HTTP-200 responses, two HTTP 503s, no timeouts, 11 required-task passes, two partials and one failed answer**. The aggregate's **24 cells** have 17 required-task passes, three partials, one failed answer and three HTTP errors. Raw semantic grades are preserved; the separate review records all per-case tool/retry/token metrics. Read-only [source replay](2026-11-26-085353-finalist-repeats/source-verification.json) verified the surname and MLB defects; all five biography source hashes match the first screen.

**Decision:** the repeats strengthen **Inkling/Strata as the preferred tested configuration for this workflow**. Qwen remains faster but is not a correctness-equivalent alternative, and Nemotron has only its earlier one-trial result on the new workflow. The subsequent explicit production decision is recorded above. Next isolate common-sense routing without changing factual grounding globally, and broaden acceptance beyond these four prompts.

This is still only three trials per fixed question, without randomized order, matched seeds, controlled background load, or matched backend/GPU/KV placement. It establishes observed task repeatability in this configuration, not a general reliability rate. Owned containers and both locks were removed, native models returned to unloaded, and shared Strata was confirmed idle with unchanged model/context/slot settings. Production services were not recreated or reconfigured.

## Sources and next action

- [Completed quant/temperature experiment](2026-11-03-quant-temperature-followup/): [Nemotron Q6_K answers](2026-11-03-quant-temperature-followup/nemotron-q6-t02/summary.json) and [settings](2026-11-03-quant-temperature-followup/nemotron-q6-t02/settings.json), plus [Qwen temperature-zero answers](2026-11-03-quant-temperature-followup/qwen4-quants-t00/summary.json) and [settings](2026-11-03-quant-temperature-followup/qwen4-quants-t00/settings.json). These completed results are now included above.
- [Original all-model summary JSON](2026-11-02-model-matrix/summary.json), [CSV](2026-11-02-model-matrix/summary.csv), and [settings](2026-11-02-model-matrix/settings.json).
- [Corrected Qwen summary JSON](2026-11-03-qwen-identity-rerun/summary.json), [CSV](2026-11-03-qwen-identity-rerun/summary.csv), and [settings](2026-11-03-qwen-identity-rerun/settings.json).
- [Standing test cases and expected fields](../TEST_CASES.md).
- [Historical experiments, including earlier Spark and Nemotron outcomes](../MODEL_EXPERIMENTS.md).

### Recommended next experiments, in priority order

1. **Isolate car-wash routing separately.** For Inkling and Qwen Q4_K_M, compare the exact question through a minimal direct chat without research tools and the existing `/new /query` route at 0.2, with three fresh trials per route/model (12 responses). Inkling gets the required reasoning right but over-researches and caveats it; Qwen repeatedly fails the decision and grounding behavior. If direct chat succeeds but the research route fails, investigate the prompt/tool contract. Do not remove grounding globally or assume direct chat will pass; an earlier Inkling no-tool smoke test failed this case. Treat this as a diagnostic ablation, not a replacement score.
2. **Broaden Inkling acceptance after the approved switch.** Three trials per finalist are now complete. Add diverse unseen factual/list-completeness questions and synthetic HA tool schemas, keeping answer correctness, unsupported extras, tool correctness, formatting, latency and directness separate. The four standing prompts do not establish broad reliability. Do not silently promote a model or execute real HA device actions as part of this acceptance work.
3. **Test GPU KV placement separately for performance.** On one small finalist, compare explicit RAM KV versus GPU KV with the same model, context, prompt, and sampling settings. Keep maximum GPU layer offload and RAM spill policy unchanged; verify the actual profile after each load. Record TTFT, tokens/second, wall time, CPU/GPU usage, VRAM/shared-memory pressure, and any failures. GPU KV is not assumed faster: it can increase memory pressure on these GPUs. Do not change cache placement inside a quality or temperature comparison.
4. **Then consider temperature 0.1, not another unreplicated zero sweep.** Compare 0.1 and 0.2 on the selected finalist with multiple fresh trials and, where the runtime supports it, the same recorded set of seeds. Seed control improves comparability but is not a guarantee of determinism. Change only temperature; preserve prompts, cache settings, context, and limits.

Additional targeted diagnostics can follow the results: separate date/name preservation defects from factual errors using the retained researcher evidence, and investigate Qwen's literal tool-call markup/template compatibility before increasing its token budget. Avoid changing prompts, sampling, context, and inference placement together: the current evidence does not identify which of these is the root cause.

The small three-candidate matched-workflow screen and [16 additional finalist cases](2026-11-26-085353-finalist-repeats/review.json) are complete and reviewed. The [24-cell finalist aggregate](2026-11-26-085353-finalist-repeats/aggregate.json) uses three trials per candidate, excluding unmatched earlier runs and Nemotron. The direct-versus-gateway ablation, broader acceptance set, GPU-KV experiment, and temperature experiment have not been launched.

**The benchmark runs did not reconfigure production.** The subsequent user-approved November 26 switch makes Inkling/Strata the official shared backend; it does not change raw grades or original benchmark results, and no real HA device actions were executed as part of validation.

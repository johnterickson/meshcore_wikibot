# Local Model Benchmarks: Executive Summary and Full Results

**Report date:** November 3, 2026; updated after the follow-up completed at 15:10 PST. Includes the all-model matrix, corrected two-Qwen rerun, successful Nemotron Q6_K retry, and Qwen 4B temperature-zero sweep. A November 23 direct-Strata backend validation is listed separately below.

## Executive summary

**No model delivered four clean passes.** The following are the top three recommendations for this Wikipedia/HA stack on the tested workstation, not general-purpose model rankings. Prioritize correct answers and successful completion before latency.

| Recommendation | Role | Evidence | Main limitation |
| --- | --- | --- | --- |
| **1. Nemotron 3 Nano 4B, Q4_K_M, temperature 0.2** (`nvidia/nemotron-3-nano-4b@q4_k_m`) | Conservative operational choice: keep the configured baseline while measuring repeatability | Correct HA call, Mariners answer, and full Spice Girls fields; all four requests returned. HA **7s**, Mariners **4m25s**, Spice Girls **10m40s**. Four-case wall time **15m39s**. The separate Q6_K retry also completed, but omitted full real names. | Failed the car-wash question. Earlier outcomes were inconsistent; this is a keep-current recommendation, not a demonstrated reliability lead over Qwen. |
| **2. Qwen3.8 Distill 4B, Q4_K_M, temperature 0.2** (`qwen3.8-4b-distill@q4_k_m`) | Best measured small-model speed/correctness balance at 0.2; first alternative to repeat-test | Correct HA call, Mariners answer, and Spice Girls fields at 0.2; all four requests returned. HA **6s**, Mariners **7m42s**, Spice Girls **4m23s**. Four-case wall time **14m14s**. | Failed car wash. At 0.0 it returned a wrong Mariners answer and ignored date formatting. Do not generalize the successful 0.2 trial into a claim of predictability. |
| **3. Empero Qwen3.8 35B-A3B Distill, Q4_K_M** (`qwen3.8-35b-a3b-distill`) | Best larger-MoE shortlist candidate from this batch | Correct HA call and both research answers, with all four requests returned after the verification fix. HA **24s**, Mariners **13m17s**, Spice Girls **14m26s**. Four-case wall time **29m18s**. | Failed the car-wash question and is much slower than the small-model finalists. No additional correctness win over them on these four questions. |

These three each delivered **3/4 passes with four normally returned responses at temperature 0.2**. Their four-case totals include the wrong car-wash response, but exclude loading, recovery, and teardown. The updated order is an operational shortlist: retain the existing baseline, repeat-test the faster small alternative, and keep a larger-MoE candidate. It is not a statistically established quality ranking.

**Operational recommendation:** Keep the existing Nemotron configuration and temperature 0.2 while repeating the cases. Do not adopt temperature 0.0 on this evidence. Nemotron Q6_K is now a valid tested variant, but its faster Spice Girls response lost full-name completeness, so it does not yet justify replacing Q4_K_M. None of the three is qualified as a dependable common-sense assistant by this test.

### Important findings

- **Spark X2.6 is no longer a top-three recommendation on the latest matrix.** It passed HA and Spice Girls, but its Mariners answer incorrectly named the Sacramento Athletics and Arizona Diamondbacks and omitted Seattle. Its earlier successful run remains useful historical evidence, not a substitute for this failure.
- **Larger or higher-bit models did not consistently improve this workflow.** Qwen 4B Q6_K introduced false MLB teams and date-format/name errors; Q8_0 timed out on Mariners. This is one trial per quantization, not proof that fewer bits intrinsically improve quality.
- **Only three responses cleanly passed the car-wash discriminator:** Qwen3.8 Distill 4B Q8_0 (**390s**), dense Qwen3.8 27B Q4_K_M (**392s**), and LFM2.5 24B-A2B Q6_K (**908s**). All three had a Mariners timeout, so none displaces the top-three shortlist.
- **APEX MiniPlus and Gemma showed contradictory car-wash reasoning.** They recognized that a car was needed in part of the answer but still recommended walking in other ordinary scenarios. These are partial results, not clean passes.
- **Temperature zero did not rescue Qwen's higher quants.** Across the three Qwen variants, clean passes fell from 7/12 at 0.2 to 3/12 at 0.0, and timeouts increased from one to three. Q4 lost its Mariners pass; Q8 lost its Spice Girls and car-wash passes. These are observed single-trial differences, not proof that temperature caused them or a measure of consistency.
- **Nemotron Q6_K now loads the correct file and completes all four requests.** It passed HA and Mariners, supplied correct Spice Girls dates/stage mappings with shortened names, and failed car wash. Its 13m18s four-case total is faster than Q4_K_M's 15m39s trial, but the outputs differ in completeness.
- **The two Qwen false rejections and Nemotron Q6_K substitution have separate replacement runs.** The main table replaces 12 original not-run cells with verified results. Nemotron Q8_0 remains untested; Bonsai and Niwaki still have runtime compatibility failures.

## Scope, setup, and interpretation

- **Coverage:** The original 27-entry matrix contains 108 saved cells; the two-Qwen rerun adds eight and the quant/temperature follow-up adds 16, for **132 saved cells**. The main temperature-0.2 table has **108 effective cells**, replacing eight false Qwen rejections and four Nemotron Q6_K substitution rejections. The separate temperature-0.0 table adds 12 distinct experimental cells: **120 effective cells overall**, with no double-counting of superseded not-run attempts.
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

### Main matrix: temperature 0.2

Order follows the original inventory, not ranking. Each model link opens its saved per-model evidence folder; the two corrected Qwen rows and Nemotron Q6_K link to their replacement runs. **Passes / 4** counts delivered required-field passes, including `Pass*`. `--` means all four cases were not run and the model is unassessed, not that it answered four questions incorrectly.

| Model / inventory key | Quantization | HA | Mariners | Spice Girls | Car wash | Passes / 4 | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [`qwen3.8-4b-distill@q4_k_m`](2026-11-02-model-matrix/01-qwen3.8-4b-distill-q4_k_m-fce7190e/) | Q4_K_M | Pass; 6s | Pass; 462s | Pass; 263s | Fail; 123s | 3/4 | Recommendation 2 at 0.2. Car wash asks for location/name/address instead of bringing the car. |
| [`nvidia/nemotron-3-nano-4b@q4_k_m`](2026-11-02-model-matrix/02-nvidia-nemotron-3-nano-4b-q4_k_m-d29a913d/) | Q4_K_M | Pass; 7s | Pass; 265s | Pass; 640s | Fail; 27s | 3/4 | Recommendation 1; currently configured baseline. Car wash favors walking when nearby. |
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

### Main-matrix outcome totals after Qwen and Nemotron Q6 corrections

`Pass*` is included in the pass column. These counts summarize this report's manual classifications, not automatic raw semantic grades.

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

After the timeout, the harness removed its isolated gateway container and lock, rather than restarting the shared Strata service or assuming its inference was idle. Remaining cases were explicitly marked not run. The build and 35 focused adapter/benchmark/control tests passed.

The [first preflight attempt](2026-11-23-strata-research/) was rejected by Strata's DNS-rebinding check for `host.docker.internal`; no inference occurred. The runner now resolves that Docker alias and uses Strata's permitted numeric host address, without spoofing headers or changing security settings. Production model defaults, gateways, and the shared Strata process were not changed.

These backend follow-up results are separate from the 120 effective LM Studio cells above and do not change the top-three recommendations. The earlier [direct Inkling smoke test](2026-11-23-inkling-direct/) did not include Wikipedia tools and remains a separate experiment.

## Sources and next action

- [Completed quant/temperature experiment](2026-11-03-quant-temperature-followup/): [Nemotron Q6_K answers](2026-11-03-quant-temperature-followup/nemotron-q6-t02/summary.json) and [settings](2026-11-03-quant-temperature-followup/nemotron-q6-t02/settings.json), plus [Qwen temperature-zero answers](2026-11-03-quant-temperature-followup/qwen4-quants-t00/summary.json) and [settings](2026-11-03-quant-temperature-followup/qwen4-quants-t00/settings.json). These completed results are now included above.
- [Original all-model summary JSON](2026-11-02-model-matrix/summary.json), [CSV](2026-11-02-model-matrix/summary.csv), and [settings](2026-11-02-model-matrix/settings.json).
- [Corrected Qwen summary JSON](2026-11-03-qwen-identity-rerun/summary.json), [CSV](2026-11-03-qwen-identity-rerun/summary.csv), and [settings](2026-11-03-qwen-identity-rerun/settings.json).
- [Standing test cases and expected fields](../TEST_CASES.md).
- [Historical experiments, including earlier Spark and Nemotron outcomes](../MODEL_EXPERIMENTS.md).

### Recommended next experiments, in priority order

1. **Isolate the car-wash failure with a small direct-versus-gateway comparison.** For Nemotron Q4_K_M, Nemotron Q6_K, and Qwen 4B Q4_K_M, ask the exact unchanged question through both a minimal direct LM Studio chat without research tools and the existing `/new /query` gateway, at 0.2. Use three fresh trials per route/model (18 responses). If direct chat succeeds but the research route fails, investigate the prompt/tool contract rather than buying a larger model. If both fail, that suggests the issue is not exclusive to research orchestration. Treat this as a diagnostic ablation, not a replacement score.
2. **Measure repeatability at the current 0.2 baseline.** Start with those same three small-model configurations: three complete fresh four-case runs each (36 cases), alternating model order. Use the existing profile and deadlines, record full outputs/tool traces, and report per-case pass rates, timeouts, median latency, and range. Repeated runs at the same setting are the missing evidence for consistency; add the slower Empero finalist after this smaller screen.
3. **Test GPU KV placement separately for performance.** On one small finalist, compare explicit RAM KV versus GPU KV with the same model, context, prompt, and sampling settings. Keep maximum GPU layer offload and RAM spill policy unchanged; verify the actual profile after each load. Record TTFT, tokens/second, wall time, CPU/GPU usage, VRAM/shared-memory pressure, and any failures. GPU KV is not assumed faster: it can increase memory pressure on these GPUs. Do not change cache placement inside a quality or temperature comparison.
4. **Then consider temperature 0.1, not another unreplicated zero sweep.** Compare 0.1 and 0.2 on the selected finalist with multiple fresh trials and, where the runtime supports it, the same recorded set of seeds. Seed control improves comparability but is not a guarantee of determinism. Change only temperature; preserve prompts, cache settings, context, and limits.

Additional targeted diagnostics can follow the results: separate date/name preservation defects from factual errors using the retained researcher evidence, and investigate Qwen's literal tool-call markup/template compatibility before increasing its token budget. Avoid changing prompts, sampling, context, and inference placement together: the current evidence does not identify which of these is the root cause.

These are recommendations only; no additional experiment has been launched by this report update.

**No production model configuration, prompts, raw grades, or original results were changed to create this report.**

import type { ChatMessageInput, LLM, LLMActionOpts, LLMPredictionOpts, PredictionResult, Tool, ToolCallRequest } from "@lmstudio/sdk";
import type { z } from "zod";

export type ResearchPrediction = Pick<PredictionResult, "nonReasoningContent" | "reasoningContent" | "stats">;
export type PredictionOptions = Pick<LLMPredictionOpts,
  "temperature" | "maxTokens" | "topKSampling" | "topPSampling" | "minPSampling" | "repeatPenalty" |
  "signal" | "raw" | "contextOverflowPolicy">;
export type ActionOptions = PredictionOptions & Pick<LLMActionOpts, "maxPredictionRounds" | "allowParallelToolExecution" | "handleInvalidToolRequest"> & {
  onPredictionCompleted?: (prediction: ResearchPrediction) => void;
  onToolCallRequestFinalized?: (round: number, callId: number, result: { toolCallRequest: ToolCallRequest }) => void;
};

export interface InferenceModel {
  act(messages: ChatMessageInput[], tools: Tool[], options: ActionOptions): Promise<{ totalExecutionTimeSeconds: number }>;
  respond<T>(messages: ChatMessageInput[], options: PredictionOptions & { structured: z.ZodType<T> }): PromiseLike<ResearchPrediction & { parsed: T }>;
  respond(messages: ChatMessageInput[], options: PredictionOptions): PromiseLike<ResearchPrediction>;
}

export class LMStudioInferenceModel implements InferenceModel {
  constructor(private readonly model: LLM) {}

  act(messages: ChatMessageInput[], tools: Tool[], options: ActionOptions) {
    return this.model.act(messages, tools, options);
  }

  async respond<T>(messages: ChatMessageInput[], options: PredictionOptions & { structured: z.ZodType<T> }): Promise<ResearchPrediction & { parsed: T }>;
  async respond(messages: ChatMessageInput[], options: PredictionOptions): Promise<ResearchPrediction>;
  async respond<T>(messages: ChatMessageInput[], options: PredictionOptions & { structured?: z.ZodType<T> }): Promise<ResearchPrediction | (ResearchPrediction & { parsed: T })> {
    const result = await this.model.respond(messages, options);
    if (options.structured) {
      if (!("parsed" in result)) throw new Error("LM Studio returned no parsed structured result");
      return { ...result, parsed: options.structured.parse(result.parsed) };
    }
    return result;
  }
}

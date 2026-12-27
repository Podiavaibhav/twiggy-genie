import { randomUUID } from "node:crypto";
import { getAgentConfig, getProfileRecord, recordConversationMemory } from "@twiggy/commerce";
import { runDeterministicAgent } from "./deterministic";
import { runLlmAgent } from "./llm";
import { appendMessage, loadOrCreateSession, saveState } from "./session";
import { previewSummaryFromState, type AgentEvent } from "./types";

export * from "./types";
export * from "./intent";
export { GENIE_SYSTEM_PROMPT, buildSystemPrompt, GENIE_SYSTEM_PROMPT_VERSION } from "./prompts/genie-system";
export { loadOrCreateSession, listSessionMessages } from "./session";
export { runDeterministicAgent } from "./deterministic";
export { runLlmAgent } from "./llm";

export interface RunAgentChatParams {
  userId: string;
  sessionId?: string;
  message: string;
  engine?: "auto" | "llm" | "deterministic";
}

export function resolveAgentEngine(requested?: "auto" | "llm" | "deterministic"): "llm" | "deterministic" {
  const cfg = getAgentConfig();
  const engine = requested ?? "auto";
  if (engine === "deterministic") return "deterministic";
  if (engine === "llm") return "llm";
  const configured = cfg.engine;
  if (configured === "deterministic" || configured === "off") return "deterministic";
  if ((cfg.provider === "google" || cfg.provider === "gemini") && cfg.geminiApiKey.length > 0) return "llm";
  return "deterministic";
}

/**
 * Run one Genie turn for the authenticated user and stream typed agent events.
 * Persists the conversation text and typed state. Never trusts LLM output as
 * proof of a commerce action: all actions go through shared commerce services.
 */
export async function* runAgentChat(params: RunAgentChatParams): AsyncGenerator<AgentEvent> {
  const sessionKey = params.sessionId?.trim() || randomUUID();
  const loaded = await loadOrCreateSession(params.userId, sessionKey);
  const { state, history } = loaded;
  const profile = await getProfileRecord(params.userId);

  yield { type: "session", sessionId: sessionKey };
  yield { type: "state", stage: state.stage };

  // Persist the user message before generation; history excludes it.
  await appendMessage(loaded.sessionId, "user", params.message);

  let text = "";
  let streamError: string | null = null;
  const engineUsed = resolveAgentEngine(params.engine);

  const generator =
    engineUsed === "llm"
      ? runLlmAgent({
          userId: params.userId,
          message: params.message,
          state,
          profile,
          history,
        })
      : runDeterministicAgent({
          userId: params.userId,
          message: params.message,
          state,
          profile,
        });

  try {
    for await (const ev of generator) {
      if (ev.type === "text-delta") text += ev.text;
      if (ev.type === "error") streamError = ev.message;
      yield ev;
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Unexpected agent error";
    console.error("Agent turn failed:", detail);
    streamError = "Something went wrong while generating a response. Your cart is safe; please try again.";
    yield { type: "error", code: "AGENT_ERROR", message: streamError };
  }

  const finalMessage = (text || streamError || "").trim();
  if (finalMessage) {
    await appendMessage(loaded.sessionId, "assistant", finalMessage);
  }
  await saveState(loaded.sessionId, state);

  // Bonus: remember what the user talks about so Genie can recommend their
  // usual. Best-effort: a memory failure must never fail the chat turn.
  try {
    await recordConversationMemory(params.userId, params.message);
  } catch (err) {
    console.error("Memory update failed:", err instanceof Error ? err.message : String(err));
  }

  yield {
    type: "done",
    sessionId: sessionKey,
    message: finalMessage,
    stage: state.stage,
    preview: previewSummaryFromState(state),
  };
}

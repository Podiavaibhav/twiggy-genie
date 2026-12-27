"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  CloudSun,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  Mic,
  Send,
  Square,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import type { ProfileOutput } from "@twiggy/contracts";
import type {
  CartOutput,
  ChatCard,
  ChatEvent,
  ChatMessage,
  GenieStage,
  GroupOrderOutput,
  MomentOutput,
  OrderOutput,
  PreviewOutput,
  SessionMessage,
  TraceStep,
  UserMemoryOutput,
} from "@/lib/types";
import { api, apiMessage } from "@/lib/client";
import { allergenLabel, cn, DIET_LABELS, inr } from "@/lib/utils";
import { Button, InlineNote } from "@/components/ui";
import { SideSheet } from "@/components/overlays";
import { useCart } from "@/components/cart/CartProvider";
import { CartPanel } from "@/components/cart/CartPanel";
import {
  CartPreviewCard,
  CartSummaryCard,
  ClarificationCard,
  GroupOrderCard,
  OrderStatusCard,
  OrderSuccessCard,
  RecommendationCard,
} from "./GenieCards";
import { GenieMarkdown } from "./GenieMarkdown";

const SESSION_KEY = "twiggy-genie-session";
const SUGGESTIONS = [
  "What should I eat right now?",
  "Something spicy and vegetarian under ₹300, no peanuts.",
  "Find a Jain-friendly dinner.",
  "Abhi kya khaun? Kuch teekha aur sasta.",
  "Repeat my usual order.",
  "Start a group order from Desi Cafe 55.",
  "A dessert under ₹150.",
];

const VOICE_REPLIES_KEY = "twiggy-voice-replies";

function stripForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/^\s*\d+\.\s+/gm, "")
    .replace(/[*_>#|]/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function detectSpeechLang(text: string): "hi-IN" | "en-IN" {
  if (/[\u0900-\u097F]/.test(text)) return "hi-IN";
  if (/\b(kya|kyun|kaise|karo|kar do|chahiye|mujhe|haan|nahi|thoda|accha|acha|wahi|mera|abhi|khaun|hai|bhai|yaar|kitna|kitne|sasta|teekha)\b/i.test(text)) {
    return "hi-IN";
  }
  return "en-IN";
}

function speakText(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const clean = stripForSpeech(text);
  if (!clean) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(clean);
  const lang = detectSpeechLang(text);
  utterance.lang = lang;
  utterance.rate = 1.02;
  utterance.pitch = 1;
  const voices = window.speechSynthesis.getVoices();
  const voice =
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2))) ??
    voices.find((v) => v.lang.toLowerCase().includes("en-in")) ??
    voices.find((v) => v.lang.toLowerCase().startsWith("en"));
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}

function stopSpeaking(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = String(reader.result ?? "");
      resolve(value.includes(",") ? value.slice(value.indexOf(",") + 1) : value);
    };
    reader.onerror = () => reject(new Error("Could not read the recording."));
    reader.readAsDataURL(blob);
  });
}

const STAGE_LABELS: Partial<Record<GenieStage, string>> = {
  IDLE: "Ready",
  UNDERSTANDING: "Listening",
  NEEDS_CLARIFICATION: "Needs a detail",
  SEARCHING: "Searching",
  RECOMMENDING: "Suggesting",
  EDITING_CART: "Updating cart",
  CART_READY: "Cart ready",
  PREVIEWING: "Preparing preview",
  AWAITING_CONFIRMATION: "Waiting for your confirmation",
  PLACING_ORDER: "Placing order",
  ORDER_PLACED: "Order placed",
  TRACKING: "Tracking order",
  ERROR: "Needs attention",
};

let localId = 0;
function nextId(prefix: string): string {
  localId += 1;
  return `${prefix}-${Date.now()}-${localId}`;
}

function cardFromEvent(kind: ChatCard["kind"], data: Record<string, unknown>): ChatCard {
  return { kind, data } as ChatCard;
}

function TraceList({ trace }: { trace: TraceStep[] }) {
  if (trace.length === 0) {
    return (
      <div className="px-4 py-6 text-center">
        <Wrench className="mx-auto mb-2.5 h-5 w-5 text-accent/60" aria-hidden />
        <p className="text-xs leading-relaxed text-muted">
          Genie&apos;s checks will appear here as it works — searches, cart edits, previews and placement.
        </p>
      </div>
    );
  }
  return (
    <ol className="space-y-1.5 px-3 py-3">
      {trace.map((step) => (
        <li key={step.id} className="rounded-lg border border-border bg-black/20">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-start gap-2.5 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
              <span className="mt-0.5 shrink-0" aria-hidden>
                {step.status === "running" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : step.status === "done" ? (
                  <Check className="h-3.5 w-3.5 text-success" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 text-danger" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-mono text-[11px] text-accent">
                  {step.toolName}
                </span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-cream/85">{step.label}</span>
                {step.summary ? (
                  <span className="mt-1 block text-[11px] leading-snug text-muted">{step.summary}</span>
                ) : null}
                {typeof step.durationMs === "number" ? (
                  <span className="mt-0.5 block text-[10px] text-muted">
                    {step.durationMs < 1000 ? `${step.durationMs} ms` : `${(step.durationMs / 1000).toFixed(1)} s`}
                  </span>
                ) : null}
              </span>
              <ChevronDown
                className="mt-1 h-3.5 w-3.5 shrink-0 text-muted transition-transform group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <div className="border-t border-border px-3 py-2.5">
              <p className="text-[11px] text-muted">Input</p>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-muted-strong">
                {JSON.stringify(step.input, null, 2)}
              </pre>
            </div>
          </details>
        </li>
      ))}
    </ol>
  );
}

export function GenieWorkspace({ profile }: { profile: ProfileOutput }) {
  const { setCart, refresh } = useCart();
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [trace, setTrace] = React.useState<TraceStep[]>([]);
  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [stage, setStage] = React.useState<GenieStage | null>(null);
  const [input, setInput] = React.useState("");
  const [streaming, setStreaming] = React.useState(false);
  const [genieError, setGenieError] = React.useState<string | null>(null);
  const [activityOpen, setActivityOpen] = React.useState(false);
  const [recording, setRecording] = React.useState(false);
  const [voiceBusy, setVoiceBusy] = React.useState(false);
  const [voiceError, setVoiceError] = React.useState<string | null>(null);
  const [voiceReplies, setVoiceReplies] = React.useState(false);
  const [moment, setMoment] = React.useState<MomentOutput | null>(null);
  const [memory, setMemory] = React.useState<UserMemoryOutput | null>(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const chunksRef = React.useRef<Blob[]>([]);
  const streamRef = React.useRef<MediaStream | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const vadTimerRef = React.useRef<number | null>(null);
  const voiceRepliesRef = React.useRef(false);
  const abortRef = React.useRef<AbortController | null>(null);
  const threadRef = React.useRef<HTMLDivElement | null>(null);
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null);
  const restoredRef = React.useRef(false);

  // Restore the previous session for this browser tab (text only).
  React.useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;
    let saved: string | null = null;
    try {
      saved = window.sessionStorage.getItem(SESSION_KEY);
    } catch {
      saved = null;
    }
    if (!saved) return;
    setSessionId(saved);
    void (async () => {
      try {
        const data = await api<{ sessionId: string; messages: SessionMessage[] }>(
          `/agent/sessions/${encodeURIComponent(saved)}`,
        );
        if (!data.messages || data.messages.length === 0) return;
        setMessages(
          data.messages
            .filter((m) => m.role === "user" || m.role === "assistant")
            .map((m) => ({
              id: m.id,
              role: m.role as "user" | "assistant",
              text: m.content,
              cards: [],
            })),
        );
      } catch {
        // A stale or deleted session simply starts fresh.
      }
    })();
  }, []);

  // Bonus: voice preference, time/weather context and saved memory.
  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VOICE_REPLIES_KEY) === "1";
      setVoiceReplies(saved);
      voiceRepliesRef.current = saved;
    } catch {
      // Ignore storage failures.
    }
    let cancelled = false;
    void (async () => {
      try {
        const m = await api<MomentOutput>("/agent/moment");
        if (!cancelled) setMoment(m);
      } catch {
        // Time/weather context is optional.
      }
      try {
        const mem = await api<UserMemoryOutput>("/agent/memory");
        if (!cancelled) setMemory(mem);
      } catch {
        // Memory is optional.
      }
    })();
    if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the newest message in view.
  React.useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, trace]);

  // Auto-grow the composer up to ~5 lines.
  React.useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  React.useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopSpeaking();
      stopVad();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  // Live order tracking pushed into chat over SSE. Subscribe to the newest
  // active order shown in the thread; update its card(s) as the simulator moves.
  const activeOrderId = React.useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i]!;
      if (m.role !== "assistant") continue;
      for (let j = m.cards.length - 1; j >= 0; j -= 1) {
        const card = m.cards[j]!;
        if (card.kind !== "order-success" && card.kind !== "order-status") continue;
        const order = card.data.order;
        if (order && order.status !== "DELIVERED" && order.status !== "CANCELLED") {
          return order.orderId;
        }
      }
    }
    return null;
  }, [messages]);

  React.useEffect(() => {
    if (!activeOrderId) return;
    let closed = false;
    const es = new EventSource(`/api/backend/orders/${encodeURIComponent(activeOrderId)}/events`);
    const handleOrder = (ev: MessageEvent<string>) => {
      if (closed) return;
      try {
        const next = JSON.parse(ev.data) as OrderOutput;
        if (!next?.orderId) return;
        setMessages((prev) =>
          prev.map((m) => ({
            ...m,
            cards: m.cards.map((card) => {
              if (card.kind !== "order-success" && card.kind !== "order-status") return card;
              if (card.data.order?.orderId !== next.orderId) return card;
              return { ...card, data: { ...card.data, order: next, live: true } };
            }),
          })),
        );
        if (next.status === "DELIVERED" || next.status === "CANCELLED") {
          closed = true;
          es.close();
        }
      } catch {
        // Ignore a malformed event; EventSource reconnects automatically.
      }
    };
    es.addEventListener("order", handleOrder as EventListener);
    return () => {
      closed = true;
      es.removeEventListener("order", handleOrder as EventListener);
      es.close();
    };
  }, [activeOrderId]);

  const applyEvent = React.useCallback(
    (event: ChatEvent, assistantId: string) => {
      switch (event.type) {
        case "session": {
          setSessionId(event.sessionId);
          try {
            window.sessionStorage.setItem(SESSION_KEY, event.sessionId);
          } catch {
            // Ignore storage failures (private mode).
          }
          break;
        }
        case "text-delta": {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, text: m.text + event.text } : m)),
          );
          break;
        }
        case "tool-call": {
          setTrace((prev) => {
            if (prev.some((t) => t.id === event.toolCallId)) return prev;
            return [
              ...prev,
              {
                id: event.toolCallId,
                toolName: event.toolName,
                label: event.label,
                input: event.input,
                status: "running",
              },
            ];
          });
          break;
        }
        case "tool-result": {
          setTrace((prev) =>
            prev.map((t) =>
              t.id === event.toolCallId
                ? {
                    ...t,
                    status: event.ok ? "done" : "error",
                    summary: event.summary,
                    durationMs: event.durationMs,
                    label: event.label,
                  }
                : t,
            ),
          );
          break;
        }
        case "card": {
          const card = cardFromEvent(event.kind, event.data);
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, cards: [...m.cards, card] } : m)),
          );
          if (event.kind === "cart") {
            const cart = event.data.cart as CartOutput | undefined;
            if (cart) setCart(cart);
          }
          if (event.kind === "order-success") {
            const order = event.data.order as OrderOutput | undefined;
            if (order) {
              setTrace((prev) => prev);
            }
            void refresh();
          }
          break;
        }
        case "state": {
          setStage(event.stage);
          break;
        }
        case "error": {
          setGenieError(event.message);
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, error: event.message, pending: false } : m)),
          );
          break;
        }
        case "done": {
          setStage(event.stage);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, text: m.text.length > 0 ? m.text : event.message, pending: false }
                : m,
            ),
          );
          if (voiceRepliesRef.current && event.message) speakText(event.message);
          void refresh();
          void api<UserMemoryOutput>("/agent/memory")
            .then((mem) => setMemory(mem))
            .catch(() => undefined);
          break;
        }
      }
    },
    [refresh, setCart],
  );

  const sendMessage = React.useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || streaming) return;
      stopSpeaking();
      setGenieError(null);
      setVoiceError(null);
      setInput("");

      const userMessage: ChatMessage = { id: nextId("user"), role: "user", text, cards: [] };
      const assistantId = nextId("genie");
      const assistantPlaceholder: ChatMessage = {
        id: assistantId,
        role: "assistant",
        text: "",
        cards: [],
        pending: true,
      };
      setMessages((prev) => [...prev, userMessage, assistantPlaceholder]);
      setStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;
      let sawTerminal = false;

      try {
        const res = await fetch("/api/backend/agent/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          signal: controller.signal,
          body: JSON.stringify({ message: text, ...(sessionId ? { sessionId } : {}) }),
        });

        if (!res.ok || !res.body) {
          let message = "Genie could not respond. Your cart is safe — please try again.";
          try {
            const json = (await res.json()) as { error?: { message?: string; code?: string } };
            if (json?.error?.message) message = json.error.message;
            if (res.status === 401) message = "Your session expired. Please sign in again.";
          } catch {
            // Keep the default message.
          }
          setGenieError(message);
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, error: message, pending: false } : m)),
          );
          return;
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const handleLine = (line: string) => {
          const trimmed = line.trim();
          if (!trimmed) return;
          try {
            const event = JSON.parse(trimmed) as ChatEvent;
            if (event.type === "done" || event.type === "error") sawTerminal = true;
            applyEvent(event, assistantId);
          } catch {
            // Ignore a malformed partial line.
          }
        };

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) handleLine(line);
        }
        buffer += decoder.decode();
        if (buffer.trim()) handleLine(buffer);
      } catch (err) {
        if ((err as Error).name === "AbortError") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    pending: false,
                    text: m.text.length > 0 ? `${m.text} (stopped)` : "Stopped. Your cart is unchanged.",
                  }
                : m,
            ),
          );
        } else {
          const message = apiMessage(err);
          setGenieError(message);
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, error: message, pending: false } : m)),
          );
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        if (!sawTerminal) {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId && m.pending ? { ...m, pending: false } : m)),
          );
        }
      }
    },
    [applyEvent, sessionId, streaming],
  );

  function stopStreaming() {
    abortRef.current?.abort();
    stopSpeaking();
  }

  function toggleVoiceReplies() {
    const next = !voiceReplies;
    setVoiceReplies(next);
    voiceRepliesRef.current = next;
    try {
      window.localStorage.setItem(VOICE_REPLIES_KEY, next ? "1" : "0");
    } catch {
      // Ignore storage failures.
    }
    if (!next) stopSpeaking();
  }

  function stopVad() {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
  }

  function startVad(stream: MediaStream) {
    const w = window as typeof window & { webkitAudioContext?: typeof AudioContext };
    const AudioCtor = window.AudioContext ?? w.webkitAudioContext;
    if (!AudioCtor) return;
    let ctx: AudioContext;
    try {
      ctx = new AudioCtor();
    } catch {
      return;
    }
    audioCtxRef.current = ctx;
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.4;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const startedAt = Date.now();
    let peakRms = 0;
    let speechStartedAt = 0;
    let lastLoudAt = 0;
    vadTimerRef.current = window.setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) {
        const v = ((data[i] ?? 128) - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / data.length);
      if (rms > peakRms) peakRms = rms;
      const speechThreshold = Math.max(0.015, peakRms * 0.25);
      const now = Date.now();
      if (rms > speechThreshold) {
        if (speechStartedAt === 0) speechStartedAt = now;
        lastLoudAt = now;
      }
      if (speechStartedAt > 0 && now - lastLoudAt >= 1300) {
        stopRecording();
        return;
      }
      if (now - startedAt >= 45000) stopRecording();
    }, 100);
  }

  async function startRecording() {
    setVoiceError(null);
    stopSpeaking();
    if (streaming || voiceBusy) return;
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setVoiceError("Voice input is not supported in this browser. Please type your message.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stopVad();
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/webm" });
        chunksRef.current = [];
        if (blob.size < 800) {
          setVoiceError("That recording was too short. Tap the mic and speak your order.");
          return;
        }
        void transcribeAndSend(blob);
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      startVad(stream);
      setRecording(true);
    } catch {
      setVoiceError("Microphone access was blocked. Allow mic access in the browser or type your message.");
    }
  }

  function stopRecording() {
    stopVad();
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    setRecording(false);
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }

  function toggleRecording() {
    if (recording) stopRecording();
    else void startRecording();
  }

  async function transcribeAndSend(blob: Blob) {
    setVoiceBusy(true);
    setVoiceError(null);
    let transcript = "";
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20_000);
    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await api<{ transcript: string }>("/voice/transcribe", {
        method: "POST",
        body: { audioBase64, mimeType: blob.type || "audio/webm" },
        signal: controller.signal,
      });
      transcript = res.transcript?.trim() ?? "";
      if (!transcript) {
        setVoiceError("I couldn't hear any words. Please try again or type your message.");
        return;
      }
    } catch (err) {
      setVoiceError(
        (err as Error).name === "AbortError"
          ? "Voice transcription timed out. Please try again or type your message."
          : apiMessage(err),
      );
      return;
    } finally {
      window.clearTimeout(timeout);
      setVoiceBusy(false);
    }
    setInput("");
    await sendMessage(transcript);
  }

  function newChat() {
    abortRef.current?.abort();
    stopSpeaking();
    if (recording) stopRecording();
    setVoiceError(null);
    setMessages([]);
    setTrace([]);
    setStage(null);
    setGenieError(null);
    setSessionId(null);
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage failures.
    }
    textareaRef.current?.focus();
  }

  function handleSubmit(e?: React.FormEvent) {
    e?.preventDefault();
    void sendMessage(input);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void sendMessage(input);
    }
  }

  const stageLabel = stage ? STAGE_LABELS[stage] : null;
  const isThinking = streaming && messages.some((m) => m.role === "assistant" && m.pending && m.text.length === 0);

  return (
    <div className="mx-auto w-full max-w-content px-4 py-4 md:px-6 lg:h-[calc(100svh-4rem)] lg:overflow-hidden">
      <div className="grid h-full min-h-0 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(250px,0.58fr)_minmax(285px,0.82fr)]">
        {/* Conversation column */}
        <section
          className="tg-panel flex min-h-[calc(100svh-8.5rem)] flex-col overflow-hidden lg:min-h-0 lg:h-full"
          aria-label="Genie conversation"
        >
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
            <div>
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/15 font-editorial text-lg text-accent" aria-hidden>
                  g
                </span>
                <div>
                  <h1 className="font-editorial text-2xl leading-none text-cream">Genie</h1>
                  <p className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                    <span
                      className={cn(
                        "inline-block h-1.5 w-1.5 rounded-full",
                        streaming ? "animate-pulse bg-accent" : stage === "AWAITING_CONFIRMATION" ? "bg-warning" : "bg-success",
                      )}
                      aria-hidden
                    />
                    {streaming ? "Working through your request…" : stageLabel ?? "Your dining concierge"}
                  </p>
                </div>
              </div>
              <p className="mt-2.5 text-[11px] leading-relaxed text-muted">
                Profile rules: <span className="text-muted-strong">{DIET_LABELS[profile.diet] ?? profile.diet}</span>
                {profile.allergens.length > 0
                  ? ` · avoiding ${profile.allergens.map((a) => allergenLabel(a).toLowerCase()).join(", ")}`
                  : " · no allergens set"}
                {` · budget ${inr(profile.budget)} · ${profile.city}`}{" "}
                <Link href="/profile" className="tg-link">
                  Edit
                </Link>
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleVoiceReplies}
                aria-pressed={voiceReplies}
                className="tg-btn tg-btn-ghost !px-2.5 !py-2 text-xs"
                title={voiceReplies ? "Voice replies are on. Tap to mute." : "Read Genie replies aloud"}
              >
                {voiceReplies ? (
                  <Volume2 className="h-4 w-4 text-accent" aria-hidden />
                ) : (
                  <VolumeX className="h-4 w-4" aria-hidden />
                )}
                <span className="hidden sm:inline">{voiceReplies ? "Voice on" : "Voice off"}</span>
              </button>
              <button
                type="button"
                onClick={() => setActivityOpen(true)}
                className="tg-btn tg-btn-ghost !px-2.5 !py-2 text-xs lg:hidden"
              >
                <ListChecks className="h-4 w-4" aria-hidden />
                Activity{trace.length > 0 ? ` (${trace.length})` : ""}
              </button>
              <button
                type="button"
                onClick={newChat}
                className="tg-btn tg-btn-ghost !px-2.5 !py-2 text-xs"
                title="Start a new conversation"
              >
                <MessageSquarePlus className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">New chat</span>
              </button>
            </div>
          </header>

          <div ref={threadRef} className="tg-scroll-thin flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-5" aria-live="polite">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center py-6">
                <span className="tg-eyebrow">Say it your way</span>
                <h2 className="mt-3 max-w-md font-editorial text-3xl leading-[1.08] text-cream sm:text-4xl">
                  Tell Genie what you want to eat
                </h2>
                <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-strong">
                  Tell Genie a mood, a budget, a cuisine or a time limit. It checks your diet, allergens and delivery
                  time before suggesting a dish — and never places an order without your explicit confirmation.
                </p>
                {moment ? (
                  <p className="mt-4 inline-flex w-fit flex-wrap items-center gap-1.5 rounded-md border border-border bg-elevated px-3 py-1.5 text-[11px] text-muted-strong">
                    <CloudSun className="h-4 w-4 text-muted" aria-hidden />
                    {moment.partOfDay.replace("-", " ")} in {moment.city} · {moment.localTime}
                    {moment.weather
                      ? ` · ${Math.round(moment.weather.temperatureC)}°C, ${moment.weather.condition.toLowerCase()}`
                      : ""}
                  </p>
                ) : null}
                {memory?.usualOrder ? (
                  <p className="mt-2 max-w-md text-[11px] text-muted">
                    Remembered usual:{" "}
                    <span className="text-muted-strong">
                      {memory.usualOrder.items.map((i) => `${i.quantity} × ${i.dishName}`).join(", ")} from{" "}
                      {memory.usualOrder.restaurantName}
                    </span>
                  </p>
                ) : memory && memory.favoriteDishes.length > 0 ? (
                  <p className="mt-2 max-w-md text-[11px] text-muted">
                    Remembered favourite:{" "}
                    <span className="text-muted-strong">{memory.favoriteDishes[0]!.name}</span>
                  </p>
                ) : null}
                <div className="mt-5 flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={streaming}
                      onClick={() => void sendMessage(s)}
                      className="rounded-md border border-border bg-elevated px-3 py-2 text-left text-xs text-muted-strong transition-colors hover:border-border-strong hover:text-cream disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="mt-5 text-[11px] text-muted">
                  Example: <span className="text-muted-strong">&ldquo;Something spicy under ₹300 that arrives in 30 minutes, no peanuts, I&apos;m vegetarian.&rdquo;</span>
                </p>
              </div>
            ) : (
              messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="flex justify-end">
                    <div className="max-w-[86%] rounded-2xl rounded-br-sm border border-border bg-soft px-4 py-2.5 text-sm leading-relaxed text-cream">
                      {m.text}
                    </div>
                  </div>
                ) : (
                  <div key={m.id} className="flex gap-3">
                    <span
                      className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-soft font-editorial text-base text-accent"
                      aria-hidden
                    >
                      g
                    </span>
                    <div className="min-w-0 flex-1 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="tg-eyebrow !text-[10px]">Genie</p>
                        {m.text ? (
                          <button
                            type="button"
                            onClick={() => speakText(m.text)}
                            className="rounded p-1 text-muted transition-colors hover:text-accent"
                            title="Read this reply aloud"
                            aria-label="Read this reply aloud"
                          >
                            <Volume2 className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        ) : null}
                      </div>
                      {m.text ? (
                        <div>
                          <GenieMarkdown text={m.text} />
                          {m.pending ? (
                            <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-accent" aria-hidden />
                          ) : null}
                        </div>
                      ) : m.pending ? (
                        <div className="flex items-center gap-1.5 py-1" role="status" aria-label="Genie is thinking">
                          <span className="tg-typing-dot h-1.5 w-1.5 rounded-full bg-accent" />
                          <span className="tg-typing-dot h-1.5 w-1.5 rounded-full bg-accent [animation-delay:0.15s]" />
                          <span className="tg-typing-dot h-1.5 w-1.5 rounded-full bg-accent [animation-delay:0.3s]" />
                        </div>
                      ) : null}

                      {m.error ? (
                        <InlineNote tone="danger">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                          <span>{m.error}</span>
                        </InlineNote>
                      ) : null}

                      {m.cards.map((card, idx) => (
                        <GenieCardRenderer
                          key={`${m.id}-card-${idx}`}
                          card={card}
                          onSend={(text) => void sendMessage(text)}
                          disabled={streaming}
                        />
                      ))}
                    </div>
                  </div>
                ),
              )
            )}
          </div>

          {genieError && messages.length === 0 ? (
            <div className="px-4 pb-3 sm:px-5">
              <InlineNote tone="danger">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>{genieError}</span>
              </InlineNote>
            </div>
          ) : null}

          {/* Composer */}
          <form onSubmit={handleSubmit} className="border-t border-border bg-elevated/80 p-3.5 sm:p-4">
            <div className="flex items-end gap-2 rounded-xl border border-border bg-black/30 p-2 focus-within:border-accent/70">
              <label htmlFor="genie-input" className="sr-only">
                Message Genie
              </label>
              <textarea
                id="genie-input"
                ref={textareaRef}
                rows={1}
                value={input}
                maxLength={2000}
                onChange={(e) => {
                  stopSpeaking();
                  setInput(e.target.value);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Tell Genie what you're craving…"
                className="tg-scroll-thin max-h-[140px] min-h-[40px] flex-1 resize-none bg-transparent px-2 py-2 text-sm leading-relaxed text-cream outline-none placeholder:text-muted/80"
                disabled={streaming}
              />
              <button
                type="button"
                onClick={toggleRecording}
                disabled={streaming || voiceBusy}
                aria-pressed={recording}
                aria-label={recording ? "Stop voice recording" : "Voice input"}
                title={recording ? "Stop recording" : "Speak your order in English or Hinglish"}
                className={cn(
                  "tg-btn !rounded-lg !px-3 !py-2.5",
                  recording
                    ? "border-danger bg-danger/15 text-danger"
                    : "tg-btn-secondary",
                )}
              >
                {voiceBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : recording ? (
                  <Square className="h-4 w-4 fill-current" aria-hidden />
                ) : (
                  <Mic className="h-4 w-4" aria-hidden />
                )}
              </button>
              {streaming ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  className="tg-btn tg-btn-secondary !rounded-lg !px-3.5 !py-2.5 text-xs"
                  title="Stop generating. This does not cancel an order already placed."
                >
                  <Square className="h-3.5 w-3.5 fill-current" aria-hidden />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="tg-btn tg-btn-primary !rounded-lg !px-3.5 !py-2.5"
                  aria-label="Send message"
                >
                  <Send className="h-4 w-4" aria-hidden />
                </button>
              )}
            </div>
            {voiceError ? (
              <div className="mt-2">
                <InlineNote tone="danger">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  <span>{voiceError}</span>
                </InlineNote>
              </div>
            ) : null}
            <p className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[10.5px] text-muted">
              <span>
                {recording
                  ? "Listening… speak now; it stops after a short pause, or tap the mic."
                  : voiceBusy
                    ? "Transcribing your voice…"
                    : streaming
                      ? "Genie is working through your request…"
                      : "Enter to send · Shift + Enter for a new line · Tap the mic to speak"}
              </span>
              <span>Genie checks safety before adding anything. You confirm every order.</span>
            </p>
          </form>
        </section>

        {/* Tool trace column (desktop) */}
        <aside className="tg-panel hidden min-h-0 flex-col overflow-hidden lg:flex" aria-label="Tool activity">
          <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-4">
            <div>
              <p className="tg-eyebrow">Tool trace</p>
              <p className="mt-1 text-[11px] text-muted">Every check Genie makes, in order.</p>
            </div>
            <span className="rounded-full border border-border px-2 py-0.5 text-[10px] tabular-nums text-muted-strong">
              {trace.length}
            </span>
          </header>
          <div className="tg-scroll-thin flex-1 overflow-y-auto">
            <TraceList trace={trace} />
          </div>
          {stage ? (
            <footer className="border-t border-border px-4 py-3 text-[11px] text-muted">
              Stage: <span className="text-muted-strong">{STAGE_LABELS[stage] ?? stage}</span>
            </footer>
          ) : null}
        </aside>

        {/* Cart column (desktop) */}
        <aside className="tg-panel hidden min-h-0 flex-col overflow-hidden p-4 lg:flex" aria-label="Cart">
          <div className="tg-scroll-thin flex-1 overflow-y-auto pr-0.5">
            <CartPanel />
          </div>
        </aside>
      </div>

      {/* Activity sheet (mobile/tablet) */}
      <SideSheet
        open={activityOpen}
        onOpenChange={setActivityOpen}
        title="Tool activity"
        description="Every check Genie makes, in order."
      >
        <TraceList trace={trace} />
        {stage ? (
          <p className="mt-4 text-[11px] text-muted">
            Stage: <span className="text-muted-strong">{STAGE_LABELS[stage] ?? stage}</span>
          </p>
        ) : null}
      </SideSheet>

      {/* Mobile cart shortcut when Genie has items */}
      {isThinking ? <span className="sr-only" role="status">Genie is working on your request.</span> : null}
    </div>
  );
}

function GenieCardRenderer({
  card,
  onSend,
  disabled,
}: {
  card: ChatCard;
  onSend: (message: string) => void;
  disabled?: boolean;
}) {
  switch (card.kind) {
    case "recommendations":
      return <RecommendationCard data={card.data} onSend={onSend} disabled={disabled} />;
    case "clarification":
      return <ClarificationCard data={card.data} onSend={onSend} disabled={disabled} />;
    case "cart":
      return <CartSummaryCard data={card.data} />;
    case "cart-preview":
      return <CartPreviewCard data={card.data as PreviewOutput} />;
    case "order-success":
      return <OrderSuccessCard data={card.data} />;
    case "order-status":
      return <OrderStatusCard data={card.data} />;
    case "group-order":
      return <GroupOrderCard data={card.data as { group?: GroupOrderOutput }} />;
    default:
      return null;
  }
}

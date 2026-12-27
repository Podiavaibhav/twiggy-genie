import { rupeesToPaise } from "@twiggy/domain";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function numEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return ["true", "1", "yes", "on"].includes(raw.trim().toLowerCase());
}

export interface CommerceConfig {
  confirmationTtlSeconds: number;
  highValueThresholdPaise: number;
  simulatorEnabled: boolean;
  simulatorStepSeconds: number;
  enforceOpenHours: boolean;
  demoMode: boolean;
  evalTokenEnabled: boolean;
  travelSpeedKmh: number;
}

export function getCommerceConfig(): CommerceConfig {
  return {
    confirmationTtlSeconds: Math.max(1, intEnv("ORDER_CONFIRMATION_TTL_SECONDS", 300)),
    highValueThresholdPaise: rupeesToPaise(numEnv("HIGH_VALUE_CONFIRMATION_THRESHOLD", 2000)),
    simulatorEnabled: boolEnv("ORDER_SIMULATOR_ENABLED", true),
    simulatorStepSeconds: Math.max(1, intEnv("ORDER_SIMULATOR_STEP_SECONDS", 20)),
    enforceOpenHours: boolEnv("ENFORCE_OPEN_HOURS", false),
    demoMode: boolEnv("DEMO_MODE", true),
    evalTokenEnabled: boolEnv("EVAL_TOKEN_ENABLED", true),
    travelSpeedKmh: numEnv("DELIVERY_SPEED_KMH", 20),
  };
}

export function getJwtConfig() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET is missing or too short. Set it in .env (min 16 chars).");
  }
  return {
    secret,
    issuer: process.env.JWT_ISSUER || "twiggy-genie",
    audience: process.env.JWT_AUDIENCE || "twiggy-commerce",
    ttlSeconds: Math.max(30, intEnv("ACCESS_TOKEN_TTL_SECONDS", 3600)),
  };
}

export function getAgentConfig() {
  return {
    provider: process.env.MODEL_PROVIDER || "google",
    modelName: process.env.MODEL_NAME || "gemini-3.5-flash-lite",
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY || "",
    engine: (process.env.AGENT_ENGINE || "auto").toLowerCase(),
    maxSteps: Math.max(1, intEnv("AGENT_MAX_STEPS", 10)),
    maxToolCalls: Math.max(1, intEnv("AGENT_MAX_TOOL_CALLS", 18)),
    timeoutMs: Math.max(5000, intEnv("AGENT_TIMEOUT_MS", 45000)),
  };
}

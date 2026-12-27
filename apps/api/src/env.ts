import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { findRepoRoot } from "@twiggy/config";

// Load the repository root .env exactly once, before any module reads config.
let loaded = false;
if (!loaded) {
  const envPath = resolve(findRepoRoot(), ".env");
  loadDotenv({ path: envPath });
  loaded = true;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function bool(name: string, fallback: boolean): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  return ["true", "1", "yes", "on"].includes(raw.trim().toLowerCase());
}

export function getServerEnv() {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 16) {
    throw new Error("Invalid environment: JWT_SECRET must be set and at least 16 characters long.");
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("Invalid environment: DATABASE_URL is required.");
  }
  return {
    nodeEnv: process.env.NODE_ENV || "development",
    port: num("PORT", 4000),
    host: process.env.HOST || "127.0.0.1",
    webUrl: process.env.WEB_URL || "http://localhost:3000",
    apiUrl: process.env.API_URL || "http://localhost:4000",
    mcpPublicUrl: process.env.MCP_PUBLIC_URL || "http://localhost:4000/mcp",
    demoMode: bool("DEMO_MODE", true),
    evalTokenEnabled: bool("EVAL_TOKEN_ENABLED", true),
    logLevel: process.env.LOG_LEVEL || "info",
    logPretty: bool("LOG_PRETTY", false),
    accessTokenTtlSeconds: num("ACCESS_TOKEN_TTL_SECONDS", 3600),
    simulatorEnabled: bool("ORDER_SIMULATOR_ENABLED", true),
    deepgramApiKey: (process.env.DEEPGRAM_API_KEY || "").trim(),
    deepgramModel: process.env.DEEPGRAM_MODEL || "nova-3",
  };
}

export type ServerEnv = ReturnType<typeof getServerEnv>;

import { getServerEnv } from "./env";
import { buildApp } from "./app";
import { startOrderSimulator } from "@twiggy/commerce";

async function main() {
  const env = getServerEnv();
  const app = await buildApp({ logger: true });

  let stopSimulator: (() => void) | null = null;
  if (env.simulatorEnabled) {
    stopSimulator = startOrderSimulator(2000);
    app.log.info("Order simulator started (persisted next_transition_at polling).");
  }

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, "graceful shutdown");
    if (stopSimulator) stopSimulator();
    try {
      await app.close();
    } finally {
      process.exit(0);
    }
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.listen({ port: env.port, host: env.host });
  app.log.info(
    { port: env.port, host: env.host, mcp: env.mcpPublicUrl, web: env.webUrl },
    "Twiggy API + MCP server listening",
  );
}

main().catch((err) => {
  console.error("Fatal startup error:", err instanceof Error ? err.message : err);
  process.exit(1);
});

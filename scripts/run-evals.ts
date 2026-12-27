import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { findRepoRoot } from "@twiggy/config";
import { disconnectPrisma } from "@twiggy/database";
import { loadIntents, renderEvalMarkdown, runEvalSuite, type EvalEngine } from "@twiggy/evals";

const root = findRepoRoot();
loadDotenv({ path: resolve(root, ".env") });

function parseArgs(argv: string[]): { engine: EvalEngine; limit?: number } {
  let engine: EvalEngine = "deterministic";
  let limit: number | undefined;
  for (const arg of argv) {
    if (arg.startsWith("--engine=")) {
      const value = arg.slice("--engine=".length);
      if (value === "deterministic" || value === "llm" || value === "auto") engine = value;
    } else if (arg.startsWith("--limit=")) {
      limit = Number(arg.slice("--limit=".length));
    }
  }
  const envEngine = process.env.EVAL_ENGINE;
  if (!argv.some((a) => a.startsWith("--engine=")) && (envEngine === "deterministic" || envEngine === "llm" || envEngine === "auto")) {
    engine = envEngine;
  }
  return { engine, limit: Number.isFinite(limit) && limit! > 0 ? limit : undefined };
}

async function main() {
  const { engine, limit } = parseArgs(process.argv.slice(2));
  const intents = loadIntents().slice(0, limit);

  console.log(`Running ${intents.length} intent evaluations with engine "${engine}"…`);
  const run = await runEvalSuite({
    engine,
    intents,
    onCase: (result, index, total) => {
      const failed = result.checks.filter((c) => !c.passed).map((c) => c.name);
      console.log(
        `[${String(index).padStart(2, "0")}/${total}] intent ${String(result.id).padStart(2, "0")} ${result.passed ? "PASS" : "FAIL"}${failed.length ? ` (${failed.join(", ")})` : ""} — ${result.text.slice(0, 60)}`,
      );
    },
  });

  const outDir = resolve(root, "artifacts/evals");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, "latest.json"), `${JSON.stringify(run, null, 2)}\n`, "utf8");
  writeFileSync(resolve(outDir, "latest.md"), renderEvalMarkdown(run), "utf8");

  const { passed, total, failed, passRate } = run.summary;
  console.log("");
  console.log(`Result: ${passed}/${total} passed, ${failed} failed (${(passRate * 100).toFixed(1)}%)`);
  console.log(`Constraint violations: ${run.summary.constraintViolations}`);
  console.log(`Average tool calls per intent: ${run.summary.avgToolCalls}`);
  console.log(
    `Latency: avg ${run.summary.avgLatencyMs} ms, p95 ${run.summary.p95LatencyMs} ms · Tokens: ${run.summary.totalInputTokens} in / ${run.summary.totalOutputTokens} out`,
  );
  console.log(
    `Estimated model cost: $${run.summary.totalEstimatedCostUsd.toFixed(4)} total, $${run.summary.avgEstimatedCostUsd.toFixed(4)} per intent`,
  );
  console.log(`Artifacts: artifacts/evals/latest.json, artifacts/evals/latest.md`);
  if (failed > 0) {
    for (const c of run.cases.filter((r) => !r.passed)) {
      console.log(`  FAIL intent ${c.id}: ${c.checks.filter((k) => !k.passed).map((k) => `${k.name} (${k.detail})`).join("; ")}`);
    }
  }
  process.exitCode = failed > 0 ? 1 : 0;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

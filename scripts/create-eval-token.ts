import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { findRepoRoot } from "@twiggy/config";
import { evalTokenRequestSchema } from "@twiggy/contracts";
import { createEvalToken } from "@twiggy/commerce";
import { disconnectPrisma } from "@twiggy/database";

const root = findRepoRoot();
loadDotenv({ path: resolve(root, ".env") });

function usage() {
  console.log(`Usage: pnpm create:eval-token -- --diet veg --city Bengaluru [--allergens peanut,dairy] [--budget 500]

Creates a fresh EVAL user through the same service used by POST /api/eval/token
and prints ONLY { "token": "..." } to stdout.`);
}

function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--help" || arg === "-h") {
      usage();
      process.exit(0);
    }
    if (arg.startsWith("--")) {
      const [key, inline] = arg.slice(2).split("=");
      if (inline !== undefined) out[key!] = inline;
      else if (argv[i + 1] && !argv[i + 1]!.startsWith("--")) {
        out[key!] = argv[i + 1]!;
        i += 1;
      } else out[key!] = "true";
    }
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const raw = {
    diet: args.diet,
    city: args.city,
    allergens: args.allergens
      ? args.allergens.split(",").map((s) => s.trim()).filter(Boolean)
      : [],
    ...(args.budget !== undefined ? { budget: Number(args.budget) } : {}),
  };
  const parsed = evalTokenRequestSchema.safeParse(raw);
  if (!parsed.success) {
    console.error("Invalid arguments:");
    for (const issue of parsed.error.issues) {
      console.error(`  - ${issue.path.join(".") || "(root)"}: ${issue.message}`);
    }
    usage();
    process.exitCode = 2;
    return;
  }
  const { token } = await createEvalToken(parsed.data);
  // Exact same contract as POST /api/eval/token: only { token }.
  process.stdout.write(`${JSON.stringify({ token })}\n`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

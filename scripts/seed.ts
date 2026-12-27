import { resolve } from "node:path";
import { findRepoRoot, loadEnv } from "@twiggy/config";

async function main() {
  loadEnv();
  const { runSeed } = await import("@twiggy/seed");
  const { disconnectPrisma } = await import("@twiggy/database");
  const datasetDir = process.env.DATASET_DIR
    ? resolve(findRepoRoot(), process.env.DATASET_DIR)
    : resolve(findRepoRoot(), "dataset/twiggy_genie_v1");
  const report = await runSeed({ datasetDir });
  console.log(
    `Seed complete (${report.provider}): ${report.restaurants} restaurants, ${report.dishes} dishes.`,
  );
  await disconnectPrisma();
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});

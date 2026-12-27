import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { findRepoRoot } from "@twiggy/config";
import { signupSchema } from "@twiggy/contracts";
import { isAppError, signup } from "@twiggy/commerce";
import { disconnectPrisma } from "@twiggy/database";

const root = findRepoRoot();
loadDotenv({ path: resolve(root, ".env") });

/**
 * Creates public demo accounts for manual testing. Safe to run repeatedly:
 * existing accounts are left untouched. These credentials live in the repo on
 * purpose so reviewers can log in; never reuse this password for real users.
 */
const demoUsers = [
  {
    name: "Demo Veg",
    email: "demo@twiggy.test",
    password: "TwiggyDemo123!",
    city: "Bengaluru",
    diet: "veg" as const,
    allergens: ["peanut"],
    budget: 500,
    preferredSpiceLevel: 2,
  },
  {
    name: "Demo Non-Veg",
    email: "nonveg@twiggy.test",
    password: "TwiggyDemo123!",
    city: "Mumbai",
    diet: "nonveg" as const,
    allergens: [],
    budget: 800,
    preferredSpiceLevel: 3,
  },
];

async function main() {
  for (const demo of demoUsers) {
    const input = signupSchema.parse(demo);
    try {
      await signup(input);
      console.log(`Created ${input.email} / ${input.password}`);
    } catch (err) {
      if (isAppError(err) && err.code === "EMAIL_TAKEN") {
        console.log(`Exists  ${input.email} / ${input.password}`);
        continue;
      }
      throw err;
    }
  }
  await disconnectPrisma();
}

main().catch((err) => {
  console.error("Demo user setup failed:", err);
  process.exit(1);
});

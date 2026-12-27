import { resolve } from "node:path";
import { config as loadDotenv } from "dotenv";
import { findRepoRoot } from "@twiggy/config";
import { prisma, disconnectPrisma } from "@twiggy/database";

const root = findRepoRoot();
loadDotenv({ path: resolve(root, ".env") });

/**
 * Clears transactional demo data (users, carts, confirmations, orders, agent
 * sessions) while keeping the restaurant/dish catalog intact. Run `pnpm seed`
 * to restore anything else. Intended for resetting a local demo database.
 */
async function main() {
  const before = await Promise.all([
    prisma.restaurant.count(),
    prisma.dish.count(),
    prisma.user.count(),
    prisma.order.count(),
  ]);

  const counts = await prisma.$transaction(async (tx) => {
    const orderEvents = await tx.orderEvent.deleteMany();
    const orderItems = await tx.orderItem.deleteMany();
    const confirmations = await tx.orderConfirmation.deleteMany();
    const orders = await tx.order.deleteMany();
    const cartItems = await tx.cartItem.deleteMany();
    const carts = await tx.cart.deleteMany();
    const agentMessages = await tx.agentMessage.deleteMany();
    const agentSessions = await tx.agentSession.deleteMany();
    const profiles = await tx.userProfile.deleteMany();
    const users = await tx.user.deleteMany();
    return {
      orderEvents: orderEvents.count,
      orderItems: orderItems.count,
      confirmations: confirmations.count,
      orders: orders.count,
      cartItems: cartItems.count,
      carts: carts.count,
      agentMessages: agentMessages.count,
      agentSessions: agentSessions.count,
      profiles: profiles.count,
      users: users.count,
    };
  });

  console.log("Demo data reset complete.");
  console.log(`Kept catalog: ${before[0]} restaurants, ${before[1]} dishes.`);
  console.log(`Removed: ${counts.users} users, ${counts.profiles} profiles, ${counts.carts} carts, ${counts.orders} orders, ${counts.confirmations} confirmations, ${counts.agentSessions} agent sessions.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });

import { nextOrderStatus, type OrderStatus } from "@twiggy/domain";
import { prisma } from "@twiggy/database";
import { getCommerceConfig } from "../config";
import { publishOrderEvent } from "../events";

const TRANSITION_MESSAGES: Partial<Record<OrderStatus, string>> = {
  ACCEPTED: "Restaurant accepted your order (simulated demo order).",
  PREPARING: "Your food is being prepared (simulated demo order).",
  OUT_FOR_DELIVERY: "Your order is out for delivery (simulated demo order).",
  DELIVERED: "Order delivered (simulated demo order).",
};

const ACTIVE_STATUSES: OrderStatus[] = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"];

/**
 * Advance every due order by exactly one persisted state transition.
 * Safe to call repeatedly and from multiple workers: each transition locks the
 * row, rechecks the current status, and updates with a compare-and-swap.
 */
export async function runSimulatorTick(now: Date = new Date()): Promise<number> {
  const cfg = getCommerceConfig();
  const due = await prisma.order.findMany({
    where: {
      status: { in: ACTIVE_STATUSES },
      nextTransitionAt: { lte: now },
    },
    orderBy: { nextTransitionAt: "asc" },
    take: 50,
    select: { id: true, status: true },
  });

  let advanced = 0;
  for (const candidate of due) {
    const didAdvance = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM orders WHERE id = ${candidate.id}::uuid FOR UPDATE
      `;
      if (locked.length === 0) return false;
      const current = await tx.order.findUnique({ where: { id: candidate.id } });
      if (!current || current.status !== candidate.status) return false;
      if (!current.nextTransitionAt || current.nextTransitionAt.getTime() > now.getTime()) return false;

      const to = nextOrderStatus(current.status);
      if (!to) return false;

      const nextTransitionAt =
        to === "DELIVERED" ? null : new Date(now.getTime() + cfg.simulatorStepSeconds * 1000);

      const updated = await tx.order.updateMany({
        where: { id: current.id, status: current.status },
        data: {
          status: to,
          nextTransitionAt,
          ...(to === "ACCEPTED" ? { acceptedAt: now } : {}),
          ...(to === "DELIVERED" ? { deliveredAt: now } : {}),
        },
      });
      if (updated.count !== 1) return false;

      await tx.orderStatusEvent.create({
        data: {
          orderId: current.id,
          fromStatus: current.status,
          toStatus: to,
          message: TRANSITION_MESSAGES[to] ?? `Order status changed to ${to} (simulated demo order).`,
        },
      });
      return true;
    });

    if (didAdvance) {
      advanced += 1;
      publishOrderEvent({ orderId: candidate.id, type: "status" });
    }
  }
  return advanced;
}

export function startOrderSimulator(intervalMs = 2000): () => void {
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    runSimulatorTick()
      .catch((err) => {
        console.error("Order simulator tick failed:", err instanceof Error ? err.message : err);
      })
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  if (typeof timer.unref === "function") timer.unref();
  return () => clearInterval(timer);
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { OrderOutput } from "@twiggy/contracts";
import { requireProfile, serverApiGet } from "@/lib/server";
import { OrderTracker } from "@/components/orders/OrderTracker";

export const metadata: Metadata = { title: "Order details" };
export const dynamic = "force-dynamic";

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [{ id }] = await Promise.all([params, requireProfile()]);
  const res = await serverApiGet<OrderOutput>(`/orders/${encodeURIComponent(id)}`);
  if (!res.ok) {
    if (res.status === 404) notFound();
    throw new Error(res.message ?? "Could not load this order.");
  }
  return <OrderTracker initialOrder={res.data} />;
}

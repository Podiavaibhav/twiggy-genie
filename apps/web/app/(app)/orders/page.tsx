import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Receipt } from "lucide-react";
import type { OrderOutput } from "@twiggy/contracts";
import { requireProfile, serverApiGet } from "@/lib/server";
import { formatDateTime, inr } from "@/lib/utils";
import { Badge, EmptyState, InlineNote, StatusPill } from "@/components/ui";

export const metadata: Metadata = { title: "Orders" };
export const dynamic = "force-dynamic";

export default async function OrdersPage() {
  await requireProfile();
  const res = await serverApiGet<{ orders: OrderOutput[]; count: number }>("/orders?limit=50");

  return (
    <div className="mx-auto w-full max-w-content px-5 py-10 md:px-8 md:py-14 lg:px-12">
      <div className="max-w-2xl">
        <p className="tg-eyebrow">Order history</p>
        <h1 className="mt-3 font-editorial text-4xl leading-[1.05] text-cream sm:text-5xl">
          Your orders
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-muted-strong">
          Every order here is a simulated demo order. Track it live, or cancel while it is still placed or accepted.
        </p>
      </div>

      <div className="mt-9">
        {!res.ok ? (
          <InlineNote tone="danger" className="!p-4">
            <span>{res.message ?? "Could not load your orders. Please try again."}</span>
          </InlineNote>
        ) : res.data.orders.length === 0 ? (
          <EmptyState
            icon={<Receipt className="h-7 w-7" aria-hidden />}
            title="No orders yet"
            description="Ask Genie for something you're craving. Your first simulated order will appear here with live tracking."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link href="/genie" className="tg-btn tg-btn-primary">
                  Ask Genie
                </Link>
                <Link href="/order" className="tg-btn tg-btn-secondary">
                  Browse kitchens
                </Link>
              </div>
            }
          />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {res.data.orders.map((order) => (
              <li key={order.orderId}>
                <Link
                  href={`/orders/${order.orderId}`}
                  className="tg-card group block p-5 transition-colors hover:border-border-strong"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="tg-eyebrow">Order {order.publicOrderNumber}</p>
                      <h2 className="mt-1.5 font-editorial text-2xl leading-tight text-cream transition-colors group-hover:text-accent">
                        {order.restaurant.name}
                      </h2>
                      <p className="mt-1 text-xs text-muted">
                        {formatDateTime(order.placedAt)} · {order.restaurant.city}
                      </p>
                    </div>
                    <StatusPill status={order.status} />
                  </div>

                  <p className="mt-3.5 line-clamp-1 text-xs text-muted-strong">
                    {order.items.map((i) => `${i.quantity} × ${i.dishName}`).join(" · ")}
                  </p>

                  <div className="mt-4 flex items-center justify-between border-t border-border pt-3.5">
                    <div className="flex items-center gap-2">
                      <span className="font-editorial text-lg text-cream">{inr(order.total)}</span>
                      {order.isSimulated ? <Badge tone="neutral">Simulated</Badge> : null}
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cream group-hover:text-accent">
                      View <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

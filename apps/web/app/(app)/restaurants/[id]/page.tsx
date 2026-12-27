import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clock, MapPin, Star } from "lucide-react";
import type { GetMenuOutput } from "@twiggy/contracts";
import { requireProfile, serverApiGet } from "@/lib/server";
import { inr, priceTier } from "@/lib/utils";
import { Badge, FoodImage } from "@/components/ui";
import { RestaurantMenu } from "@/components/restaurant/RestaurantMenu";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const res = await serverApiGet<GetMenuOutput>(`/restaurants/${id}/menu`);
  if (!res.ok) return { title: "Restaurant" };
  return { title: res.data.restaurant.name };
}

export default async function RestaurantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireProfile();
  const res = await serverApiGet<GetMenuOutput>(
    `/restaurants/${encodeURIComponent(id)}/menu?includeUnavailable=true`,
  );
  if (!res.ok) {
    if (res.status === 404) notFound();
    throw new Error(res.message ?? "Could not load this restaurant.");
  }
  const menu = res.data;
  const r = menu.restaurant;
  const orderable = r.isOpen && r.status === "OPEN";

  return (
    <div>
      {/* Hero */}
      <section className="relative h-[300px] overflow-hidden border-b border-border sm:h-[380px]">
        <FoodImage src={r.imageUrl} alt="" className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/55 to-bg/20" aria-hidden />
        <div className="relative mx-auto flex h-full w-full max-w-content flex-col justify-end px-5 pb-7 md:px-8 lg:px-12">
          <Link href="/order" className="mb-auto mt-6 inline-flex w-fit items-center gap-2 text-xs text-cream/75 transition-colors hover:text-cream">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
            Discover
          </Link>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={orderable ? "success" : "danger"}>
                  {orderable ? "Open now" : "Closed"}
                </Badge>
                {r.cuisines.map((c) => (
                  <Badge key={c} tone="neutral">
                    {c}
                  </Badge>
                ))}
              </div>
              <h1 className="mt-3 font-editorial text-4xl leading-[1.02] text-cream sm:text-5xl md:text-6xl">{r.name}</h1>
              <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-cream/75">
                <span className="inline-flex items-center gap-1.5">
                  <Star className="h-3.5 w-3.5 fill-accent text-accent" aria-hidden />
                  {r.rating.toFixed(1)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-muted" aria-hidden />
                  {r.etaMinutes} min
                </span>
                <span>{r.deliveryFee === 0 ? "Free delivery" : `${inr(r.deliveryFee)} delivery`}</span>
                <span>{priceTier(r.priceTier)}</span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-muted" aria-hidden />
                  {r.address ? `${r.address}, ` : ""}
                  {r.city}
                </span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {r.description ? (
        <div className="mx-auto w-full max-w-content px-5 pt-7 md:px-8 lg:px-12">
          <p className="max-w-3xl text-[15px] leading-relaxed text-muted-strong sm:text-base">
            {r.description}
          </p>
        </div>
      ) : null}

      <RestaurantMenu menu={menu} orderable={orderable} />
    </div>
  );
}

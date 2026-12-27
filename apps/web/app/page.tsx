import { serverApiGet } from "@/lib/server";
import type { FeaturedRestaurant } from "@/lib/types";
import { Landing } from "@/components/landing/Landing";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const res = await serverApiGet<{ restaurants: FeaturedRestaurant[]; count: number }>("/featured");
  const featured = res.ok ? res.data.restaurants : [];
  return <Landing featured={featured} />;
}

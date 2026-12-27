import type { Metadata } from "next";
import { requireProfile } from "@/lib/server";
import { DiscoveryView } from "@/components/discovery/DiscoveryView";

export const metadata: Metadata = { title: "Discover" };
export const dynamic = "force-dynamic";

export default async function OrderPage({
  searchParams,
}: {
  searchParams: Promise<{ cuisine?: string }>;
}) {
  const [profile, sp] = await Promise.all([requireProfile(), searchParams]);
  return <DiscoveryView profile={profile} initialCuisine={sp.cuisine ?? ""} />;
}

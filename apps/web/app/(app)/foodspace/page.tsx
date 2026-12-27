import type { Metadata } from "next";
import { requireProfile } from "@/lib/server";
import { FoodspaceView } from "@/components/foodspace/FoodspaceView";

export const metadata: Metadata = { title: "My Foodspace" };
export const dynamic = "force-dynamic";

export default async function FoodspacePage() {
  const profile = await requireProfile();
  return <FoodspaceView profile={profile} />;
}

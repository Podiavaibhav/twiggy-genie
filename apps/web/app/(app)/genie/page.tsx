import type { Metadata } from "next";
import { requireProfile } from "@/lib/server";
import { GenieWorkspace } from "@/components/genie/GenieWorkspace";

export const metadata: Metadata = { title: "Genie" };
export const dynamic = "force-dynamic";

export default async function GeniePage() {
  const profile = await requireProfile();
  return (
    <div className="flex-1 bg-[radial-gradient(ellipse_at_top,rgba(185,128,58,0.07),transparent_55%)]">
      <GenieWorkspace profile={profile} />
    </div>
  );
}

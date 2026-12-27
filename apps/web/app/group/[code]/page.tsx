import type { Metadata } from "next";
import { GroupOrderClient } from "@/components/group/GroupOrderClient";

export const metadata: Metadata = {
  title: "Group order · Twiggy Genie",
  description: "Add your dishes to a shared Twiggy group order.",
};

export default async function GroupOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <GroupOrderClient code={decodeURIComponent(code).toUpperCase()} />;
}

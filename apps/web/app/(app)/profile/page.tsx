import type { Metadata } from "next";
import { requireProfile } from "@/lib/server";
import { ProfileForm } from "@/components/profile/ProfileForm";

export const metadata: Metadata = { title: "Profile" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const profile = await requireProfile();
  return <ProfileForm initialProfile={profile} />;
}

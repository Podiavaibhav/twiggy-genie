import { paiseToRupees, resolveCityCenter, rupeesToPaise, type DietType } from "@twiggy/domain";
import type { Prisma } from "@twiggy/database";
import { prisma, type DbClient } from "@twiggy/database";
import type { ProfileOutput, ProfileUpdateInput, UserOutput } from "@twiggy/contracts";
import { AppError } from "../errors";
import type { ProfileLike } from "../types";

export interface ProfileRecord extends ProfileLike {
  profileId: string;
  name: string;
  phone: string | null;
}

type UserWithProfile = Prisma.UserGetPayload<{ include: { profile: true } }>;

export function serializeUser(user: {
  id: string;
  email: string | null;
  name: string;
  phone: string | null;
  authType: string;
  createdAt: Date;
}): UserOutput {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    authType: user.authType === "EVAL" ? "EVAL" : "PASSWORD",
    createdAt: user.createdAt.toISOString(),
  };
}

export function serializeProfile(
  user: Pick<UserWithProfile, "id" | "name" | "phone">,
  profile: NonNullable<UserWithProfile["profile"]>,
): ProfileOutput {
  return {
    id: profile.id,
    userId: profile.userId,
    name: user.name,
    phone: user.phone,
    city: profile.city,
    address: profile.addressLine,
    landmark: profile.landmark,
    postalCode: profile.postalCode,
    latitude: profile.latitude,
    longitude: profile.longitude,
    diet: profile.diet as DietType,
    allergens: profile.allergens,
    budget: paiseToRupees(profile.defaultBudgetPaise),
    preferredSpiceLevel: profile.preferredSpiceLevel,
  };
}

export async function getProfileRecord(userId: string, client: DbClient = prisma): Promise<ProfileRecord> {
  const user = await client.user.findUnique({ where: { id: userId }, include: { profile: true } });
  if (!user) throw new AppError("NOT_FOUND", "User not found.");
  const p = user.profile;
  if (!p) throw new AppError("NOT_FOUND", "Profile not found.");
  return {
    userId: user.id,
    profileId: p.id,
    name: user.name,
    phone: user.phone,
    city: p.city,
    addressLine: p.addressLine,
    landmark: p.landmark,
    postalCode: p.postalCode,
    latitude: p.latitude,
    longitude: p.longitude,
    diet: p.diet as DietType,
    allergens: p.allergens,
    defaultBudgetPaise: p.defaultBudgetPaise,
    preferredSpiceLevel: p.preferredSpiceLevel,
  };
}

export async function getMyProfile(userId: string): Promise<ProfileOutput> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
  if (!user || !user.profile) throw new AppError("NOT_FOUND", "Profile not found.");
  return serializeProfile(user, user.profile);
}

export async function updateProfile(userId: string, input: ProfileUpdateInput): Promise<ProfileOutput> {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, include: { profile: true } });
    if (!user) throw new AppError("NOT_FOUND", "User not found.");
    const profile = user.profile;
    if (!profile) throw new AppError("NOT_FOUND", "Profile not found.");

    if (input.name !== undefined || input.phone !== undefined) {
      await tx.user.update({
        where: { id: userId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.phone !== undefined ? { phone: input.phone } : {}),
        },
      });
    }

    const nextCity = input.city ?? profile.city;
    const cityChanged = nextCity.trim().toLowerCase() !== profile.city.trim().toLowerCase();
    const center = resolveCityCenter(nextCity);
    let latitude = input.latitude !== undefined ? input.latitude : profile.latitude;
    let longitude = input.longitude !== undefined ? input.longitude : profile.longitude;
    if (cityChanged && input.latitude === undefined && input.longitude === undefined && center) {
      latitude = center.latitude;
      longitude = center.longitude;
    }

    const updated = await tx.userProfile.update({
      where: { id: profile.id },
      data: {
        ...(input.city !== undefined ? { city: nextCity } : {}),
        ...(input.address !== undefined ? { addressLine: input.address } : {}),
        ...(input.landmark !== undefined ? { landmark: input.landmark } : {}),
        ...(input.postalCode !== undefined ? { postalCode: input.postalCode } : {}),
        latitude,
        longitude,
        ...(input.diet !== undefined ? { diet: input.diet } : {}),
        ...(input.allergens !== undefined
          ? { allergens: input.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean) }
          : {}),
        ...(input.budget !== undefined ? { defaultBudgetPaise: rupeesToPaise(input.budget) } : {}),
        ...(input.preferredSpiceLevel !== undefined
          ? { preferredSpiceLevel: input.preferredSpiceLevel }
          : {}),
      },
    });

    // Any profile change invalidates pending previews for this user.
    await tx.orderConfirmation.updateMany({
      where: { userId, status: "PENDING" },
      data: { status: "INVALIDATED" },
    });

    const updatedUser = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    return serializeProfile(updatedUser, updated);
  });
}

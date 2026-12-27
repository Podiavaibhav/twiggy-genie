import {
  computeEta,
  DEFAULT_FALLBACK_DISTANCE_KM,
  haversineKm,
  isWithinOpenHours,
  resolveCityCenter,
  type Coordinates,
  type EtaBreakdown,
} from "@twiggy/domain";
import { getCommerceConfig } from "../config";
import type { ProfileLike, RestaurantLike } from "../types";

export function isRestaurantOpenNow(restaurant: Pick<RestaurantLike, "status" | "openHours">, now = new Date()): boolean {
  if (restaurant.status !== "OPEN") return false;
  const cfg = getCommerceConfig();
  if (!cfg.enforceOpenHours) return true;
  return isWithinOpenHours(restaurant.openHours, now, "Asia/Kolkata");
}

export function userCoordinates(profile: Pick<ProfileLike, "latitude" | "longitude" | "city">): {
  coords: Coordinates | null;
  isEstimate: boolean;
} {
  if (
    profile.latitude !== null &&
    profile.longitude !== null &&
    Number.isFinite(profile.latitude) &&
    Number.isFinite(profile.longitude)
  ) {
    return { coords: { latitude: profile.latitude, longitude: profile.longitude }, isEstimate: false };
  }
  const center = resolveCityCenter(profile.city);
  if (center) {
    return { coords: { latitude: center.latitude, longitude: center.longitude }, isEstimate: true };
  }
  return { coords: null, isEstimate: true };
}

export function distanceToRestaurantKm(
  restaurant: Pick<RestaurantLike, "latitude" | "longitude">,
  profile: Pick<ProfileLike, "latitude" | "longitude" | "city">,
): number {
  const { coords } = userCoordinates(profile);
  if (!coords) return DEFAULT_FALLBACK_DISTANCE_KM;
  return haversineKm(
    { latitude: restaurant.latitude, longitude: restaurant.longitude },
    coords,
  );
}

export function isWithinDeliveryRadius(
  restaurant: Pick<RestaurantLike, "latitude" | "longitude" | "deliveryRadiusKm">,
  profile: Pick<ProfileLike, "latitude" | "longitude" | "city">,
): boolean {
  return distanceToRestaurantKm(restaurant, profile) <= restaurant.deliveryRadiusKm;
}

export function computeDishEta(
  restaurant: Pick<RestaurantLike, "latitude" | "longitude">,
  prepMinutes: number,
  profile: Pick<ProfileLike, "latitude" | "longitude" | "city">,
): EtaBreakdown {
  const cfg = getCommerceConfig();
  const { coords, isEstimate } = userCoordinates(profile);
  const result = computeEta({
    prepMinutes,
    from: { latitude: restaurant.latitude, longitude: restaurant.longitude },
    to: coords,
    travelSpeedKmh: cfg.travelSpeedKmh,
  });
  return { ...result, isEstimate: result.isEstimate || isEstimate };
}

export interface RestaurantOrderability {
  orderable: boolean;
  isOpen: boolean;
  reasons: string[];
  distanceKm: number;
}

export function checkRestaurantOrderable(
  restaurant: RestaurantLike,
  profile: ProfileLike,
  now = new Date(),
): RestaurantOrderability {
  const reasons: string[] = [];
  const isOpen = isRestaurantOpenNow(restaurant, now);
  if (!isOpen) reasons.push("RESTAURANT_CLOSED");
  const distanceKm = distanceToRestaurantKm(restaurant, profile);
  if (distanceKm > restaurant.deliveryRadiusKm) reasons.push("OUT_OF_DELIVERY_RANGE");
  return { orderable: reasons.length === 0, isOpen, reasons, distanceKm };
}

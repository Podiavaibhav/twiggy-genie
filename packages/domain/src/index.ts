export const DIETS = ["veg", "nonveg", "jain", "eggetarian"] as const;
export type DietType = (typeof DIETS)[number];

export const DISH_DIET_TYPES = ["veg", "egg", "nonveg"] as const;
export type DishDietType = (typeof DISH_DIET_TYPES)[number];

export type SpiceLevel = 0 | 1 | 2 | 3 | 4 | 5;

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const CONFIRMATION_STATUSES = ["PENDING", "CONSUMED", "EXPIRED", "INVALIDATED"] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

export const RESTAURANT_STATUSES = ["OPEN", "CLOSED", "PAUSED"] as const;
export type RestaurantStatus = (typeof RESTAURANT_STATUSES)[number];

export const CART_STATUSES = ["ACTIVE", "CHECKED_OUT", "ABANDONED"] as const;
export type CartStatus = (typeof CART_STATUSES)[number];

export type AuthType = "PASSWORD" | "EVAL";

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "INVALID_INPUT",
  "NOT_FOUND",
  "RESTAURANT_CLOSED",
  "OUT_OF_DELIVERY_RANGE",
  "DISH_UNAVAILABLE",
  "DIET_CONSTRAINT_VIOLATION",
  "ALLERGEN_CONSTRAINT_VIOLATION",
  "BUDGET_EXCEEDED",
  "CART_RESTAURANT_MISMATCH",
  "CART_EMPTY",
  "CONFIRMATION_REQUIRED",
  "CONFIRMATION_INVALID",
  "CONFIRMATION_EXPIRED",
  "CONFIRMATION_ALREADY_USED",
  "CART_CHANGED",
  "PROFILE_CHANGED",
  "ORDER_NOT_CANCELLABLE",
  "HIGH_VALUE_ACK_REQUIRED",
  "INVALID_CREDENTIALS",
  "EMAIL_TAKEN",
  "RATE_LIMITED",
  "FORBIDDEN",
  "INTERNAL_ERROR",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  UNAUTHENTICATED: 401,
  INVALID_INPUT: 400,
  NOT_FOUND: 404,
  RESTAURANT_CLOSED: 409,
  OUT_OF_DELIVERY_RANGE: 409,
  DISH_UNAVAILABLE: 409,
  DIET_CONSTRAINT_VIOLATION: 422,
  ALLERGEN_CONSTRAINT_VIOLATION: 422,
  BUDGET_EXCEEDED: 422,
  CART_RESTAURANT_MISMATCH: 409,
  CART_EMPTY: 400,
  CONFIRMATION_REQUIRED: 400,
  CONFIRMATION_INVALID: 400,
  CONFIRMATION_EXPIRED: 410,
  CONFIRMATION_ALREADY_USED: 409,
  CART_CHANGED: 409,
  PROFILE_CHANGED: 409,
  ORDER_NOT_CANCELLABLE: 409,
  HIGH_VALUE_ACK_REQUIRED: 409,
  INVALID_CREDENTIALS: 401,
  EMAIL_TAKEN: 409,
  RATE_LIMITED: 429,
  FORBIDDEN: 403,
  INTERNAL_ERROR: 500,
};

// ---------------------------------------------------------------------------
// Money (all internal amounts are integer paise; API/tool boundary is rupees)
// ---------------------------------------------------------------------------

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) throw new Error("Invalid rupee amount");
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatInr(paise: number): string {
  const rupees = paiseToRupees(paise);
  return `₹${Number.isInteger(rupees) ? rupees.toLocaleString("en-IN") : rupees.toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// Cities & deterministic delivery ETA
// ---------------------------------------------------------------------------

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface CityInfo extends Coordinates {
  name: string;
  timezone: string;
}

export const CITY_CENTERS: Record<string, CityInfo> = {
  bengaluru: { name: "Bengaluru", latitude: 12.9716, longitude: 77.5946, timezone: "Asia/Kolkata" },
  mumbai: { name: "Mumbai", latitude: 19.076, longitude: 72.8777, timezone: "Asia/Kolkata" },
  delhi: { name: "Delhi", latitude: 28.6139, longitude: 77.209, timezone: "Asia/Kolkata" },
  hyderabad: { name: "Hyderabad", latitude: 17.385, longitude: 78.4867, timezone: "Asia/Kolkata" },
  chennai: { name: "Chennai", latitude: 13.0827, longitude: 80.2707, timezone: "Asia/Kolkata" },
  pune: { name: "Pune", latitude: 18.5204, longitude: 73.8567, timezone: "Asia/Kolkata" },
};

export const DEMO_CITIES = Object.values(CITY_CENTERS).map((c) => c.name);

export function resolveCityCenter(city: string): CityInfo | null {
  return CITY_CENTERS[city.trim().toLowerCase()] ?? null;
}

export function canonicalCityName(city: string): string {
  const known = resolveCityCenter(city);
  return known ? known.name : city.trim();
}

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const TRAVEL_SPEED_KMH = 20;
export const DEFAULT_FALLBACK_DISTANCE_KM = 3;
export const DEFAULT_DISPATCH_BUFFER_MINUTES = 0;

export interface EtaBreakdown {
  prepMinutes: number;
  distanceKm: number;
  travelMinutes: number;
  dispatchBufferMinutes: number;
  etaMinutes: number;
  isEstimate: boolean;
}

export function computeEta(input: {
  prepMinutes: number;
  from: Coordinates | null;
  to: Coordinates | null;
  travelSpeedKmh?: number;
  dispatchBufferMinutes?: number;
}): EtaBreakdown {
  const speed = input.travelSpeedKmh ?? TRAVEL_SPEED_KMH;
  const buffer = input.dispatchBufferMinutes ?? DEFAULT_DISPATCH_BUFFER_MINUTES;
  let distanceKm: number;
  let isEstimate = false;
  if (input.from && input.to) {
    distanceKm = haversineKm(input.from, input.to);
  } else {
    distanceKm = DEFAULT_FALLBACK_DISTANCE_KM;
    isEstimate = true;
  }
  const travelMinutes = Math.ceil((distanceKm / speed) * 60);
  const etaMinutes = input.prepMinutes + travelMinutes + buffer;
  return {
    prepMinutes: input.prepMinutes,
    distanceKm: Math.round(distanceKm * 100) / 100,
    travelMinutes,
    dispatchBufferMinutes: buffer,
    etaMinutes,
    isEstimate,
  };
}

// ---------------------------------------------------------------------------
// Order lifecycle
// ---------------------------------------------------------------------------

export const ORDER_STATUS_SEQUENCE: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Preparing your food",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export function nextOrderStatus(status: OrderStatus): OrderStatus | null {
  const idx = ORDER_STATUS_SEQUENCE.indexOf(status);
  if (idx === -1 || idx === ORDER_STATUS_SEQUENCE.length - 1) return null;
  return ORDER_STATUS_SEQUENCE[idx + 1] ?? null;
}

export const CANCELLABLE_STATUSES: OrderStatus[] = ["PLACED", "ACCEPTED"];

export function isCancellable(status: OrderStatus): boolean {
  return CANCELLABLE_STATUSES.includes(status);
}

// ---------------------------------------------------------------------------
// Open hours (wall-clock enforcement is optional; dataset is_open is authoritative)
// ---------------------------------------------------------------------------

export function parseOpenHours(openHours: string | null | undefined): { opensAt: string; closesAt: string } | null {
  if (!openHours) return null;
  const m = /^(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/.exec(openHours.trim());
  if (!m) return null;
  return { opensAt: m[1]!, closesAt: m[2]! };
}

/** Minutes since midnight in the given timezone (default Asia/Kolkata). */
export function minutesInTimezone(date: Date, timezone = "Asia/Kolkata"): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return hour * 60 + minute;
}

export function isWithinOpenHours(openHours: string | null | undefined, now: Date, timezone = "Asia/Kolkata"): boolean {
  const parsed = parseOpenHours(openHours);
  if (!parsed) return true;
  const toMin = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  };
  const opens = toMin(parsed.opensAt);
  const closes = toMin(parsed.closesAt);
  const current = minutesInTimezone(now, timezone);
  if (opens === closes) return true;
  if (opens < closes) return current >= opens && current < closes;
  // Crosses midnight (e.g. 18:00-02:00)
  return current >= opens || current < closes;
}

// ---------------------------------------------------------------------------
// Diet helpers (pure)
// ---------------------------------------------------------------------------

export const DIET_STRICTNESS: Record<DietType, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

/** Combine profile diet and current explicit diet: the stricter one always wins. */
export function mergeDiets(profileDiet: DietType, requestDiet?: DietType | null): DietType {
  if (!requestDiet) return profileDiet;
  return DIET_STRICTNESS[requestDiet] > DIET_STRICTNESS[profileDiet] ? requestDiet : profileDiet;
}

export function dietFromVegType(vegType: string): DishDietType | null {
  const v = vegType.trim().toLowerCase();
  if (v === "veg" || v === "vegetarian") return "veg";
  if (v === "egg" || v === "eggetarian") return "egg";
  if (v === "nonveg" || v === "non-veg" || v === "non_veg") return "nonveg";
  return null;
}

/** Public diet label for a dish stored with veg_type. */
export function publicDishDiet(dishDiet: DishDietType): DietType {
  if (dishDiet === "veg") return "veg";
  if (dishDiet === "egg") return "eggetarian";
  return "nonveg";
}

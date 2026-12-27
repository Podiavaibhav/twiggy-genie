import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function inr(value: number): string {
  return `₹${value.toLocaleString("en-IN")}`;
}

export const CITY_LIST = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;

export const CUISINE_LIST = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Seafood",
  "Desserts",
  "Healthy",
] as const;

export const ALLERGEN_OPTIONS = [
  { value: "peanut", label: "Peanuts" },
  { value: "tree_nut", label: "Tree nuts" },
  { value: "dairy", label: "Dairy" },
  { value: "gluten", label: "Gluten" },
  { value: "soy", label: "Soy" },
  { value: "egg", label: "Egg" },
  { value: "shellfish", label: "Shellfish" },
] as const;

export function allergenLabel(value: string): string {
  const found = ALLERGEN_OPTIONS.find((a) => a.value === value.toLowerCase());
  if (found) return found.label;
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export const DIET_LABELS: Record<string, string> = {
  veg: "Vegetarian",
  nonveg: "Non-vegetarian",
  jain: "Jain",
  eggetarian: "Eggetarian",
};

export const DISH_DIET_LABELS: Record<string, string> = {
  veg: "Veg",
  nonveg: "Non-veg",
  eggetarian: "Egg",
};

export const DIET_DESCRIPTIONS: Record<string, string> = {
  veg: "Vegetarian dishes only.",
  nonveg: "No diet restriction.",
  jain: "Jain-friendly vegetarian dishes only (no onion, garlic or root vegetables).",
  eggetarian: "Vegetarian and egg dishes only.",
};

export function spiceLabel(level: number): string {
  if (level <= 0) return "Not spicy";
  if (level === 1) return "Mild";
  if (level === 2) return "Medium";
  if (level === 3) return "Spicy";
  if (level === 4) return "Very spicy";
  return "Fiery";
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PLACED: "Order placed",
  ACCEPTED: "Restaurant accepted",
  PREPARING: "Preparing your food",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export const ORDER_FLOW = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;

export function priceTier(tier: number): string {
  return "₹".repeat(Math.max(1, Math.min(4, tier)));
}

export function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "Asia/Kolkata",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

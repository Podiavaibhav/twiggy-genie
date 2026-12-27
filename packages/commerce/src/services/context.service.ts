import { resolveCityCenter } from "@twiggy/domain";
import type { MomentOutput } from "@twiggy/contracts";
import { getProfileRecord } from "./profile.service";

type Weather = NonNullable<MomentOutput["weather"]>;

const WEATHER_TTL_MS = 30 * 60 * 1000;
const weatherCache = new Map<string, { at: number; weather: Weather | null }>();

const WMO_CONDITIONS: Array<{ codes: number[]; condition: string }> = [
  { codes: [0], condition: "Clear sky" },
  { codes: [1], condition: "Mainly clear" },
  { codes: [2], condition: "Partly cloudy" },
  { codes: [3], condition: "Overcast" },
  { codes: [45, 48], condition: "Fog" },
  { codes: [51, 53, 55, 56, 57], condition: "Drizzle" },
  { codes: [61, 63, 65, 66, 67], condition: "Rain" },
  { codes: [71, 73, 75, 77, 85, 86], condition: "Snow" },
  { codes: [80, 81, 82], condition: "Rain showers" },
  { codes: [95, 96, 99], condition: "Thunderstorm" },
];

export function weatherConditionFor(code: number): string {
  return WMO_CONDITIONS.find((entry) => entry.codes.includes(code))?.condition ?? "Cloudy";
}

export function partOfDayFor(hour: number): string {
  if (hour >= 5 && hour < 11) return "breakfast";
  if (hour >= 11 && hour < 15) return "lunch";
  if (hour >= 15 && hour < 18) return "afternoon-snack";
  if (hour >= 18 && hour < 23) return "dinner";
  return "late-night";
}

async function fetchWeather(latitude: number, longitude: number): Promise<Weather | null> {
  const key = `${latitude.toFixed(2)},${longitude.toFixed(2)}`;
  const cached = weatherCache.get(key);
  if (cached && Date.now() - cached.at < WEATHER_TTL_MS) return cached.weather;

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      "&current=temperature_2m,apparent_temperature,precipitation,weather_code,is_day&timezone=Asia%2FKolkata";
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    if (!res.ok) throw new Error(`weather HTTP ${res.status}`);
    const json = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        precipitation?: number;
        weather_code?: number;
        is_day?: number;
      };
    };
    const cur = json.current;
    if (!cur || typeof cur.temperature_2m !== "number") throw new Error("weather payload missing");
    const weather: Weather = {
      temperatureC: cur.temperature_2m,
      feelsLikeC: typeof cur.apparent_temperature === "number" ? cur.apparent_temperature : cur.temperature_2m,
      condition: weatherConditionFor(typeof cur.weather_code === "number" ? cur.weather_code : 3),
      precipitationMm: typeof cur.precipitation === "number" ? cur.precipitation : 0,
      isDay: cur.is_day !== 0,
    };
    weatherCache.set(key, { at: Date.now(), weather });
    return weather;
  } catch {
    // Weather is optional context. Never block chat if the service is down.
    weatherCache.set(key, { at: Date.now(), weather: null });
    return null;
  }
}

/** Time of day (IST) and live weather for the user's delivery city. */
export async function getMomentContext(userId: string): Promise<MomentOutput> {
  const profile = await getProfileRecord(userId);
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "long",
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(now)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const hour = Number(parts.hour ?? "0");
  const center = resolveCityCenter(profile.city);
  const latitude = profile.latitude ?? center?.latitude ?? 12.9716;
  const longitude = profile.longitude ?? center?.longitude ?? 77.5946;
  const weather = await fetchWeather(latitude, longitude);

  return {
    city: profile.city,
    localTime: `${parts.hour ?? "00"}:${parts.minute ?? "00"}`,
    date: `${parts.year ?? ""}-${parts.month ?? ""}-${parts.day ?? ""}`,
    weekday: parts.weekday ?? "",
    partOfDay: partOfDayFor(hour),
    weather,
  };
}

import { hash, verify, Algorithm } from "@node-rs/argon2";
import { SignJWT, jwtVerify } from "jose";
import { canonicalCityName, resolveCityCenter, rupeesToPaise } from "@twiggy/domain";
import { prisma } from "@twiggy/database";
import type {
  AuthResponse,
  EvalTokenRequest,
  LoginInput,
  SignupInput,
  UserOutput,
} from "@twiggy/contracts";
import { AppError } from "../errors";
import { getJwtConfig } from "../config";
import { serializeProfile, serializeUser } from "./profile.service";

const ARGON_OPTIONS = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
  outputLen: 32,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

function jwtKey(): Uint8Array {
  return new TextEncoder().encode(getJwtConfig().secret);
}

export async function signAccessToken(userId: string): Promise<string> {
  const cfg = getJwtConfig();
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ scope: ["commerce"] })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setIssuer(cfg.issuer)
    .setAudience(cfg.audience)
    .setIssuedAt(now)
    .setExpirationTime(now + cfg.ttlSeconds)
    .sign(jwtKey());
}

export interface AuthContext {
  userId: string;
  scopes: string[];
}

export async function verifyAccessToken(token: string): Promise<AuthContext> {
  const cfg = getJwtConfig();
  try {
    const { payload } = await jwtVerify(token, jwtKey(), {
      issuer: cfg.issuer,
      audience: cfg.audience,
      algorithms: ["HS256"],
    });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      throw new AppError("UNAUTHENTICATED", "Invalid access token.");
    }
    const scopes = Array.isArray(payload.scope)
      ? payload.scope.filter((s): s is string => typeof s === "string")
      : typeof payload.scope === "string"
        ? payload.scope.split(" ")
        : [];
    if (!scopes.includes("commerce")) {
      throw new AppError("UNAUTHENTICATED", "Access token lacks commerce scope.");
    }
    return { userId: payload.sub, scopes };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("UNAUTHENTICATED", "Invalid or expired access token.");
  }
}

/** Verify token and ensure the user still exists and is active. */
export async function authenticateToken(token: string): Promise<AuthContext> {
  const auth = await verifyAccessToken(token);
  const user = await prisma.user.findUnique({ where: { id: auth.userId } });
  if (!user || !user.isActive) {
    throw new AppError("UNAUTHENTICATED", "Account is missing or inactive.");
  }
  return auth;
}

export async function signup(input: SignupInput): Promise<AuthResponse> {
  const existing = await prisma.user.findUnique({ where: { email: input.email } });
  if (existing) throw new AppError("EMAIL_TAKEN", "An account with this email already exists.");
  const passwordHash = await hashPassword(input.password);
  const city = canonicalCityName(input.city);
  const center = resolveCityCenter(city);
  const address = input.address ?? `Demo address, ${city} (simulated)`;

  try {
    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        phone: input.phone ?? null,
        passwordHash,
        authType: "PASSWORD",
        profile: {
          create: {
            city,
            addressLine: address,
            latitude: center?.latitude ?? null,
            longitude: center?.longitude ?? null,
            diet: input.diet,
            allergens: input.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean),
            defaultBudgetPaise: rupeesToPaise(input.budget),
            preferredSpiceLevel: input.preferredSpiceLevel ?? null,
          },
        },
      },
      include: { profile: true },
    });
    if (!user.profile) throw new AppError("INTERNAL_ERROR", "Profile creation failed.");
    const token = await signAccessToken(user.id);
    return { user: serializeUser(user), profile: serializeProfile(user, user.profile), token };
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AppError("EMAIL_TAKEN", "An account with this email already exists.");
    }
    throw err;
  }
}

export async function login(input: LoginInput): Promise<AuthResponse> {
  const user = await prisma.user.findUnique({
    where: { email: input.email },
    include: { profile: true },
  });
  if (!user || !user.passwordHash || user.authType !== "PASSWORD") {
    throw new AppError("INVALID_CREDENTIALS", "Email or password is incorrect.");
  }
  const ok = await verifyPassword(user.passwordHash, input.password);
  if (!ok) throw new AppError("INVALID_CREDENTIALS", "Email or password is incorrect.");
  if (!user.isActive) throw new AppError("UNAUTHENTICATED", "This account is inactive.");
  if (!user.profile) throw new AppError("NOT_FOUND", "Profile not found.");
  const token = await signAccessToken(user.id);
  return { user: serializeUser(user), profile: serializeProfile(user, user.profile), token };
}

export async function getMe(userId: string): Promise<{ user: UserOutput; profile: ReturnType<typeof serializeProfile> }> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
  if (!user || !user.profile) throw new AppError("NOT_FOUND", "Account not found.");
  return { user: serializeUser(user), profile: serializeProfile(user, user.profile) };
}

/**
 * Evaluation token contract: every valid request creates a brand-new EVAL user
 * with the exact requested profile and returns only a bearer token.
 */
export async function createEvalToken(input: EvalTokenRequest): Promise<{ token: string }> {
  const city = canonicalCityName(input.city);
  const center = resolveCityCenter(city);
  const user = await prisma.user.create({
    data: {
      authType: "EVAL",
      name: "Eval Guest",
      email: null,
      passwordHash: null,
      profile: {
        create: {
          city,
          addressLine: `Demo address, ${city} (simulated)`,
          latitude: center?.latitude ?? null,
          longitude: center?.longitude ?? null,
          diet: input.diet,
          allergens: input.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean),
          defaultBudgetPaise: rupeesToPaise(input.budget),
        },
      },
    },
  });
  const token = await signAccessToken(user.id);
  return { token };
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  );
}

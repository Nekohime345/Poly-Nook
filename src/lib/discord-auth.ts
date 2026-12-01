import { createHmac, timingSafeEqual } from "node:crypto";

export const DISCORD_SESSION_COOKIE = "poly_nook_discord_session";
export const DISCORD_STATE_COOKIE = "poly_nook_discord_state";
export const DISCORD_RETURN_COOKIE = "poly_nook_discord_return";
export const DISCORD_SESSION_MAX_AGE = 60 * 60 * 24 * 14;

export type DiscordSession = {
  discordId: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
  expiresAt: number;
};

export function getRequestCookie(request: Request, name: string) {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.slice(name.length + 1));
  } catch {
    return null;
  }
}

function getSessionSecret() {
  const secret = process.env.DISCORD_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("DISCORD_SESSION_SECRET must be at least 32 characters.");
  return secret;
}

export function createDiscordSessionToken(user: Omit<DiscordSession, "expiresAt">) {
  const payload: DiscordSession = { ...user, expiresAt: Math.floor(Date.now() / 1000) + DISCORD_SESSION_MAX_AGE };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", getSessionSecret()).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

export function createDiscordUploadPermit(discordId: string, uploadUrl: string) {
  const payload = Buffer.from(JSON.stringify({ discordId, uploadUrl, expiresAt: Math.floor(Date.now() / 1000) + 2 * 60 * 60 })).toString("base64url");
  const signature = createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyDiscordUploadPermit(discordId: string, uploadUrl: string, permit: string | null) {
  if (!permit) return false;
  const [payload, providedSignature, extra] = permit.split(".");
  if (!payload || !providedSignature || extra) return false;
  try {
    const expectedSignature = createHmac("sha256", getSessionSecret()).update(payload).digest();
    const providedBuffer = Buffer.from(providedSignature, "base64url");
    if (expectedSignature.length !== providedBuffer.length || !timingSafeEqual(expectedSignature, providedBuffer)) return false;
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { discordId?: unknown; uploadUrl?: unknown; expiresAt?: unknown };
    return parsed.discordId === discordId && parsed.uploadUrl === uploadUrl && typeof parsed.expiresAt === "number" && parsed.expiresAt > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function getDiscordSession(request: Request): DiscordSession | null {
  const token = getRequestCookie(request, DISCORD_SESSION_COOKIE);
  if (!token) return null;
  const [encodedPayload, providedSignature, extra] = token.split(".");
  if (!encodedPayload || !providedSignature || extra) return null;

  try {
    const expectedSignature = createHmac("sha256", getSessionSecret()).update(encodedPayload).digest();
    const providedBuffer = Buffer.from(providedSignature, "base64url");
    if (expectedSignature.length !== providedBuffer.length || !timingSafeEqual(expectedSignature, providedBuffer)) return null;

    const payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as Partial<DiscordSession>;
    if (typeof payload.discordId !== "string" || !/^\d{17,20}$/.test(payload.discordId)) return null;
    if (typeof payload.username !== "string" || typeof payload.displayName !== "string") return null;
    if (typeof payload.expiresAt !== "number" || payload.expiresAt <= Math.floor(Date.now() / 1000)) return null;
    if (payload.avatarHash !== null && typeof payload.avatarHash !== "string") return null;
    return payload as DiscordSession;
  } catch {
    return null;
  }
}

export function discordAvatarUrl(user: Pick<DiscordSession, "discordId" | "avatarHash">) {
  return user.avatarHash ? `https://cdn.discordapp.com/avatars/${user.discordId}/${user.avatarHash}.png?size=128` : null;
}

export function safeReturnPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/profile";
  try {
    const parsed = new URL(value, "https://poly-nook.invalid");
    if (parsed.origin !== "https://poly-nook.invalid") return "/profile";
    if (parsed.pathname !== "/profile" && parsed.pathname !== "/submit") return "/profile";
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "/profile";
  }
}

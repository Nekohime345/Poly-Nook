import { randomBytes } from "node:crypto";
import { DISCORD_RETURN_COOKIE, DISCORD_STATE_COOKIE, safeReturnPath } from "@/lib/discord-auth";

function cookieOptions(maxAge: number) {
  return `HttpOnly; SameSite=Lax; Path=/api/auth/discord/callback; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

export async function GET(request: Request) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  const redirectUri = process.env.DISCORD_OAUTH_REDIRECT_URI;
  if (!clientId || !redirectUri) return Response.redirect(new URL("/profile?error=discord_not_configured", request.url));

  const state = randomBytes(32).toString("hex");
  const returnTo = safeReturnPath(new URL(request.url).searchParams.get("returnTo"));
  const authorizeUrl = new URL("https://discord.com/oauth2/authorize");
  authorizeUrl.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    scope: "identify",
    state,
  }).toString();

  const headers = new Headers({ Location: authorizeUrl.toString(), "Cache-Control": "no-store" });
  headers.append("Set-Cookie", `${DISCORD_STATE_COOKIE}=${encodeURIComponent(state)}; ${cookieOptions(600)}`);
  headers.append("Set-Cookie", `${DISCORD_RETURN_COOKIE}=${encodeURIComponent(returnTo)}; ${cookieOptions(600)}`);
  return new Response(null, { status: 302, headers });
}

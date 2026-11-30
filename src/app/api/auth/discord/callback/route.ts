import { FieldValue } from "firebase-admin/firestore";
import { createDiscordSessionToken, DISCORD_RETURN_COOKIE, DISCORD_SESSION_COOKIE, DISCORD_SESSION_MAX_AGE, DISCORD_STATE_COOKIE, discordAvatarUrl, getRequestCookie, safeReturnPath } from "@/lib/discord-auth";
import { getFirestoreDatabase, hasFirebaseAdminConfig } from "@/lib/firebase-admin";

function callbackCookie(name: string, value: string, maxAge: number) {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; SameSite=Lax; Path=/api/auth/discord/callback; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
}

function finish(request: Request, returnTo: string, error?: string, sessionToken?: string) {
  const destination = new URL(returnTo, request.url);
  if (error) destination.searchParams.set("error", error);
  const headers = new Headers({ Location: destination.toString(), "Cache-Control": "no-store" });
  headers.append("Set-Cookie", callbackCookie(DISCORD_STATE_COOKIE, "", 0));
  headers.append("Set-Cookie", callbackCookie(DISCORD_RETURN_COOKIE, "", 0));
  if (sessionToken) headers.append("Set-Cookie", `${DISCORD_SESSION_COOKIE}=${encodeURIComponent(sessionToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${DISCORD_SESSION_MAX_AGE}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
  return new Response(null, { status: 302, headers });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const returnTo = safeReturnPath(getRequestCookie(request, DISCORD_RETURN_COOKIE));
  const state = url.searchParams.get("state");
  const expectedState = getRequestCookie(request, DISCORD_STATE_COOKIE);
  const code = url.searchParams.get("code");
  if (url.searchParams.has("error") || !code || !state || !expectedState || state !== expectedState) {
    return finish(request, returnTo, "discord_signin_failed");
  }

  const clientId = process.env.DISCORD_CLIENT_ID;
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  const redirectUri = process.env.DISCORD_OAUTH_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri || !hasFirebaseAdminConfig()) {
    return finish(request, returnTo, "discord_not_configured");
  }

  try {
    const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }),
      cache: "no-store",
    });
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || typeof tokenData.access_token !== "string") throw new Error("Discord token exchange failed.");

    const userResponse = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      cache: "no-store",
    });
    const discordUser = await userResponse.json();
    if (!userResponse.ok || typeof discordUser.id !== "string" || typeof discordUser.username !== "string") throw new Error("Discord profile lookup failed.");

    const sessionUser = {
      discordId: discordUser.id as string,
      username: discordUser.username as string,
      displayName: typeof discordUser.global_name === "string" && discordUser.global_name ? discordUser.global_name : discordUser.username as string,
      avatarHash: typeof discordUser.avatar === "string" ? discordUser.avatar as string : null,
    };
    const database = getFirestoreDatabase();
    const profileReference = database.collection("users").doc(sessionUser.discordId);
    await database.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(profileReference);
      transaction.set(profileReference, {
        ...sessionUser,
        avatarUrl: discordAvatarUrl(sessionUser),
        ...(snapshot.exists ? {} : { createdAt: FieldValue.serverTimestamp(), completedWeeks: [] }),
        lastLoginAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    });

    return finish(request, returnTo, undefined, createDiscordSessionToken(sessionUser));
  } catch (error) {
    console.error("Discord sign-in failed", error instanceof Error ? error.message : "unknown error");
    return finish(request, returnTo, "discord_signin_failed");
  }
}

import { getDiscordSession } from "@/lib/discord-auth";

export async function GET(request: Request) {
  const user = getDiscordSession(request);
  if (!user) return Response.json({ user: null }, { headers: { "Cache-Control": "no-store" } });
  return Response.json({
    user: {
      discordId: user.discordId,
      username: user.username,
      displayName: user.displayName,
      avatarHash: user.avatarHash,
      avatarUrl: user.avatarHash ? `https://cdn.discordapp.com/avatars/${user.discordId}/${user.avatarHash}.png?size=128` : null,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}

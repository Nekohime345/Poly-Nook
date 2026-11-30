import { getCompletedChallengeWeeks, getCurrentChallengeStreak } from "@/lib/challenge-stats";
import { getFirestoreDatabase, hasFirebaseAdminConfig } from "@/lib/firebase-admin";

export async function GET() {
  if (!hasFirebaseAdminConfig()) return Response.json({ error: "The leaderboard is not connected yet." }, { status: 503 });

  try {
    const users = await getFirestoreDatabase().collection("users").get();
    const entries = users.docs.map((document) => {
      const user = document.data();
      const completedWeeks = getCompletedChallengeWeeks(user.completedWeeks);
      return {
        discordId: document.id,
        displayName: typeof user.displayName === "string" ? user.displayName : "Poly Nook creator",
        username: typeof user.username === "string" ? user.username : "creator",
        avatarUrl: typeof user.avatarUrl === "string" ? user.avatarUrl : null,
        completedWeeks: completedWeeks.length,
        currentStreak: getCurrentChallengeStreak(completedWeeks),
      };
    }).filter((entry) => entry.completedWeeks > 0);

    entries.sort((a, b) => b.completedWeeks - a.completedWeeks || b.currentStreak - a.currentStreak || a.displayName.localeCompare(b.displayName));
    return Response.json({ entries: entries.slice(0, 50).map((entry, index) => ({ ...entry, rank: index + 1 })) }, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch (error) {
    console.error("Loading the creator leaderboard failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Could not load the leaderboard." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

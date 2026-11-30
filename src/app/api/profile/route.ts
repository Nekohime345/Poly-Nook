import { getDiscordSession } from "@/lib/discord-auth";
import { getFirestoreDatabase, hasFirebaseAdminConfig } from "@/lib/firebase-admin";
import { getCompletedChallengeWeeks, getCurrentChallengeStreak } from "@/lib/challenge-stats";

export async function GET(request: Request) {
  const session = getDiscordSession(request);
  if (!session) return Response.json({ error: "Sign in with Discord to view your profile." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  if (!hasFirebaseAdminConfig()) return Response.json({ error: "Profiles are not connected yet." }, { status: 503, headers: { "Cache-Control": "no-store" } });

  try {
    const database = getFirestoreDatabase();
    const profileReference = database.collection("users").doc(session.discordId);
    const [profileSnapshot, submissionsSnapshot] = await Promise.all([
      profileReference.get(),
      profileReference.collection("submissions").orderBy("submittedAt", "desc").limit(50).get(),
    ]);
    const profile = profileSnapshot.data() ?? {};
    const completedWeeks = getCompletedChallengeWeeks(profile.completedWeeks);

    const submissions = submissionsSnapshot.docs.map((document) => {
      const data = document.data();
      return {
        id: document.id,
        challengeDate: data.challengeDate,
        challengeTitle: data.challengeTitle,
        title: data.title,
        category: data.category,
        description: data.description,
        sourceFileId: data.sourceFileId,
        previewFileId: data.previewFileId ?? "",
        submittedAt: data.submittedAt?.toDate?.().toISOString() ?? null,
      };
    });

    return Response.json({
      profile: {
        discordId: session.discordId,
        username: session.username,
        displayName: profile.displayName ?? session.displayName,
        avatarUrl: profile.avatarUrl ?? (session.avatarHash ? `https://cdn.discordapp.com/avatars/${session.discordId}/${session.avatarHash}.png?size=128` : null),
        joinedAt: profile.createdAt?.toDate?.().toISOString() ?? null,
        completedWeeks: completedWeeks.length,
        currentStreak: getCurrentChallengeStreak(completedWeeks),
        submissions,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Loading creator profile failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Could not load your profile." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

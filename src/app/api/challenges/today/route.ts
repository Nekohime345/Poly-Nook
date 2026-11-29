import { getFirestoreDatabase, getManilaCalendarDateKey, getManilaChallengeWeekKey, hasFirebaseAdminConfig } from "@/lib/firebase-admin";

export async function GET() {
  if (!hasFirebaseAdminConfig()) return Response.json({ error: "Challenges are not connected yet." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  try {
    const challengeDate = getManilaChallengeWeekKey();
    const database = getFirestoreDatabase();
    const reference = database.collection("challenges").doc(challengeDate);
    let snapshot = await reference.get();

    // Carry a challenge created by the old daily schedule into the first
    // weekly record, so switching cadence doesn't make the live prompt vanish.
    if (!snapshot.exists) {
      const legacyDate = getManilaCalendarDateKey();
      if (legacyDate !== challengeDate) {
        const legacySnapshot = await database.collection("challenges").doc(legacyDate).get();
        if (legacySnapshot.exists) {
          const legacyData = legacySnapshot.data() ?? {};
          await database.runTransaction(async (transaction) => {
            const currentSnapshot = await transaction.get(reference);
            if (!currentSnapshot.exists) {
              transaction.create(reference, { ...legacyData, challengeDate, cadence: "weekly" });
            }
          });
          snapshot = await reference.get();
        }
      }
    }

    if (!snapshot.exists) return Response.json({ challenge: null }, { headers: { "Cache-Control": "no-store" } });

    const data = snapshot.data() ?? {};
    return Response.json({
      challenge: {
        ...data,
        challengeDate,
        createdAt: data.createdAt?.toDate?.().toISOString() ?? null,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Reading weekly challenge from Firestore failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Challenges are not connected yet." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

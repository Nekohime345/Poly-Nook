import { getFirestoreDatabase, getManilaChallengeWeekKey, hasFirebaseAdminConfig, isDateKey } from "@/lib/firebase-admin";

export async function GET() {
  if (!hasFirebaseAdminConfig()) return Response.json({ error: "Challenge archive is not connected yet." }, { status: 503, headers: { "Cache-Control": "no-store" } });

  try {
    const currentWeek = getManilaChallengeWeekKey();
    const snapshot = await getFirestoreDatabase()
      .collection("challenges")
      .orderBy("challengeDate", "desc")
      .limit(200)
      .get();
    const pastWeeks = snapshot.docs
      .filter((document) => document.id < currentWeek && isDateKey(document.id) && document.data().cadence === "weekly")
      .slice(0, 24);

    const challenges = await Promise.all(pastWeeks.map(async (document) => {
      const data = document.data();
      const submissionSnapshot = await document.ref
        .collection("submissions")
        .orderBy("submittedAt", "desc")
        .limit(100)
        .get();
      const submissions = submissionSnapshot.docs.map((submissionDocument) => {
        const submission = submissionDocument.data();
        return {
          id: submissionDocument.id,
          title: submission.title,
          creator: submission.creator,
          category: submission.category,
          description: submission.description,
          sourceFileId: submission.sourceFileId,
          previewFileId: submission.previewFileId,
          submittedAt: submission.submittedAt?.toDate?.().toISOString() ?? null,
        };
      });

      return {
        challengeDate: document.id,
        title: data.title,
        prompt: data.prompt,
        rules: Array.isArray(data.rules) ? data.rules : [],
        inspiration: data.inspiration ?? "",
        createdAt: data.createdAt?.toDate?.().toISOString() ?? null,
        submissions,
      };
    }));

    return Response.json({ challenges }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Reading challenge archive failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Could not load the challenge archive." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

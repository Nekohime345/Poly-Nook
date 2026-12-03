import { FieldValue } from "firebase-admin/firestore";
import { getDiscordSession } from "@/lib/discord-auth";
import { getFirestoreDatabase, hasFirebaseAdminConfig } from "@/lib/firebase-admin";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";

type DriveFile = {
  id: string;
  appProperties?: Record<string, string>;
};

type EditableModel = {
  title: string;
  category: string;
  description: string;
};

const SUBMISSION_ID_PATTERN = /^[a-zA-Z0-9-]{8,64}$/;
const ALLOWED_CATEGORIES = new Set(["Objects", "Characters", "Scenes", "Other"]);

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function getOwnedFiles(accessToken: string, discordId: string, submissionId: string) {
  const query = `appProperties has { key='polyNook' and value='model' } and appProperties has { key='submissionId' and value='${submissionId}' } and appProperties has { key='discordUserId' and value='${discordId}' } and appProperties has { key='status' and value='published' } and trashed=false`;
  const params = new URLSearchParams({ q: query, pageSize: "100", fields: "files(id,appProperties)" });
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const payload = await response.json();
  if (!response.ok) throw new Error("Could not check model ownership in Drive.");
  return (payload.files ?? []) as DriveFile[];
}

async function updateChallengeRecord(discordId: string, submissionId: string, challengeDate: string, fields: EditableModel) {
  const database = getFirestoreDatabase();
  await database.runTransaction(async (transaction) => {
    transaction.set(database.collection("challenges").doc(challengeDate).collection("submissions").doc(submissionId), fields, { merge: true });
    transaction.set(database.collection("users").doc(discordId).collection("submissions").doc(submissionId), fields, { merge: true });
  });
}

async function deleteChallengeRecord(discordId: string, submissionId: string, challengeDate: string) {
  const database = getFirestoreDatabase();
  const userReference = database.collection("users").doc(discordId);
  const profileSubmissions = userReference.collection("submissions");
  await database.runTransaction(async (transaction) => {
    const sameWeek = await transaction.get(profileSubmissions.where("challengeDate", "==", challengeDate));
    transaction.delete(database.collection("challenges").doc(challengeDate).collection("submissions").doc(submissionId));
    transaction.delete(profileSubmissions.doc(submissionId));
    if (!sameWeek.docs.some((document) => document.id !== submissionId)) {
      transaction.set(userReference, { completedWeeks: FieldValue.arrayRemove(challengeDate), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    }
  });
}

async function readRequestJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function PATCH(request: Request, context: RouteContext<"/api/profile/models/[submissionId]">) {
  const user = getDiscordSession(request);
  if (!user) return jsonError("Sign in with Discord to manage your models.", 401);
  const { submissionId } = await context.params;
  if (!SUBMISSION_ID_PATTERN.test(submissionId)) return jsonError("This model ID is invalid.", 400);
  const input = await readRequestJson(request);
  if (!input) return jsonError("Send the updated model details as JSON.", 400);

  const title = typeof input.title === "string" ? input.title.trim().slice(0, 100) : "";
  const category = typeof input.category === "string" ? input.category : "";
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) : "";
  if (!title) return jsonError("A model title is required.", 400);
  if (!ALLOWED_CATEGORIES.has(category)) return jsonError("Choose a valid model category.", 400);

  try {
    const accessToken = await getGoogleDriveAccessToken();
    const files = await getOwnedFiles(accessToken, user.discordId, submissionId);
    const sourceFile = files.find((file) => file.appProperties?.role === "source");
    if (!sourceFile) return jsonError("This model is not linked to your Discord account.", 404);
    const challengeDate = sourceFile.appProperties?.challengeDate;
    if (challengeDate && !hasFirebaseAdminConfig()) return jsonError("Challenge records are not connected, so this entry cannot be changed yet.", 503);
    const fields: EditableModel = { title, category, description };
    const driveDescription = `Poly Nook model: ${title} by ${user.displayName}. ${description}`.slice(0, 1000);

    for (const file of files) {
      const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?fields=id`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          description: driveDescription,
          appProperties: { ...file.appProperties, title, category, description: description.slice(0, 120), creator: user.displayName },
        }),
        cache: "no-store",
      });
      if (!response.ok) return jsonError("Could not update the model in Drive.", 502);
    }

    if (challengeDate) await updateChallengeRecord(user.discordId, submissionId, challengeDate, fields);
    return Response.json({ ok: true, model: fields }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Updating creator model failed", error instanceof Error ? error.message : "unknown error");
    return jsonError("Could not update this model.", 503);
  }
}

export async function DELETE(request: Request, context: RouteContext<"/api/profile/models/[submissionId]">) {
  const user = getDiscordSession(request);
  if (!user) return jsonError("Sign in with Discord to manage your models.", 401);
  const { submissionId } = await context.params;
  if (!SUBMISSION_ID_PATTERN.test(submissionId)) return jsonError("This model ID is invalid.", 400);

  try {
    const accessToken = await getGoogleDriveAccessToken();
    const files = await getOwnedFiles(accessToken, user.discordId, submissionId);
    const sourceFile = files.find((file) => file.appProperties?.role === "source");
    if (!sourceFile) return jsonError("This model is not linked to your Discord account.", 404);
    const challengeDate = sourceFile.appProperties?.challengeDate;
    if (challengeDate && !hasFirebaseAdminConfig()) return jsonError("Challenge records are not connected, so this entry cannot be removed yet.", 503);

    for (const file of files) {
      const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store",
      });
      if (!response.ok) return jsonError("Could not remove every model file from Drive.", 502);
    }

    if (challengeDate) await deleteChallengeRecord(user.discordId, submissionId, challengeDate);
    if (hasFirebaseAdminConfig()) {
      try {
        const database = getFirestoreDatabase();
        const collections = await database.collection("users").doc(user.discordId).collection("modelCollections").where("modelIds", "array-contains", submissionId).get();
        if (!collections.empty) {
          const batch = database.batch();
          collections.docs.forEach((document) => batch.update(document.ref, { modelIds: FieldValue.arrayRemove(submissionId), updatedAt: FieldValue.serverTimestamp() }));
          await batch.commit();
        }
      } catch (reason) {
        console.error("Removing a deleted model from collections failed", reason instanceof Error ? reason.message : "unknown error");
      }
    }
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Removing creator model failed", error instanceof Error ? error.message : "unknown error");
    return jsonError("Could not remove this model.", 503);
  }
}

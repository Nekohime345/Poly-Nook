import { FieldValue } from "firebase-admin/firestore";
import { getDiscordSession } from "@/lib/discord-auth";
import { getFirestoreDatabase, hasFirebaseAdminConfig } from "@/lib/firebase-admin";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";

const ID_PATTERN = /^[a-zA-Z0-9_-]{20}$/;

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function parseInput(request: Request) {
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const name = typeof value.name === "string" ? value.name.trim().slice(0, 80) : "";
    const modelIds = Array.isArray(value.modelIds) && value.modelIds.every((id: unknown) => typeof id === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(id))
      ? [...new Set(value.modelIds as string[])]
      : null;
    return name && modelIds && modelIds.length <= 100 ? { name, modelIds } : null;
  } catch {
    return null;
  }
}

async function ownsModels(discordId: string, modelIds: string[]) {
  if (!modelIds.length) return true;
  const accessToken = await getGoogleDriveAccessToken();
  const query = `appProperties has { key='polyNook' and value='model' } and appProperties has { key='discordUserId' and value='${discordId}' } and appProperties has { key='status' and value='published' } and trashed=false`;
  const params = new URLSearchParams({ q: query, pageSize: "1000", fields: "files(appProperties)" });
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error("Could not verify model ownership.");
  const files: Array<{ appProperties?: Record<string, string> }> = Array.isArray(result.files) ? result.files : [];
  const ownedIds = new Set(files
    .filter((file) => file.appProperties?.role === "source")
    .map((file) => file.appProperties?.submissionId));
  return modelIds.every((id) => ownedIds.has(id));
}

export async function PATCH(request: Request, context: RouteContext<"/api/profile/collections/[collectionId]">) {
  const user = getDiscordSession(request);
  if (!user) return error("Sign in with Discord to edit collections.", 401);
  if (!hasFirebaseAdminConfig()) return error("Collections need the Firebase connection to be configured.", 503);
  const { collectionId } = await context.params;
  if (!ID_PATTERN.test(collectionId)) return error("This collection ID is invalid.", 400);
  const input = await parseInput(request);
  if (!input) return error("Enter a collection name and choose valid models.", 400);
  try {
    if (!(await ownsModels(user.discordId, input.modelIds))) return error("Collections can only include your own published models.", 403);
    const reference = getFirestoreDatabase().collection("users").doc(user.discordId).collection("modelCollections").doc(collectionId);
    const snapshot = await reference.get();
    if (!snapshot.exists) return error("This collection was not found.", 404);
    await reference.update({ name: input.name, modelIds: input.modelIds, updatedAt: FieldValue.serverTimestamp() });
    return Response.json({ collection: { id: collectionId, ...input } }, { headers: { "Cache-Control": "no-store" } });
  } catch (reason) {
    console.error("Updating creator collection failed", reason instanceof Error ? reason.message : "unknown error");
    return error("Could not update this collection.", 503);
  }
}

export async function DELETE(request: Request, context: RouteContext<"/api/profile/collections/[collectionId]">) {
  const user = getDiscordSession(request);
  if (!user) return error("Sign in with Discord to delete collections.", 401);
  if (!hasFirebaseAdminConfig()) return error("Collections need the Firebase connection to be configured.", 503);
  const { collectionId } = await context.params;
  if (!ID_PATTERN.test(collectionId)) return error("This collection ID is invalid.", 400);
  try {
    const reference = getFirestoreDatabase().collection("users").doc(user.discordId).collection("modelCollections").doc(collectionId);
    const snapshot = await reference.get();
    if (!snapshot.exists) return error("This collection was not found.", 404);
    await reference.delete();
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (reason) {
    console.error("Deleting creator collection failed", reason instanceof Error ? reason.message : "unknown error");
    return error("Could not delete this collection.", 503);
  }
}

import { getDiscordSession } from "@/lib/discord-auth";
import { getFirestoreDatabase, hasFirebaseAdminConfig } from "@/lib/firebase-admin";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";

type DriveFile = { appProperties?: Record<string, string> };
type CollectionInput = { name: string; modelIds: string[] };

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

async function readInput(request: Request): Promise<CollectionInput | null> {
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const name = typeof value.name === "string" ? value.name.trim().slice(0, 80) : "";
    const modelIds = Array.isArray(value.modelIds) && value.modelIds.every((id: unknown) => typeof id === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(id))
      ? [...new Set(value.modelIds as string[])]
      : null;
    if (!name || !modelIds || modelIds.length > 100) return null;
    return { name, modelIds };
  } catch {
    return null;
  }
}

async function verifyOwnedModelIds(discordId: string, modelIds: string[]) {
  if (modelIds.length === 0) return true;
  const accessToken = await getGoogleDriveAccessToken();
  const query = `appProperties has { key='polyNook' and value='model' } and appProperties has { key='discordUserId' and value='${discordId}' } and appProperties has { key='status' and value='published' } and trashed=false`;
  const params = new URLSearchParams({ q: query, pageSize: "1000", fields: "files(appProperties)" });
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error("Could not verify that these models belong to your account.");
  const files: DriveFile[] = Array.isArray(result.files) ? result.files as DriveFile[] : [];
  const ownedIds = new Set(files.filter((file) => file.appProperties?.role === "source").map((file) => file.appProperties?.submissionId));
  return modelIds.every((id) => ownedIds.has(id));
}

function collectionData(document: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot) {
  const data = document.data() ?? {};
  return {
    id: document.id,
    name: typeof data.name === "string" ? data.name : "Untitled collection",
    modelIds: Array.isArray(data.modelIds) ? data.modelIds.filter((id: unknown): id is string => typeof id === "string") : [],
    createdAt: typeof data.createdAt?.toDate === "function" ? data.createdAt.toDate().toISOString() : null,
    updatedAt: typeof data.updatedAt?.toDate === "function" ? data.updatedAt.toDate().toISOString() : null,
  };
}

export async function GET(request: Request) {
  const user = getDiscordSession(request);
  if (!user) return error("Sign in with Discord to view your collections.", 401);
  if (!hasFirebaseAdminConfig()) return error("Collections need the Firebase connection to be configured.", 503);
  try {
    const snapshot = await getFirestoreDatabase().collection("users").doc(user.discordId).collection("modelCollections").orderBy("updatedAt", "desc").get();
    return Response.json({ collections: snapshot.docs.map(collectionData) }, { headers: { "Cache-Control": "no-store" } });
  } catch (reason) {
    console.error("Loading creator collections failed", reason instanceof Error ? reason.message : "unknown error");
    return error("Could not load your collections.", 503);
  }
}

export async function POST(request: Request) {
  const user = getDiscordSession(request);
  if (!user) return error("Sign in with Discord to create a collection.", 401);
  if (!hasFirebaseAdminConfig()) return error("Collections need the Firebase connection to be configured.", 503);
  const input = await readInput(request);
  if (!input) return error("Enter a collection name and choose valid models.", 400);
  try {
    if (!(await verifyOwnedModelIds(user.discordId, input.modelIds))) return error("Collections can only include your own published models.", 403);
    const database = getFirestoreDatabase();
    const collections = database.collection("users").doc(user.discordId).collection("modelCollections");
    const created = await database.runTransaction(async (transaction) => {
      const existing = await transaction.get(collections);
      if (existing.size >= 50) throw new Error("You can create up to 50 collections.");
      const reference = collections.doc();
      const now = new Date();
      transaction.create(reference, { name: input.name, modelIds: input.modelIds, createdAt: now, updatedAt: now });
      return { id: reference.id, name: input.name, modelIds: input.modelIds, createdAt: now.toISOString(), updatedAt: now.toISOString() };
    });
    return Response.json({ collection: created }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : "Could not create this collection.";
    console.error("Creating creator collection failed", message);
    return error(message.includes("up to 50") ? message : "Could not create this collection.", message.includes("up to 50") ? 400 : 503);
  }
}

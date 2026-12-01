import { createDiscordUploadPermit, getDiscordSession } from "@/lib/discord-auth";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";

type DriveFile = {
  id: string;
  parents?: string[];
  appProperties?: Record<string, string>;
};

const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024;
const ID_PATTERN = /^[a-zA-Z0-9_-]{10,200}$/;

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: RouteContext<"/api/profile/models/[submissionId]/upload-session">) {
  const user = getDiscordSession(request);
  if (!user) return error("Sign in with Discord to replace model files.", 401);
  const { submissionId } = await context.params;
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(submissionId)) return error("This model ID is invalid.", 400);

  let input: Record<string, unknown>;
  try {
    input = await request.json();
  } catch {
    return error("Send the replacement file details as JSON.", 400);
  }

  const role = input.role === "source" || input.role === "preview" ? input.role : null;
  const filename = typeof input.filename === "string" ? input.filename.trim().slice(0, 180) : "";
  const size = typeof input.size === "number" ? input.size : 0;
  const extension = filename.toLowerCase().match(/\.(blend|glb)$/)?.[0] ?? "";
  const replaceFileId = typeof input.replaceFileId === "string" ? input.replaceFileId : "";
  if (!role || !filename || !size || size > MAX_UPLOAD_BYTES || (role === "source" && extension !== ".blend") || (role === "preview" && extension !== ".glb")) {
    return error("Choose a valid replacement file under 1 GB.", 400);
  }
  if (replaceFileId && !ID_PATTERN.test(replaceFileId)) return error("The existing Drive file ID is invalid.", 400);

  try {
    const accessToken = await getGoogleDriveAccessToken();
    const query = `appProperties has { key='polyNook' and value='model' } and appProperties has { key='submissionId' and value='${submissionId}' } and appProperties has { key='discordUserId' and value='${user.discordId}' } and appProperties has { key='status' and value='published' } and trashed=false`;
    const params = new URLSearchParams({ q: query, pageSize: "100", fields: "files(id,parents,appProperties)" });
    const listResponse = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store",
    });
    const listResult = await listResponse.json();
    if (!listResponse.ok) return error("Could not verify your model in Drive.", 502);
    const files = (listResult.files ?? []) as DriveFile[];
    const source = files.find((file) => file.appProperties?.role === "source");
    if (!source) return error("This model is not linked to your Discord account.", 404);
    const existingFile = replaceFileId ? files.find((file) => file.id === replaceFileId && file.appProperties?.role === role) : undefined;
    if (replaceFileId && !existingFile) return error("You can only replace a file belonging to your own model.", 403);
    if (!existingFile && role === "source") return error("The source Blender file could not be found.", 404);
    if (!existingFile && role === "preview" && files.some((file) => file.appProperties?.role === "preview")) return error("This model already has a preview. Replace its existing preview file.", 409);

    const baseProperties = existingFile?.appProperties ?? source.appProperties ?? {};
    const metadata = {
      ...(existingFile || !source.parents?.length ? {} : { parents: source.parents }),
      name: filename.replace(/[\\/]/g, "_"),
      mimeType: role === "preview" ? "model/gltf-binary" : "application/octet-stream",
      appProperties: { ...baseProperties, role, submissionId, discordUserId: user.discordId, status: existingFile ? "published" : "uploading" },
    };
    const endpoint = existingFile
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFile.id)}?uploadType=resumable&fields=id,name,mimeType,appProperties`
      : "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,appProperties";
    const response = await fetch(endpoint, {
      method: existingFile ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": metadata.mimeType,
        "X-Upload-Content-Length": String(size),
      },
      body: JSON.stringify(metadata),
      cache: "no-store",
    });
    const uploadUrl = response.headers.get("location");
    if (!response.ok || !uploadUrl) return error("Google Drive could not start the replacement upload.", 502);

    return Response.json({ uploadUrl, uploadPermit: createDiscordUploadPermit(user.discordId, uploadUrl), role, submissionId, isNewFile: !existingFile }, { headers: { "Cache-Control": "no-store" } });
  } catch (reason) {
    console.error("Starting model replacement failed", reason instanceof Error ? reason.message : "unknown error");
    return error("Could not start the replacement upload.", 503);
  }
}

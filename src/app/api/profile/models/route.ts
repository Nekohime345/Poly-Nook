import { getDiscordSession } from "@/lib/discord-auth";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";

type DriveFile = {
  id: string;
  name?: string;
  size?: string;
  createdTime?: string;
  appProperties?: Record<string, string>;
};

type CreatorModel = {
  id: string;
  title: string;
  category: string;
  description: string;
  createdAt: string;
  downloadId?: string;
  previewId?: string;
  fileSize?: string;
  challengeDate?: string;
};

export async function GET(request: Request) {
  const user = getDiscordSession(request);
  if (!user) return Response.json({ error: "Sign in with Discord to view your models." }, { status: 401, headers: { "Cache-Control": "no-store" } });

  try {
    const accessToken = await getGoogleDriveAccessToken();
    const query = `appProperties has { key='polyNook' and value='model' } and appProperties has { key='discordUserId' and value='${user.discordId}' } and appProperties has { key='status' and value='published' } and trashed=false`;
    const params = new URLSearchParams({
      q: query,
      orderBy: "createdTime desc",
      pageSize: "1000",
      fields: "files(id,name,size,createdTime,appProperties)",
    });
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    const payload = await response.json();
    if (!response.ok) return Response.json({ error: "Could not load your models from Drive." }, { status: 502, headers: { "Cache-Control": "no-store" } });

    const models = new Map<string, CreatorModel>();
    for (const file of (payload.files ?? []) as DriveFile[]) {
      const properties = file.appProperties ?? {};
      if (typeof properties.submissionId !== "string") continue;
      const model = models.get(properties.submissionId) ?? {
        id: properties.submissionId,
        title: properties.title ?? "Untitled model",
        category: properties.category ?? "Other",
        description: properties.description ?? "",
        createdAt: file.createdTime ?? "",
        ...(properties.challengeDate ? { challengeDate: properties.challengeDate } : {}),
      };
      if (properties.role === "preview") model.previewId = file.id;
      if (properties.role === "source") {
        model.downloadId = file.id;
        model.fileSize = file.size ? `${(Number(file.size) / (1024 * 1024)).toFixed(1)} MB` : "";
      }
      models.set(properties.submissionId, model);
    }

    const allPublishedModels = Array.from(models.values()).filter((model) => model.downloadId);
    const publishedModels = allPublishedModels.slice(0, 24).map((model) => ({
      ...model,
      previewUrl: model.previewId ? `/api/google-drive/file/${encodeURIComponent(model.previewId)}` : null,
      downloadUrl: model.downloadId ? `/api/google-drive/file/${encodeURIComponent(model.downloadId)}?download=1` : null,
    }));
    return Response.json({ models: publishedModels, totalModels: allPublishedModels.length }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Loading creator models failed", error instanceof Error ? error.message : "unknown error");
    return Response.json({ error: "Could not load your models." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}

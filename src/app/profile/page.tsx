"use client";

import { useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import { convertGltfToGlb } from "@/lib/gltf-to-glb";

type ViewerProps = { src: string; alt: string; className?: string; loading?: "lazy"; "camera-controls"?: boolean; "auto-rotate"?: boolean; "shadow-intensity"?: string };
const ModelViewer = "model-viewer" as unknown as ComponentType<ViewerProps>;

type CreatorModel = {
  id: string;
  title: string;
  category: string;
  description: string;
  createdAt: string;
  challengeDate?: string;
  fileSize?: string;
  downloadId?: string;
  previewId?: string;
  previewUrl: string | null;
  downloadUrl: string | null;
};

type ProfileData = {
  discordId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  joinedAt: string | null;
  completedWeeks: number;
  currentStreak: number;
  submissions: Array<{
    id: string;
    challengeDate: string;
    challengeTitle: string;
    title: string;
    category: string;
    description?: string;
    sourceFileId: string;
    previewFileId?: string;
  }>;
};

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [creatorModels, setCreatorModels] = useState<CreatorModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(true);
  const [totalModels, setTotalModels] = useState(0);
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [modelDraft, setModelDraft] = useState({ title: "", category: "Objects", description: "" });
  const [savingModelId, setSavingModelId] = useState<string | null>(null);
  const [modelActionMessage, setModelActionMessage] = useState("");
  const replacementBlendRef = useRef<HTMLInputElement>(null);
  const replacementPreviewRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/profile", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load your profile.");
        return result;
      })
      .then(async (result) => {
        setProfile(result.profile);
        try {
          const response = await fetch("/api/profile/models", { cache: "no-store" });
          const modelResult = await response.json();
          if (response.ok) {
            setCreatorModels(modelResult.models);
            setTotalModels(modelResult.totalModels ?? modelResult.models.length);
          }
        } finally {
          setModelsLoading(false);
        }
      })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load your profile."))
      .finally(() => setLoading(false));
  }, []);

  async function signOut() {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  }

  function editModel(model: CreatorModel) {
    setEditingModelId(model.id);
    setModelDraft({ title: model.title, category: model.category, description: model.description });
    setModelActionMessage("");
  }

  async function uploadReplacement(file: File, model: CreatorModel, role: "source" | "preview", replaceFileId?: string) {
    const sessionResponse = await fetch(`/api/profile/models/${encodeURIComponent(model.id)}/upload-session`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name, size: file.size, role, ...(replaceFileId ? { replaceFileId } : {}) }),
    });
    const session = await sessionResponse.json();
    if (!sessionResponse.ok) throw new Error(session.error || "Could not start the replacement upload.");

    const chunkSize = 4 * 1024 * 1024;
    let uploadedId = "";
    for (let start = 0; start < file.size; start += chunkSize) {
      const end = Math.min(start + chunkSize, file.size);
      const response = await fetch("/api/google-drive/upload-chunk", {
        method: "PUT",
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
          "X-Poly-Nook-Upload-Url": session.uploadUrl,
          "X-Poly-Nook-Upload-Authorization": session.uploadPermit,
        },
        body: file.slice(start, end),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Drive could not finish replacing this file.");
      if (result.complete && result.id) uploadedId = result.id;
    }
    if (!uploadedId) throw new Error("Drive did not confirm the replacement file upload.");

    const publishResponse = await fetch("/api/google-drive/publish-file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileId: uploadedId }),
    });
    const published = await publishResponse.json();
    if (!publishResponse.ok) throw new Error(published.error || "The file uploaded but could not be republished.");
    return uploadedId;
  }

  async function saveModel(submissionId: string) {
    setSavingModelId(submissionId);
    setModelActionMessage("");
    try {
      const model = creatorModels.find((item) => item.id === submissionId);
      if (!model) throw new Error("Could not find this model in your profile.");
      const blendFile = replacementBlendRef.current?.files?.[0];
      const selectedPreviewFiles = Array.from(replacementPreviewRef.current?.files ?? []).filter((file) => file.size > 0);
      let updatedDownloadId = model.downloadId;
      let updatedPreviewId = model.previewId;

      if (blendFile) {
        if (!blendFile.name.toLowerCase().endsWith(".blend") || blendFile.size > 1024 * 1024 * 1024) throw new Error("Choose a .blend replacement smaller than 1 GB.");
        setModelActionMessage("Replacing the Blender project...");
        updatedDownloadId = await uploadReplacement(blendFile, model, "source", model.downloadId);
      }

      if (selectedPreviewFiles.length) {
        const previewModels = selectedPreviewFiles.filter((file) => /\.(glb|gltf)$/i.test(file.name));
        if (previewModels.length !== 1) throw new Error("Select one .glb or .gltf preview model.");
        if (selectedPreviewFiles.reduce((total, file) => total + file.size, 0) > 1024 * 1024 * 1024) throw new Error("The preview and its resources must total less than 1 GB.");
        const previewSource = previewModels[0];
        const resources = selectedPreviewFiles.filter((file) => file !== previewSource);
        if (previewSource.name.toLowerCase().endsWith(".glb") && resources.length) throw new Error("Select only the .glb file for a GLB preview.");
        let previewFile = previewSource;
        if (previewSource.name.toLowerCase().endsWith(".gltf")) {
          setModelActionMessage("Converting your .gltf preview in this browser...");
          previewFile = await convertGltfToGlb(previewSource, resources);
        }
        if (previewFile.size > 1024 * 1024 * 1024) throw new Error("The converted preview is larger than 1 GB.");
        setModelActionMessage("Uploading the GLB preview...");
        updatedPreviewId = await uploadReplacement(previewFile, model, "preview", model.previewId);
      }

      const response = await fetch(`/api/profile/models/${encodeURIComponent(submissionId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(modelDraft),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update this model.");
      setCreatorModels((current) => current.map((item) => item.id === submissionId ? {
        ...item,
        ...result.model,
        downloadId: updatedDownloadId,
        previewId: updatedPreviewId,
        downloadUrl: updatedDownloadId ? `/api/google-drive/file/${encodeURIComponent(updatedDownloadId)}?download=1` : null,
        previewUrl: updatedPreviewId ? `/api/google-drive/file/${encodeURIComponent(updatedPreviewId)}` : null,
      } : item));
      setEditingModelId(null);
      setModelActionMessage("Model details saved.");
      if (replacementBlendRef.current) replacementBlendRef.current.value = "";
      if (replacementPreviewRef.current) replacementPreviewRef.current.value = "";
    } catch (reason) {
      setModelActionMessage(reason instanceof Error ? reason.message : "Could not update this model.");
    } finally {
      setSavingModelId(null);
    }
  }

  async function removeModel(model: CreatorModel) {
    if (!window.confirm(`Remove “${model.title}” and its files from Poly Nook? This cannot be undone.`)) return;
    setSavingModelId(model.id);
    setModelActionMessage("");
    try {
      const response = await fetch(`/api/profile/models/${encodeURIComponent(model.id)}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not remove this model.");
      if (model.challengeDate) {
        window.location.reload();
        return;
      }
      setCreatorModels((current) => current.filter((item) => item.id !== model.id));
      setTotalModels((count) => Math.max(0, count - 1));
      setModelActionMessage("Model removed from Poly Nook.");
    } catch (reason) {
      setModelActionMessage(reason instanceof Error ? reason.message : "Could not remove this model.");
    } finally {
      setSavingModelId(null);
    }
  }

  return (
    <main className="challenge-page profile-page">
      <section className="profile-content">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR CREATOR PROFILE</div>
        {loading ? <p className="profile-status">Loading your profile…</p> : profile ? <>
          <div className="profile-heading">
            {profile.avatarUrl ? <img className="profile-avatar" src={profile.avatarUrl} alt="" /> : <div className="profile-avatar profile-avatar-fallback">{profile.displayName.slice(0, 1).toUpperCase()}</div>}
            <div><h1>{profile.displayName}</h1><p>@{profile.username} · Discord</p>{profile.joinedAt && <p>Member since {new Date(profile.joinedAt).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</p>}</div>
            <button className="profile-signout" onClick={signOut} disabled={signingOut}>{signingOut ? "Signing out…" : "Sign out"}</button>
          </div>
          <div className="profile-stats">
            <article><span>WEEKLY CHALLENGES</span><strong>{profile.completedWeeks}</strong><p>completed</p></article>
            <article><span>CURRENT STREAK</span><strong>{profile.currentStreak}</strong><p>{profile.currentStreak === 1 ? "week" : "weeks"} in a row</p></article>
            <article><span>MODELS SHARED</span><strong>{modelsLoading ? "—" : totalModels}</strong><p>in the gallery</p></article>
          </div>
          <section className="profile-achievements">
            <div className="eyebrow muted-eyebrow">LITTLE MILESTONES</div>
            <h2>Your <em>achievements.</em></h2>
            <div className="achievement-grid">
              {[
                { name: "First model", detail: "Share your first gallery model", earned: totalModels >= 1, mark: "01" },
                { name: "Challenge maker", detail: "Submit your first weekly entry", earned: profile.submissions.length >= 1, mark: "02" },
                { name: "Four week streak", detail: "Join four challenges in a row", earned: profile.currentStreak >= 4, mark: "04" },
                { name: "Nook regular", detail: "Complete twelve challenge weeks", earned: profile.completedWeeks >= 12, mark: "12" },
              ].map((badge) => <article className={`achievement-card ${badge.earned ? "achievement-earned" : ""}`} key={badge.name}>
                <span className="achievement-mark">{badge.mark}</span><div><h3>{badge.name}</h3><p>{badge.detail}</p><span className="achievement-state">{badge.earned ? "UNLOCKED" : "IN PROGRESS"}</span></div>
              </article>)}
            </div>
          </section>
          <section className="profile-models">
            <div className="eyebrow muted-eyebrow">YOUR GALLERY WORK</div>
            <h2>Models <em>you shared.</em></h2>
            {modelsLoading ? <p className="challenge-empty-note">Loading your published models...</p> : creatorModels.length === 0 ? <p className="challenge-empty-note">Your Discord-attributed gallery models will appear here when you share them while signed in.</p> : <div className="profile-model-grid">
              {creatorModels.map((model) => <article className="profile-model-card" key={model.id}>
                <div className="profile-model-preview">{model.previewUrl ? <ModelViewer className="model-viewer" src={model.previewUrl} alt={`3D preview of ${model.title}`} camera-controls auto-rotate loading="lazy" shadow-intensity="0.8" /> : <span>{model.category}</span>}</div>
                <div className="profile-model-info"><span className="card-category">{model.category}</span><h3>{model.title}</h3><p>{model.fileSize || "Blender project"}</p>{model.downloadUrl && <a className="model-download-button" href={model.downloadUrl}>Download .blend <span>↓</span></a>}
                  {editingModelId === model.id ? <form className="profile-model-edit" onSubmit={(event) => { event.preventDefault(); void saveModel(model.id); }}>
                    <label>Title<input value={modelDraft.title} maxLength={100} required onChange={(event) => setModelDraft((draft) => ({ ...draft, title: event.target.value }))} /></label>
                    <label>Category<select value={modelDraft.category} onChange={(event) => setModelDraft((draft) => ({ ...draft, category: event.target.value }))}><option>Objects</option><option>Characters</option><option>Scenes</option><option>Other</option></select></label>
                    <label>Description<textarea value={modelDraft.description} maxLength={500} rows={3} onChange={(event) => setModelDraft((draft) => ({ ...draft, description: event.target.value }))} /></label>
                    <label>Replace Blender project (optional)<input ref={replacementBlendRef} type="file" accept=".blend" /></label>
                    <label>Replace or add preview (optional)<input ref={replacementPreviewRef} type="file" multiple accept=".glb,.gltf,.bin,.png,.jpg,.jpeg,.webp" /><small>For .gltf, select its .bin and texture files too.</small></label>
                    <div className="profile-model-manage"><button type="submit" disabled={savingModelId === model.id}>{savingModelId === model.id ? "Saving..." : "Save"}</button><button type="button" onClick={() => setEditingModelId(null)}>Cancel</button></div>
                  </form> : <div className="profile-model-manage"><button type="button" onClick={() => editModel(model)}>Edit details</button><button type="button" className="profile-model-remove" disabled={savingModelId === model.id} onClick={() => void removeModel(model)}>{savingModelId === model.id ? "Removing..." : "Remove"}</button></div>}
                </div>
              </article>)}
            </div>}
            {modelActionMessage && <p className="profile-model-action-message" aria-live="polite">{modelActionMessage}</p>}
          </section>
          <section className="profile-builds">
            <div className="eyebrow muted-eyebrow">YOUR COMMUNITY BUILDS</div>
            <h2>Challenge <em>history.</em></h2>
            {profile.submissions.length === 0 ? <p className="challenge-empty-note">Your challenge submissions will appear here.</p> : <div className="challenge-submission-list">
              {profile.submissions.map((submission) => (
                <article className="challenge-submission" key={submission.id}>
                  <div><span className="card-category">{submission.category}</span><h3>{submission.title}</h3><p>{submission.challengeTitle} · week of {new Date(`${submission.challengeDate}T12:00:00+08:00`).toLocaleDateString(undefined, { timeZone: "Asia/Manila", month: "long", day: "numeric", year: "numeric" })}</p>{submission.description && <p className="challenge-submission-description">{submission.description}</p>}</div>
                  <div className="challenge-submission-actions">{submission.previewFileId && <a href={`/api/google-drive/file/${encodeURIComponent(submission.previewFileId)}`} target="_blank" rel="noreferrer">Preview GLB</a>}<a className="model-download-button" href={`/api/google-drive/file/${encodeURIComponent(submission.sourceFileId)}?download=1`}>Download .blend <span>↓</span></a></div>
                </article>
              ))}
            </div>}
          </section>
        </> : <div className="profile-signed-out"><h1>Your nook,<br /><em>your work.</em></h1><p>{error || "Sign in with Discord to track your challenge submissions and streak."}</p><a className="share-button" href="/api/auth/discord">Continue with Discord <span>↗</span></a></div>}
      </section>
    </main>
  );
}

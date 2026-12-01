"use client";

import { FormEvent, useEffect, useState } from "react";
import { convertGltfToGlb } from "@/lib/gltf-to-glb";

type UploadResult = { id: string };
type SignedInUser = { discordId: string; username: string; displayName: string; avatarUrl: string | null };

export default function SubmitPage() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [challengeDate, setChallengeDate] = useState("");
  const [discordUser, setDiscordUser] = useState<SignedInUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [creatorName, setCreatorName] = useState("");

  useEffect(() => {
    const requestedChallenge = new URLSearchParams(window.location.search).get("challengeDate") ?? "";
    setChallengeDate(requestedChallenge);
    fetch("/api/auth/session", { cache: "no-store" })
      .then((response) => response.json())
      .then((result) => {
        if (result.user) {
          setDiscordUser(result.user);
          setCreatorName(result.user.displayName);
        }
      })
      .catch(() => undefined)
      .finally(() => setAuthLoading(false));
  }, []);

  async function uploadFile(file: File, form: FormData, submissionId: string, role: "source" | "preview", challengeDate: string | null): Promise<UploadResult> {
    const sessionResponse = await fetch("/api/google-drive/upload-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        submissionCode: form.get("submissionCode"),
        filename: file.name,
        size: file.size,
        title: form.get("title"),
        creator: form.get("creator"),
        category: form.get("category"),
        description: form.get("description"),
        submissionId,
        role,
        ...(challengeDate ? { challengeDate } : {}),
      }),
    });
    const session = await sessionResponse.json();
    if (!sessionResponse.ok) throw new Error(session.error ?? "Could not start the upload.");

    const chunkSize = 4 * 1024 * 1024;
    let uploaded: UploadResult | undefined;
    for (let start = 0; start < file.size; start += chunkSize) {
      const end = Math.min(start + chunkSize, file.size);
      const chunkResponse = await fetch("/api/google-drive/upload-chunk", {
        method: "PUT",
        headers: {
          "Content-Type": "application/octet-stream",
          "Content-Range": `bytes ${start}-${end - 1}/${file.size}`,
          "X-Poly-Nook-Upload-Url": session.uploadUrl,
          "X-Poly-Nook-Submission-Code": String(form.get("submissionCode") ?? ""),
        },
        body: file.slice(start, end),
      });
      const chunkResult: { complete?: boolean; id?: string; error?: string } = await chunkResponse.json().catch(() => ({}));
      if (!chunkResponse.ok) throw new Error(chunkResult.error ?? "Drive could not finish this file upload. Try again.");
      if (chunkResult.complete && chunkResult.id) uploaded = { id: chunkResult.id };
    }
    if (!uploaded) throw new Error("Drive did not confirm that the file finished uploading. Please try again.");

    const publishResponse = await fetch("/api/google-drive/publish-file", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ submissionCode: form.get("submissionCode"), fileId: uploaded.id }),
    });
    const published = await publishResponse.json();
    if (!publishResponse.ok) throw new Error(published.error ?? "The file uploaded, but could not be published.");
    return uploaded;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const source = form.get("sourceFile");
    const previewFiles = form.getAll("previewFiles").filter((value): value is File => value instanceof File && value.size > 0);
    if (!(source instanceof File) || source.size === 0) return setMessage("Choose a .blend file to submit.");
    if (!source.name.toLowerCase().endsWith(".blend")) return setMessage("The downloadable file must end in .blend.");
    if (source.size > 1024 * 1024 * 1024) return setMessage("The .blend file must be smaller than 1 GB.");
    const previewModels = previewFiles.filter((file) => /\.(glb|gltf)$/i.test(file.name));
    if (previewFiles.length > 0 && previewModels.length === 0) return setMessage("Choose a .glb preview, or a .gltf together with its resource files.");
    if (previewModels.length > 1) return setMessage("Choose only one .glb or .gltf preview model.");
    if (previewFiles.some((file) => file.size > 1024 * 1024 * 1024) || previewFiles.reduce((total, file) => total + file.size, 0) > 1024 * 1024 * 1024) return setMessage("The preview and its resource files must total less than 1 GB.");
    const previewSource = previewModels[0];
    const previewResources = previewFiles.filter((file) => file !== previewSource);
    if (previewSource?.name.toLowerCase().endsWith(".glb") && previewResources.length > 0) return setMessage("For a .glb preview, select only the .glb file.");

    setBusy(true);
    setMessage("Uploading your Blender file to Poly Nook Drive… keep this page open.");
    const submissionId = crypto.randomUUID();
    try {
      let previewToUpload: File | null = null;
      if (previewSource) {
        if (previewSource.name.toLowerCase().endsWith(".gltf")) {
          setMessage("Converting your .gltf preview in this browser...");
          previewToUpload = await convertGltfToGlb(previewSource, previewResources);
          if (previewToUpload.size > 1024 * 1024 * 1024) throw new Error("The converted .glb preview is larger than 1 GB.");
        } else {
          previewToUpload = previewSource;
        }
      }
      const sourceUpload = await uploadFile(source, form, submissionId, "source", challengeDate);
      let previewFileId = "";
      if (previewToUpload) {
        setMessage("Blender file uploaded. Uploading the GLB preview…");
        const previewUpload = await uploadFile(previewToUpload, form, submissionId, "preview", challengeDate);
        previewFileId = previewUpload.id;
      }
      if (challengeDate) {
        setMessage("Files uploaded. Adding your model to this week’s challenge…");
        const challengeResponse = await fetch(`/api/challenges/${encodeURIComponent(challengeDate)}/submissions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            challengeDate,
            submissionCode: form.get("submissionCode"),
            submissionId,
            title: form.get("title"),
            creator: form.get("creator"),
            category: form.get("category"),
            description: form.get("description"),
            sourceFileId: sourceUpload.id,
            previewFileId,
          }),
        });
        const result = await challengeResponse.json();
        if (!challengeResponse.ok) throw new Error(result.error ?? "The model uploaded, but could not be added to the challenge.");
      }
      setMessage(challengeDate ? "Your model is uploaded and entered in this week’s challenge. Thank you for sharing!" : "Your model is uploaded and published in the gallery. Thank you for sharing!");
      formElement.reset();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The upload failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="submit-page">
      <section className="submit-wrap">
        <div className="eyebrow"><span className="eyebrow-dot" /> SHARE YOUR WORK</div>
        <h1>Give your model<br />a little <em>nook.</em></h1>
        <p className="submit-intro">Add a .blend download and an optional .glb or .gltf preview. glTF files are converted into a single GLB in your browser before upload.</p>
        {challengeDate && !authLoading && !discordUser && <div className="challenge-signin-panel"><p>Sign in with Discord to enter this week’s challenge. Your Discord profile will be attached to your submission.</p><a className="share-button" href={`/api/auth/discord?returnTo=${encodeURIComponent(`/submit?challengeDate=${challengeDate}`)}`}>Sign in with Discord <span>↗</span></a></div>}
        {!challengeDate && authLoading && <p className="challenge-signed-in">Checking your Discord sign-in...</p>}
        {!challengeDate && !authLoading && discordUser && <div className="challenge-signed-in creator-identity"><img src={discordUser.avatarUrl ?? ""} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} /><span>Sharing as <strong>{discordUser.displayName}</strong> via Discord</span></div>}
        {!challengeDate && !authLoading && !discordUser && <div className="guest-creator-note"><p><strong>Submitting as a guest?</strong> Your model will be credited to the name you enter, but it will not be linked to a Discord profile. You will not be able to edit or remove it later from Poly Nook.</p><span><a href={`/api/auth/discord?returnTo=${encodeURIComponent("/submit")}`}>Sign in with Discord</a> to link this model to your profile and manage it later.</span></div>}
        {challengeDate && discordUser && <div className="challenge-signed-in creator-identity"><img src={discordUser.avatarUrl ?? ""} alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} /><span>Challenge entry will be published under <strong>{discordUser.displayName}</strong>.</span></div>}
        <form className="submission-form" onSubmit={handleSubmit}>
          <label>Model title<input name="title" maxLength={100} required placeholder="e.g. Little greenhouse" /></label>
          <div className="submit-row">
            <label>{discordUser ? "Discord creator" : "Your name"}<input name="creator" maxLength={80} required value={creatorName} readOnly={Boolean(discordUser)} onChange={(event) => setCreatorName(event.target.value)} placeholder={challengeDate ? "Sign in with Discord to fill this in" : "Name or handle"} /></label>
            <label>Category<select name="category" defaultValue="Objects"><option>Objects</option><option>Characters</option><option>Scenes</option><option>Other</option></select></label>
          </div>
          <label>About this model <span className="optional">OPTIONAL</span><textarea name="description" maxLength={500} rows={3} placeholder="A few words about how you made it…" /></label>
          <label className="file-picker">Blender project <span className="required-note">REQUIRED · .BLEND · UP TO 1 GB</span><input name="sourceFile" type="file" accept=".blend" required /></label>
          <label className="file-picker">Web preview <span className="optional">OPTIONAL · .GLB OR .GLTF · UP TO 1 GB TOTAL</span><input name="previewFiles" type="file" multiple accept=".glb,.gltf,.bin,.png,.jpg,.jpeg,.webp" /><small>Select one .glb, or select a .gltf and all files it references (such as .bin and textures) together.</small></label>
          <label>Friend invite code<input name="submissionCode" type="password" autoComplete="off" required placeholder="Ask the Poly Nook host" /></label>
          <button className="submission-submit" type="submit" disabled={busy || authLoading || Boolean(challengeDate && !discordUser)}>{busy ? "Uploading…" : "Upload and publish"}<span>↗</span></button>
          <p className="submission-status" aria-live="polite">{message}</p>
          <p className="submission-footnote">Submissions publish automatically. The gallery is visible to anyone with the site link.</p>
        </form>
      </section>
    </main>
  );
}

"use client";

import { useEffect, useState } from "react";

type ProfileData = {
  discordId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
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

  useEffect(() => {
    fetch("/api/profile", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load your profile.");
        return result;
      })
      .then((result) => setProfile(result.profile))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load your profile."))
      .finally(() => setLoading(false));
  }, []);

  async function signOut() {
    setSigningOut(true);
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/");
  }

  return (
    <main className="challenge-page profile-page">
      <header className="topbar submit-topbar">
        <a className="brand" href="/" aria-label="Poly Nook home"><span className="brand-mark">p</span>poly nook<span className="brand-period">.</span></a>
        <a className="submit-back" href="/">Back to gallery <span aria-hidden="true">↗</span></a>
      </header>
      <section className="profile-content">
        <div className="eyebrow"><span className="eyebrow-dot" /> YOUR CREATOR PROFILE</div>
        {loading ? <p className="profile-status">Loading your profile…</p> : profile ? <>
          <div className="profile-heading">
            {profile.avatarUrl ? <img className="profile-avatar" src={profile.avatarUrl} alt="" /> : <div className="profile-avatar profile-avatar-fallback">{profile.displayName.slice(0, 1).toUpperCase()}</div>}
            <div><h1>{profile.displayName}</h1><p>@{profile.username} · Discord</p></div>
            <button className="profile-signout" onClick={signOut} disabled={signingOut}>{signingOut ? "Signing out…" : "Sign out"}</button>
          </div>
          <div className="profile-stats">
            <article><span>WEEKLY CHALLENGES</span><strong>{profile.completedWeeks}</strong><p>completed</p></article>
            <article><span>CURRENT STREAK</span><strong>{profile.currentStreak}</strong><p>{profile.currentStreak === 1 ? "week" : "weeks"} in a row</p></article>
          </div>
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

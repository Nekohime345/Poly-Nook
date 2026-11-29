"use client";

import { useEffect, useState } from "react";

type Submission = {
  id: string;
  title: string;
  creator: string;
  category: string;
  description?: string;
  sourceFileId: string;
  previewFileId?: string;
};

type ArchivedChallenge = {
  challengeDate: string;
  title: string;
  prompt: string;
  rules: string[];
  inspiration?: string;
  submissions: Submission[];
};

function weekLabel(date: string) {
  return new Date(`${date}T12:00:00+08:00`).toLocaleDateString(undefined, {
    timeZone: "Asia/Manila",
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export default function ChallengesArchivePage() {
  const [challenges, setChallenges] = useState<ArchivedChallenge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/challenges/archive", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load the archive.");
        return result;
      })
      .then((result) => {
        if (active) setChallenges(Array.isArray(result.challenges) ? result.challenges : []);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Could not load the archive.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <main className="challenge-page archive-page">
      <header className="topbar submit-topbar">
        <a className="brand" href="/" aria-label="Poly Nook home"><span className="brand-mark">p</span>poly nook<span className="brand-period">.</span></a>
        <a className="submit-back" href="/challenge">Current challenge <span aria-hidden="true">↗</span></a>
      </header>
      <section className="archive-content">
        <div className="eyebrow"><span className="eyebrow-dot" /> THE CHALLENGE SHELF</div>
        <h1>Past weeks,<br /><em>made real.</em></h1>
        <p className="archive-intro">Look back at old prompts and the models your friends made for them.</p>

        {loading ? <p className="archive-state">Gathering past challenges…</p> : error ? <p className="archive-state archive-error">{error}</p> : challenges.length === 0 ? (
          <div className="archive-state archive-empty"><h2>The shelf is <em>still empty.</em></h2><p>Finished weekly challenges and their community builds will appear here.</p></div>
        ) : <div className="archive-list">
          {challenges.map((challenge) => (
            <article className="archive-week" key={challenge.challengeDate}>
              <div className="eyebrow muted-eyebrow">WEEK OF <span>—</span> {weekLabel(challenge.challengeDate)}</div>
              <h2>{challenge.title}</h2>
              <div className="archive-prompt"><p>{challenge.prompt}</p>{challenge.inspiration && <p className="challenge-inspiration">{challenge.inspiration}</p>}</div>
              {challenge.rules.length > 0 && <ul className="archive-rules">{challenge.rules.map((rule, index) => <li key={`${index}-${rule}`}>{rule}</li>)}</ul>}
              <details className="archive-builds">
                <summary>{challenge.submissions.length} {challenge.submissions.length === 1 ? "community build" : "community builds"}</summary>
                {challenge.submissions.length === 0 ? <p className="challenge-empty-note">No models were submitted for this week.</p> : <div className="archive-build-list">
                  {challenge.submissions.map((submission) => (
                    <article className="archive-build" key={submission.id}>
                      <div><span className="card-category">{submission.category}</span><h3>{submission.title}</h3><p>by {submission.creator}</p>{submission.description && <p className="archive-build-description">{submission.description}</p>}</div>
                      <div className="challenge-submission-actions">
                        {submission.previewFileId && <a href={`/api/google-drive/file/${encodeURIComponent(submission.previewFileId)}`} target="_blank" rel="noreferrer">Preview GLB</a>}
                        <a className="model-download-button" href={`/api/google-drive/file/${encodeURIComponent(submission.sourceFileId)}?download=1`}>Download .blend <span>↓</span></a>
                      </div>
                    </article>
                  ))}
                </div>}
              </details>
            </article>
          ))}
        </div>}
      </section>
    </main>
  );
}

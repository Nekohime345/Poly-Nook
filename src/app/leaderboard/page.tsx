"use client";

import { useEffect, useState } from "react";

type LeaderboardEntry = {
  discordId: string;
  displayName: string;
  username: string;
  avatarUrl: string | null;
  completedWeeks: number;
  currentStreak: number;
  rank: number;
};

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/leaderboard", { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load the leaderboard.");
        return result;
      })
      .then((result) => setEntries(result.entries))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load the leaderboard."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <main className="challenge-page profile-page leaderboard-page">
      <header className="topbar submit-topbar">
        <a className="brand" href="/" aria-label="Poly Nook home"><span className="brand-mark">p</span>poly nook<span className="brand-period">.</span></a>
        <a className="submit-back" href="/profile">Your profile <span aria-hidden="true">↗</span></a>
      </header>
      <section className="profile-content leaderboard-content">
        <div className="eyebrow"><span className="eyebrow-dot" /> THE COMMUNITY</div>
        <h1 className="leaderboard-title">Creators <em>in a row.</em></h1>
        <p className="leaderboard-intro">A little friendly competition. Ranked by challenge weeks completed, with current streak breaking ties.</p>
        {loading ? <p className="profile-status">Loading the leaderboard…</p> : error ? <p className="profile-status">{error}</p> : entries.length === 0 ? <div className="leaderboard-empty"><h2>The board is waiting.</h2><p>Finish a weekly Blender challenge to claim the first spot.</p></div> : (
          <div className="leaderboard-list">
            {entries.map((entry) => (
              <article className={`leaderboard-entry ${entry.rank <= 3 ? `leaderboard-entry-top leaderboard-rank-${entry.rank}` : ""}`} key={entry.discordId}>
                <span className="leaderboard-rank">{String(entry.rank).padStart(2, "0")}</span>
                {entry.avatarUrl ? <img className="leaderboard-avatar" src={entry.avatarUrl} alt="" /> : <div className="leaderboard-avatar leaderboard-avatar-fallback">{entry.displayName.slice(0, 1).toUpperCase()}</div>}
                <div className="leaderboard-creator"><h2>{entry.displayName}</h2><p>@{entry.username}</p></div>
                <div className="leaderboard-stat"><strong>{entry.completedWeeks}</strong><span>{entry.completedWeeks === 1 ? "WEEK" : "WEEKS"}</span></div>
                <div className="leaderboard-stat leaderboard-streak"><strong>{entry.currentStreak}</strong><span>WEEK STREAK</span></div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

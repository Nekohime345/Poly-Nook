"use client";

import { useState } from "react";

const links = [
  { href: "/#gallery", label: "Explore" },
  { href: "/challenge", label: "Weekly challenge" },
  { href: "/challenges", label: "Past challenges" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/profile", label: "Profile" },
];

export default function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <>
      <header className="site-header topbar">
        <a className="brand" href="/" aria-label="Poly Nook home"><span className="brand-mark">p</span>poly nook<span className="brand-period">.</span></a>
        <nav className="site-nav" aria-label="Main navigation">
          {links.map((link) => <a href={link.href} key={link.href}>{link.label}</a>)}
        </nav>
        <a className="submit-button site-cta" href="/submit">Share a model <span aria-hidden="true">↗</span></a>
        <button className="mobile-menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="mobile-site-nav" aria-label={menuOpen ? "Close navigation" : "Open navigation"} onClick={() => setMenuOpen((open) => !open)}>
          <span /><span /><span />
        </button>
      </header>
      {menuOpen && <nav className="mobile-site-nav" id="mobile-site-nav" aria-label="Mobile navigation">
        {links.map((link) => <a href={link.href} key={link.href} onClick={() => setMenuOpen(false)}>{link.label}</a>)}
        <a className="mobile-site-submit" href="/submit" onClick={() => setMenuOpen(false)}>Share a model <span aria-hidden="true">↗</span></a>
      </nav>}
    </>
  );
}

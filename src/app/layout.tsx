import type { Metadata } from "next";
import Script from "next/script";
import SiteHeader from "@/components/site-header";
import "./globals.css";

export const metadata: Metadata = {
  title: "Poly Nook - a little world of 3D things",
  description: "Find, preview, and download thoughtful 3D models made by artists.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <SiteHeader />
        {children}
        <Script type="module" src="https://ajax.googleapis.com/ajax/libs/model-viewer/4.4.0/model-viewer.min.js" strategy="afterInteractive" />
      </body>
    </html>
  );
}

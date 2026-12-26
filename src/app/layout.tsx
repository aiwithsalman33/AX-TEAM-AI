import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { THEME_COOKIE, toTheme } from "@/lib/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Ax team", template: "%s · Ax team" },
  description: "Projects, tasks, attendance and leave",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Reading these also makes every page carry a fresh security nonce.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const theme = toTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" className={theme === "dark" ? "dark" : undefined} suppressHydrationWarning>
      <body className="bg-background font-sans antialiased">
        {/* Before the first paint, so a dark device does not flash white. */}
        {theme === "system" && <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: 'matchMedia("(prefers-color-scheme: dark)").matches&&document.documentElement.classList.add("dark")' }} />}
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}

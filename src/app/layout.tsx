import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Team management", template: "%s · Team management" },
  description: "Tasks, attendance and leave",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // every page carries a fresh security nonce
  return (
    <html lang="en">
      <body className="bg-muted/40 font-sans antialiased">
        {children}
        <Toaster position="top-center" />
      </body>
    </html>
  );
}

import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata, Viewport } from "next";
import { Open_Sans } from "next/font/google";
import { Suspense } from "react";
import { AuthButtons } from "@/components/layout/auth-buttons";
import { SiteHeader } from "@/components/layout/site-header";
import { ThemeProvider } from "@/components/layout/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const openSans = Open_Sans({ variable: "--font-open-sans", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Pin2Action — Pin it. Tag them. Get it fixed.", template: "%s · Pin2Action" },
  description:
    "Report Bengaluru civic issues — potholes, garbage, open drains, broken streetlights — in under 30 seconds. We tag the right authority on X.",
  applicationName: "Pin2Action",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${openSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <ClerkProvider>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
            <TooltipProvider>
              <SiteHeader
                authSlot={
                  <Suspense fallback={<div className="size-8" />}>
                    <AuthButtons />
                  </Suspense>
                }
              />
              <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">{children}</main>
              <footer className="text-muted-foreground border-t py-6 text-center text-sm">
                <p>Pin2Action · Pin it. Tag them. Get it fixed. · Live in Bengaluru</p>
                <p className="mt-1 text-xs">
                  Ward boundaries ©{" "}
                  <a
                    className="underline"
                    href="https://www.openstreetmap.org/copyright"
                    target="_blank"
                    rel="noreferrer"
                  >
                    OpenStreetMap contributors
                  </a>
                </p>
              </footer>
              <Toaster richColors position="top-center" />
            </TooltipProvider>
          </ThemeProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}

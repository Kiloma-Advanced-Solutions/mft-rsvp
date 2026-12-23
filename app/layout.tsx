import type { Metadata } from "next";

import { ToastProvider } from "@/components/ui";
import { withBasePath } from "@/lib/basePath";
import { APP_LABELS } from "@/lib/labels";

import { FONT_VARIABLES } from "./fonts/fonts";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: APP_LABELS.documentTitle,
    template: APP_LABELS.documentTitleTemplate,
  },
  description: APP_LABELS.documentDescription,
  // Named here, and kept in `public/`, because the link Next.js writes for an
  // `app/favicon.ico` never carries the public prefix (`lib/basePath.ts`).
  icons: { icon: withBasePath("/favicon.ico") },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    /*
      Direction is set once, here. Every layout below is flexbox or grid with
      logical spacing, so `dir` alone mirrors the app -- no component decides
      its own direction, and nothing is flipped by hand.
    */
    <html lang="he" dir="rtl" className={FONT_VARIABLES}>
      <body>
        {/*
          ToastProvider is a Client Component, but `children` is rendered on the
          server and handed to it as a prop — so wrapping the whole app here
          does not turn any page into a client component. The board's frame,
          AppShell, is in app/(board)/layout.tsx: it needs a session, and the
          pages that render without one must not sit inside it.
        */}
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}

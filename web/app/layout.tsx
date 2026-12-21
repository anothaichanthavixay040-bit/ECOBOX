import type { Metadata } from "next";
import { Big_Shoulders_Stencil, Noto_Sans_Lao_Looped } from "next/font/google";
import "./globals.css";

// next/font downloads at build time and serves the files itself: still works if the venue is offline.
// Next has no metrics for this face, so it can't build a size-matched fallback; name condensed system faces instead.
const stencil = Big_Shoulders_Stencil({
  subsets: ["latin"], variable: "--font-stencil",
  adjustFontFallback: false, fallback: ["Impact", "Arial Narrow", "sans-serif"],
});
const lao = Noto_Sans_Lao_Looped({ subsets: ["lao", "latin"], variable: "--font-text" });

export const metadata: Metadata = {
  title: "ECOBOX",
  description: "Smart packaging collection station",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="lo" className={`${stencil.variable} ${lao.variable}`}>
      <body>{children}</body>
    </html>
  );
}

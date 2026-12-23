import type { Metadata } from "next";
import { Noto_Sans_Lao_Looped } from "next/font/google";
import "./globals.css";
import "leaflet/dist/leaflet.css";

const laoFallback = Noto_Sans_Lao_Looped({
  subsets: ["lao", "latin"],
  variable: "--font-lao-fallback",
});

export const metadata: Metadata = {
  title: "ECOBOX",
  description: "Smart packaging collection station",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="lo" className={laoFallback.variable}>
      <body>{children}</body>
    </html>
  );
}

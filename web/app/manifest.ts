import type { MetadataRoute } from "next";

// Installable staff app (PWA): opens straight on the dashboard, gets push alerts from the API.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ECOBOX Staff",
    short_name: "ECOBOX",
    description: "Station status and alerts for ECOBOX staff",
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#2a2622",
    theme_color: "#2a2622",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

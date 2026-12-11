import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "APEX Mentor",
    short_name: "APEX",
    description: "Executive command center and AI voice mentor for Step 1, Pediatrics, body, Spanish and CV goals.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#07070a",
    theme_color: "#07070a",
    categories: ["productivity", "education", "health"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Call Mentor", short_name: "Mentor", url: "/mentor", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Daily check-in", short_name: "Check-in", url: "/#checkin", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "Weekly audit", short_name: "Audit", url: "/audit", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}

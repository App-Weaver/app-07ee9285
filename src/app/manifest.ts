import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "House Rules Poker",
    short_name: "House Rules",
    description:
      "Dealer's-choice No-Limit poker with 15 playable variants, up to 5 customizable CPUs, daily seeded tables, and private 6-player human-only rooms.",
    start_url: "/",
    display: "standalone",
    background_color: "#06241B",
    theme_color: "#0B3B2C",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
  };
}

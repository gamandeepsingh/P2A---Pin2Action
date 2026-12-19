import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

/** Public, stable pages only (report pages are citizen content and stay out of the sitemap). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/map`, changeFrequency: "hourly", priority: 0.8 },
  ];
}

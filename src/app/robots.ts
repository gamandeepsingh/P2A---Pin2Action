import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/site-url";

// The admin console is deliberately NOT mentioned here: listing it would reveal it.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/my-reports"] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}

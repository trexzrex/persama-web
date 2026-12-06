import type { MetadataRoute } from "next";

import { ALAMAT_SITUS } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/admin", "/admin/", "/api/"],
      },
    ],
    sitemap: `${ALAMAT_SITUS}/sitemap.xml`,
    host: ALAMAT_SITUS,
  };
}

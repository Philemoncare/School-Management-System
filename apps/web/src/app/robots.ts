import type { MetadataRoute } from "next";
import { getSiteUrl } from "../lib/site-url";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: {
      userAgent: "*",
      allow: ["/"],
      disallow: [
        "/api/",
        "/dashboard/",
        "/student/",
        "/teacher/",
        "/parent/",
        "/accountant/",
        "/librarian/",
        "/receptionist/",
        "/staff/",
        "/settings/",
        "/profile/",
        "/search/",
        "/super-admin/",
        "/communications/",
        "/inventory/",
        "/procurement/",
        "/health/",
        "/assets/",
        "/onboarding",
        "/select-school",
        "/verify-email",
        "/reset-password",
        "/invite/",
        "/verify/",
        "/performance/",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}

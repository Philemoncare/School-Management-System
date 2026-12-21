import "./globals.css";
import { AuthProvider } from "../context/auth-context";
import { getSiteUrl } from "../lib/site-url";

const siteUrl = getSiteUrl();
const title = "SchooMA - School Operations";
const description =
  "SchooMA is a school operating system for admissions, academics, fees, communication and daily operations.";

export const metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "SchooMA",
  title,
  description,
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: "SchooMA",
    title,
    description,
    url: "/",
  },
  twitter: {
    card: "summary",
    title,
    description,
  },
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F8F6F0",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="bg-background text-foreground antialiased font-sans">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}

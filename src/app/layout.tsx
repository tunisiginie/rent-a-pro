import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { SiteHeader } from "@/components/site-header";

const inter = Inter({ variable: "--font-sans", subsets: ["latin"] });
const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

const TAGLINE = "Expert advice in 5 minutes or less.";

export const metadata: Metadata = {
  metadataBase: new URL("https://rentapro.dev"),
  title: "Rent a Pro",
  description: TAGLINE,
  openGraph: {
    title: "Rent a Pro",
    description: TAGLINE,
    url: "https://rentapro.dev",
    siteName: "Rent a Pro",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "Rent a Pro", description: TAGLINE },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <Toaster position="top-center" richColors />
      </body>
    </html>
  );
}

import "@fontsource-variable/manrope";
import "@fontsource-variable/playfair-display";
import type { Metadata, Viewport } from "next";
import { getLocale } from "@/lib/locale";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#faf9f6",
};

export const metadata: Metadata = {
  title: { default: "", template: "%s" },
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={await getLocale()}>
      <body>{children}</body>
    </html>
  );
}

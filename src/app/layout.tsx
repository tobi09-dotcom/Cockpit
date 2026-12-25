import type { Metadata, Viewport } from "next";
import { ToastProvider } from "@/components/ToastProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Van Rysel D100 Cockpit",
  description:
    "Dynamisches Web-Bluetooth-Cockpit für den Van Rysel D100 Smart Trainer mit Live-Telemetrie, ERG-Steuerung, Analyse und TCX/JSON-Export.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "D100 Cockpit",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#0a0a0c",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="de">
      <body>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}

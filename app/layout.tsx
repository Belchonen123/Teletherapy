import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppProviders } from "./app-providers";
import { AppNav } from "@/components/app-nav";
import { SiteChatbotGate } from "@/components/site/site-chatbot-gate";
import { PatientContextIndicator } from "@/components/patient-context-indicator";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Teletherapy | Medicaid Therapy Clinic Growth Platform",
    template: "%s | Teletherapy",
  },
  description:
    "AI-powered telehealth operations for Medicaid therapy clinics that want more patients with less administrative work.",
  keywords: [
    "Medicaid therapy clinic software",
    "teletherapy platform",
    "AI therapy notes",
    "behavioral health billing automation",
    "therapy intake automation",
  ],
  openGraph: {
    title: "Teletherapy for Medicaid therapy clinics",
    description:
      "Grow patient access, automate intake, prepare notes, and reduce admin drag with a calm clinical operating system.",
    type: "website",
    siteName: "Teletherapy",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Teletherapy for Medicaid therapy clinics",
    description:
      "More patients, less admin, built for behavioral health teams that accept Medicaid.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body className="antialiased">
        <AppProviders>
          <AppNav />
          <PatientContextIndicator />
          {children}
          <SiteChatbotGate />
        </AppProviders>
      </body>
    </html>
  );
}

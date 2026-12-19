import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import SeletorMenuMotor from "@/app/components/SeletorMenuMotor";
import { ThemeController } from "@/app/components/ThemeSelector";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Quality Consultoria",
  description: "Sistema de gestão de auditorias de qualidade.",
  applicationName: "Quality Consultoria",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: "/IconeSite.png",
    shortcut: "/IconeSite.png",
    apple: "/IconeSite.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: `(function(){var t;try{t=localStorage.getItem("quality-theme")}catch(e){}var r=document.documentElement;t=t==="light"||t==="dark"?t:"system";var d=t==="system"?(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):t;r.dataset.themePreference=t;r.dataset.theme=d;r.style.colorScheme=d;})();` }} />
        <ThemeController />
        <SeletorMenuMotor />

        <main className="flex-1">
          {children}
        </main>
      </body>
    </html>
  );
}
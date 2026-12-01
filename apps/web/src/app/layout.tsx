import type { Metadata, Viewport } from "next";
import "./globals.css";
import "@/erp/erp.css"; // sign-in, invite and desktop-auth styles, scoped to .legacy-root
import { Inter, JetBrains_Mono } from "next/font/google";
import { Providers } from "./providers";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains", display: "swap" });

export const metadata: Metadata = {
  title: "Smarty ERP",
  description: "Smarty ERP: multi-company accounting and ERP workspace",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#4f46e5", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `try {
          const theme = localStorage.getItem("crossy-theme");
          document.documentElement.classList.toggle("dark", theme === "dark" ||
            (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches));
        } catch {}` }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

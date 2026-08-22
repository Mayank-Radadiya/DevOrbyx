import type { ReactNode } from "react";
import "./globals.css";
import { Geist, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import { cn } from "@/lib/utils";
import Provider from "@/provider/provider";
import { CommandMenu } from "@/components/layout/command-menu";

const geist = Geist({ subsets: ["latin"], variable: "--font-sans" });
const instrumentSerif = Instrument_Serif({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  variable: "--font-serif",
});
const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={cn(
        "dark",
        "font-sans",
        geist.variable,
        instrumentSerif.variable,
        jetbrainsMono.variable
      )}
      suppressHydrationWarning
    >
      <body className="antialiased min-h-screen bg-background text-foreground">
        <Provider>
          <CommandMenu />
          <main>{children}</main>
        </Provider>
      </body>
    </html>
  );
}

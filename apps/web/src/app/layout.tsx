import type { Metadata } from "next";
import { getCategories } from "@/lib/marketplace-api";
import { StorefrontFooter, StorefrontHeader } from "./components/StorefrontShell";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Spacimore",
    template: "%s | Spacimore",
  },
  description: "Shop products from trusted Nigerian vendors on Spacimore.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  let categories: Array<{ name: string; slug: string }> = [];
  try {
    categories = await getCategories();
  } catch {
    categories = [];
  }

  return (
    <html lang="en">
      <body>
        <StorefrontHeader categories={categories} />
        <div className="storefront-main">{children}</div>
        <StorefrontFooter />
      </body>
    </html>
  );
}

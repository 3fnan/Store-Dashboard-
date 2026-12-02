import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Store analytics",
  description: "Sales, orders, products, customers and returns for the store.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

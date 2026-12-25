import "./globals.css";
import { APP_NAME } from "@/lib/brand";
export const metadata = { title: APP_NAME, description: "Plan, write, approve and publish blog posts" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en"><body>{children}</body></html>);
}

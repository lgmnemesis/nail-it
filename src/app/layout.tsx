import "@fontsource/fraunces/latin-500.css";
import "@fontsource/fraunces/latin-700.css";
import "@fontsource/outfit/latin-400.css";
import "@fontsource/outfit/latin-600.css";
import "./globals.css";
import type { ReactNode } from "react";
import { walletAccount } from "@/domain/accounts";
import { Shell } from "@/components/shell";
import { currentUser } from "@/server/session";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export const metadata = {
  title: { default: "Nail It", template: "%s · Nail It" },
  description: "Stake practice on a deadline. Invite backers. Nail the proof.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const balance = user
    ? await (await getRuntime()).app.ledgerBalance(walletAccount(user.id))
    : null;
  return (
    <html lang="en">
      <body>
        <Shell user={user} balance={balance} />
        <div className="wrap">
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}

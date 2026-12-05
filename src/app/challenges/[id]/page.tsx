import { walletAccount } from "@/domain/accounts";
import { ActivatePanel, InvitePanel, Stage } from "@/components/stage";
import { InviteWall } from "@/components/invite-wall";
import { openChallenge } from "@/server/open";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export default async function ChallengePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opened = await openChallenge(id);
  if (opened.kind === "denied") {
    return <InviteWall id={id} />;
  }
  const runtime = await getRuntime();
  const app = runtime.app;
  const { overview, user } = opened;
  const draft = overview.canEdit ? await app.getChallenge(id) : null;
  const people = await app.listUsers();
  const balance = await app.ledgerBalance(walletAccount(user.id));
  return (
    <div className="stack">
      <Stage
        overview={overview}
        draft={draft}
        people={people}
        balance={balance}
        nowMs={Date.now()}
        allowFiles={runtime.uploads.mode === "local"}
      />
      {overview.canActivate ? <ActivatePanel challengeId={id} /> : null}
      {overview.canEdit ? null : <InvitePanel overview={overview} people={people} />}
    </div>
  );
}

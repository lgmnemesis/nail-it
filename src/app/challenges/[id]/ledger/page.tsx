import { resolutionLabel } from "@/domain/labels";
import { ChallengeNav } from "@/components/challenge-nav";
import { formatUtc } from "@/components/format";
import { InviteWall } from "@/components/invite-wall";
import { StatusPill } from "@/components/status-pill";
import { openChallenge } from "@/server/open";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export default async function LedgerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opened = await openChallenge(id);
  if (opened.kind === "denied") {
    return <InviteWall id={id} />;
  }
  const book = await (await getRuntime()).app.getLedger(id, opened.user.id);
  return (
    <article className="stack">
      <ChallengeNav id={id} owner={opened.overview.viewerIsOwner} />
      <header className="sheet stack">
        <div className="row">
          <h1>Ledger</h1>
          <StatusPill state={book.state} />
        </div>
        <p>{book.title}</p>
        {book.resolution ? <p>{resolutionLabel(book.resolution)}</p> : null}
        <p>
          Escrow {book.escrowBalance} pts. Cause balance {book.causeBalance} pts. Burned{" "}
          {book.burnBalance} pts.
        </p>
        <p className="muted">
          Points are non-cashable. A pass records what {book.causeName} would have received, then
          burns it. A fail does the same for {book.charityName}. Voters and backers do not gain
          points from either outcome.
        </p>
        {book.wouldHave.length === 0 ? (
          <p>Nothing has settled yet. Stake and pledges sit in escrow until a result.</p>
        ) : (
          <ul>
            {book.wouldHave.map((row) => (
              <li key={`${row.beneficiary}-${row.amount}`}>
                {row.beneficiary} would have received {row.amount} pts.
              </li>
            ))}
          </ul>
        )}
      </header>
      <section className="sheet">
        <table className="ledger">
          <thead>
            <tr>
              <th>When</th>
              <th>Account</th>
              <th>Amount</th>
              <th>Memo</th>
            </tr>
          </thead>
          <tbody>
            {book.entries.map((entry) => (
              <tr key={entry.id}>
                <td>{formatUtc(entry.createdAt)}</td>
                <td>{entry.label}</td>
                <td className={entry.amount < 0 ? "amount-neg" : "amount-pos"}>{entry.amount}</td>
                <td>{entry.memo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </article>
  );
}

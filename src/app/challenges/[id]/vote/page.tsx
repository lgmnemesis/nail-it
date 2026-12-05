import { resolutionLabel } from "@/domain/labels";
import { ActionForm } from "@/components/action-form";
import { ChallengeNav } from "@/components/challenge-nav";
import { formatUtc } from "@/components/format";
import { InviteWall } from "@/components/invite-wall";
import { StatusPill } from "@/components/status-pill";
import { voteAction } from "@/server/actions";
import { openChallenge } from "@/server/open";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export default async function VotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opened = await openChallenge(id);
  if (opened.kind === "denied") {
    return <InviteWall id={id} />;
  }
  const view = await (await getRuntime()).app.getVoteView(id, opened.user.id);
  const overview = opened.overview;
  return (
    <article className="stack">
      <ChallengeNav id={id} owner={overview.viewerIsOwner} />
      <header className="sheet stack">
        <div className="row">
          <h1>Vote</h1>
          <StatusPill state={overview.state} />
        </div>
        <p>{overview.title}</p>
        <p>
          A vote happens only after a named doubt and an answer. Ballots stay sealed until everyone
          eligible has voted, or the window closes. Then the names come out. You see your own sealed
          vote. Majority of ballots cast wins; a tie or no ballots fails.
        </p>
      </header>

      {view.phase === "closed" ? (
        <section className="sheet">
          <h2>No ballot</h2>
          <p>{view.reason}</p>
        </section>
      ) : null}

      {view.phase === "hidden" ? (
        <section className="sheet stack">
          <h2>Sealed</h2>
          <p>
            Ballots in: {view.votedCount} of {view.eligibleCount}.
          </p>
          {view.closesAt ? <p>Window closes {formatUtc(view.closesAt)}.</p> : null}
          {view.yourChoice ? (
            <p>
              <strong>Your sealed vote: {view.yourChoice === "pass" ? "Pass" : "Fail"}</strong>.
              Only you can see it. Other ballots stay sealed until the reveal.
            </p>
          ) : null}
          {overview.canVote && !view.youHaveVoted ? <Ballot id={id} /> : null}
          {!overview.canVote ? (
            <p className="muted">
              The challenger does not vote. Ballots belong to backers and invited voters.
            </p>
          ) : null}
        </section>
      ) : null}

      {view.phase === "revealed" ? (
        <section className="sheet stack">
          <h2>Revealed</h2>
          <p>
            {resolutionLabel(view.resolution)}. Pass {view.passCount}, fail {view.failCount}.
          </p>
          <ul>
            {view.votes.map((vote) => (
              <li key={vote.voterId}>
                {vote.voterName}: {vote.choice}
              </li>
            ))}
          </ul>
          <p>
            <a href={`/challenges/${id}/ledger`}>Settlement on the ledger</a>
          </p>
        </section>
      ) : null}
    </article>
  );
}

function Ballot({ id }: { id: string }) {
  return (
    <ActionForm action={voteAction} className="stack">
      <input type="hidden" name="challengeId" value={id} />
      <div className="row">
        <button type="submit" name="choice" value="pass" className="mark mark-clean">
          Pass
        </button>
        <button type="submit" name="choice" value="fail" className="mark mark-miss">
          Fail
        </button>
      </div>
    </ActionForm>
  );
}

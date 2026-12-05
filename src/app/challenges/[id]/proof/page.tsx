import { resolutionLabel } from "@/domain/labels";
import { ChallengeNav } from "@/components/challenge-nav";
import { formatUtc } from "@/components/format";
import { InviteWall } from "@/components/invite-wall";
import { StatusPill } from "@/components/status-pill";
import { TakeFields } from "@/components/stage";
import { ActionForm } from "@/components/action-form";
import { raiseDoubtAction, respondAction, submitProofAction } from "@/server/actions";
import { openChallenge } from "@/server/open";
import { getRuntime } from "@/server/runtime";
import type { Overview, PublicTake } from "@/domain/views";

export const dynamic = "force-dynamic";

export default async function ProofPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opened = await openChallenge(id);
  if (opened.kind === "denied") {
    return <InviteWall id={id} />;
  }
  const overview = opened.overview;
  const allowFiles = (await getRuntime()).uploads.mode === "local";
  return (
    <article className="stack">
      <ChallengeNav id={id} owner={overview.viewerIsOwner} />
      <header className="sheet stack">
        <div className="row">
          <h1>Proof</h1>
          <StatusPill state={overview.state} />
        </div>
        <p>{overview.title}</p>
        <p>
          <strong>Proof line.</strong> {overview.proofLine}
        </p>
        <p>
          <strong>Pass criteria.</strong> {overview.passCriteria}
        </p>
        {overview.resolution ? <p>{resolutionLabel(overview.resolution)}</p> : null}
        <WindowList overview={overview} />
      </header>

      <section className="sheet">
        <h2>Takes</h2>
        <ul className="takes">
          <ProofTake label="Baseline" take={overview.baseline} />
          <ProofTake label="Proof" take={overview.proof} />
          <ProofTake label="Answer within 48 hours" take={overview.responseProof} />
        </ul>
      </section>

      {overview.doubts.length > 0 ? (
        <section className="sheet">
          <h2>Doubts on the record</h2>
          <ul>
            {overview.doubts.map((doubt) => (
              <li key={doubt.id}>
                <strong>{doubt.backerName}.</strong> {doubt.text}
                <span className="muted"> · {formatUtc(doubt.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {overview.canSubmitProof ? (
        <section className="sheet stack">
          <h2>Submit the proof take</h2>
          <p>
            {allowFiles
              ? "A link or a file. The take is trusted. There is no microphone score."
              : "File uploads are off on this deployment. Send a link. The take is trusted."}
          </p>
          <TakeFields
            action={submitProofAction}
            challengeId={id}
            label="Submit proof"
            allowFiles={allowFiles}
          />
        </section>
      ) : null}

      {overview.canRaise ? (
        <section className="sheet stack">
          <h2>Name the doubt</h2>
          <p>
            One challenge per backer, within 48 hours of the proof. The doubt has to say what missed
            the proof line.
          </p>
          <ActionForm action={raiseDoubtAction} className="stack">
            <input type="hidden" name="challengeId" value={id} />
            <label>
              Doubt
              <textarea name="doubt" maxLength={500} required />
            </label>
            <button type="submit">Raise the challenge</button>
          </ActionForm>
        </section>
      ) : null}

      {overview.canRespond ? (
        <section className="sheet stack">
          <h2>Answer within 48 hours</h2>
          <p>Add another take before the response window closes, or the challenge fails.</p>
          <TakeFields
            action={respondAction}
            challengeId={id}
            label="Add the answer"
            allowFiles={allowFiles}
          />
        </section>
      ) : null}
    </article>
  );
}

function WindowList({ overview }: { overview: Overview }) {
  return (
    <ul className="muted">
      <li>Deadline {formatUtc(overview.deadline)}</li>
      {overview.challengeWindowEndsAt ? (
        <li>Challenge window closes {formatUtc(overview.challengeWindowEndsAt)}</li>
      ) : null}
      {overview.responseDeadline ? (
        <li>Response window closes {formatUtc(overview.responseDeadline)}</li>
      ) : null}
      {overview.votingEndsAt ? (
        <li>Vote window closes {formatUtc(overview.votingEndsAt)}</li>
      ) : null}
    </ul>
  );
}

function ProofTake({ label, take }: { label: string; take: PublicTake | null }) {
  if (!take) {
    return <li>{label}: waiting.</li>;
  }
  return (
    <li>
      {label}
      {take.note ? ` — ${take.note}` : ""}
      {take.link ? (
        <>
          {" "}
          <a href={take.link}>Open link</a>
        </>
      ) : null}
      {take.hasFile ? (
        <>
          {" "}
          <a href={`/media/take/${take.id}`}>Open file</a>
        </>
      ) : null}
      <span className="muted"> · {formatUtc(take.createdAt)}</span>
    </li>
  );
}

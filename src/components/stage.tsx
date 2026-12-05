import { SONG_LIBRARY } from "@/domain/library";
import { resolutionLabel } from "@/domain/labels";
import type { Challenge, UserPublic } from "@/domain/types";
import type { Overview } from "@/domain/views";
import {
  activateAction,
  addSectionAction,
  baselineAction,
  inviteBackerAction,
  inviteVoterAction,
  lockAction,
  pledgeAction,
  removeSectionAction,
  updateDraftAction,
} from "@/server/actions";
import { ActionForm } from "./action-form";
import { ChallengeNav } from "./challenge-nav";
import { Countdown } from "./countdown";
import { formatUtc } from "./format";
import { StatusPill } from "./status-pill";

export function Stage({
  overview,
  draft,
  people,
  balance,
  nowMs,
  allowFiles = true,
}: {
  overview: Overview;
  draft: Challenge | null;
  people: UserPublic[];
  balance: number;
  nowMs: number;
  allowFiles?: boolean;
}) {
  return (
    <article className="stack">
      <ChallengeNav id={overview.id} owner={overview.viewerIsOwner} />
      <header className="sheet stack">
        <p className="eyebrow">
          {overview.artist} · {overview.ownerName}
        </p>
        <div className="row">
          <h1>{overview.title}</h1>
          <StatusPill state={overview.state} />
        </div>
        {overview.resolution ? <p>{resolutionLabel(overview.resolution)}</p> : null}
        <p className="countdown">
          Deadline <Countdown deadline={overview.deadline} />
        </p>
        <p>
          <strong>Proof line.</strong> {overview.proofLine || "Still open."}
        </p>
        <p>
          <strong>Pass criteria.</strong> {overview.passCriteria || "Still open."}
        </p>
        <p>
          Cause {overview.causeName}. Stake {overview.stakePoints} pts. Pledged{" "}
          {overview.totalPledged} pts. Points are non-cashable.
        </p>
        <p className="muted">{overview.targetLabel}</p>
        {overview.freeText ? <p>{overview.freeText}</p> : null}
        {overview.tab ? <pre className="tab-block">{overview.tab}</pre> : null}
      </header>

      {draft ? (
        <DraftEditor
          challenge={draft}
          people={people}
          balance={balance}
          nowMs={nowMs}
          allowFiles={allowFiles}
        />
      ) : (
        <LockedContract overview={overview} />
      )}

      <section className="sheet">
        <h2>Circle</h2>
        <ul>
          {overview.backers.map((backer) => (
            <li key={backer.userId}>
              {backer.name} · pledged {backer.pledgedPoints} pts
            </li>
          ))}
          {overview.backers.length === 0 ? <li>No backers yet.</li> : null}
        </ul>
        {overview.invitedVoters.length > 0 ? (
          <p>Invited voters: {overview.invitedVoters.map((voter) => voter.name).join(", ")}.</p>
        ) : null}
        {overview.canPledge ? (
          <ActionForm action={pledgeAction} className="stack">
            <input type="hidden" name="challengeId" value={overview.id} />
            <label>
              Add a pledge
              <input name="amount" type="number" min={1} step={1} required />
            </label>
            <p className="muted">
              A pledge leaves your wallet for escrow. It does not come back on either outcome.
            </p>
            <button type="submit">Pledge points</button>
          </ActionForm>
        ) : null}
        {overview.yourPledge > 0 ? <p>Your pledge: {overview.yourPledge} pts.</p> : null}
      </section>

      {overview.doubts.length > 0 ? (
        <section className="sheet">
          <h2>Doubts</h2>
          <ul>
            {overview.doubts.map((doubt) => (
              <li key={doubt.id}>
                <strong>{doubt.backerName}.</strong> {doubt.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}

function LockedContract({ overview }: { overview: Overview }) {
  return (
    <section className="sheet stack">
      <h2>Locked contract</h2>
      <p>The proof line, the pass criteria, and the target stay as they were on lock day.</p>
      <Takes overview={overview} />
      <h3>Sections</h3>
      <ul>
        {overview.sections.map((section) => (
          <li key={section.id}>
            {section.name} · {section.startSec}s–{section.endSec}s
            {section.bpm === null ? "" : ` · ${section.bpm} BPM`}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Takes({ overview }: { overview: Overview }) {
  return (
    <ul className="takes">
      <TakeLine label="Baseline" take={overview.baseline} />
      <TakeLine label="Proof" take={overview.proof} />
      <TakeLine label="Answer" take={overview.responseProof} />
    </ul>
  );
}

function TakeLine({ label, take }: { label: string; take: Overview["baseline"] }) {
  if (!take) {
    return <li>{label}: none yet.</li>;
  }
  return (
    <li>
      {label}
      {take.note ? ` — ${take.note}` : ""}
      {take.link ? (
        <>
          {" "}
          <a href={take.link}>Link</a>
        </>
      ) : null}
      {take.hasFile ? (
        <>
          {" "}
          <a href={`/media/take/${take.id}`}>File</a>
        </>
      ) : null}
      <span className="muted"> · {formatUtc(take.createdAt)}</span>
    </li>
  );
}

function DraftEditor({
  challenge,
  people,
  balance,
  nowMs,
  allowFiles,
}: {
  challenge: Challenge;
  people: UserPublic[];
  balance: number;
  nowMs: number;
  allowFiles: boolean;
}) {
  const gaps = lockGaps(challenge, balance, nowMs);
  const backerIds = new Set(challenge.backers.map((backer) => backer.userId));
  const voterIds = new Set(challenge.voterIds);
  const backerChoices = people.filter(
    (person) => person.id !== challenge.ownerId && !backerIds.has(person.id),
  );
  const voterChoices = people.filter(
    (person) => person.id !== challenge.ownerId && !voterIds.has(person.id),
  );
  const youtube = challenge.target.youtube;

  return (
    <div className="stack">
      <section className="sheet stack">
        <h2>Draft the contract</h2>
        <ActionForm action={updateDraftAction} className="stack">
          <input type="hidden" name="challengeId" value={challenge.id} />
          <div className="grid-2">
            <label>
              Title
              <input name="title" defaultValue={challenge.title} required />
            </label>
            <label>
              Artist
              <input name="artist" defaultValue={challenge.artist} required />
            </label>
          </div>
          <label>
            Cause
            <input name="cause" defaultValue={challenge.causeName} required />
          </label>
          <div className="grid-2">
            <label>
              Stake (points)
              <input
                name="stakePoints"
                type="number"
                min={1}
                step={1}
                defaultValue={challenge.stakePoints}
                required
              />
            </label>
            <label>
              Deadline (UTC)
              <input
                name="deadline"
                type="datetime-local"
                defaultValue={challenge.deadline.slice(0, 16)}
                required
              />
            </label>
          </div>
          <label>
            Proof line
            <textarea name="proofLine" defaultValue={challenge.target.proofLine} />
          </label>
          <label>
            Pass criteria
            <textarea name="passCriteria" defaultValue={challenge.passCriteria} />
          </label>
          <div className="grid-2">
            <label>
              YouTube id or URL
              <input name="youtube" defaultValue={youtube?.videoId ?? ""} />
            </label>
            <label>
              Library pick
              <select name="libraryPick" defaultValue={challenge.target.libraryPick ?? ""}>
                <option value="">None</option>
                {SONG_LIBRARY.map((song) => (
                  <option key={song.id} value={song.id}>
                    {song.title} — {song.artist}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid-2">
            <label>
              Clip start (seconds)
              <input
                name="startSec"
                type="number"
                min={0}
                step="0.1"
                defaultValue={youtube?.startSec ?? 0}
              />
            </label>
            <label>
              Clip end (seconds)
              <input
                name="endSec"
                type="number"
                min={0}
                step="0.1"
                defaultValue={youtube?.endSec ?? ""}
              />
            </label>
          </div>
          <label>
            Free text
            <textarea name="freeText" defaultValue={challenge.target.freeText ?? ""} />
          </label>
          <label>
            Tab
            <textarea name="tab" defaultValue={challenge.target.tab ?? ""} className="tab-input" />
          </label>
          <button type="submit">Save draft</button>
        </ActionForm>
      </section>

      <section className="sheet stack">
        <h2>Sections</h2>
        <ul>
          {challenge.sections.map((section) => (
            <li key={section.id} className="row">
              <span>
                {section.name} · {section.startSec}s–{section.endSec}s · {section.bpm} BPM
              </span>
              <ActionForm action={removeSectionAction}>
                <input type="hidden" name="challengeId" value={challenge.id} />
                <input type="hidden" name="sectionId" value={section.id} />
                <button type="submit" className="ghost">
                  Remove
                </button>
              </ActionForm>
            </li>
          ))}
        </ul>
        <ActionForm action={addSectionAction} className="stack">
          <input type="hidden" name="challengeId" value={challenge.id} />
          <label>
            Name
            <input name="name" required />
          </label>
          <div className="grid-2">
            <label>
              Start (seconds)
              <input name="startSec" type="number" min={0} step="0.1" required />
            </label>
            <label>
              End (seconds)
              <input name="endSec" type="number" min={0} step="0.1" required />
            </label>
          </div>
          <button type="submit">Add section</button>
        </ActionForm>
      </section>

      <section className="sheet stack">
        <h2>Baseline take</h2>
        {challenge.baseline ? (
          <p>
            On file
            {challenge.baseline.note ? `: ${challenge.baseline.note}` : ""}. Saving again replaces
            it.
          </p>
        ) : (
          <p>
            {allowFiles
              ? "Lock needs a day-1 baseline: a link, a file, or both."
              : "Lock needs a day-1 baseline. File uploads are off on this deployment, " +
                "so send a link."}
          </p>
        )}
        <TakeFields
          action={baselineAction}
          challengeId={challenge.id}
          label="Save baseline"
          allowFiles={allowFiles}
        />
      </section>

      <section className="sheet stack">
        <h2>Invite</h2>
        <PersonSelect
          action={inviteBackerAction}
          challengeId={challenge.id}
          people={backerChoices}
          label="Invite a backer"
          empty="Everyone local is already a backer, or sign someone up from the login page."
        />
        <PersonSelect
          action={inviteVoterAction}
          challengeId={challenge.id}
          people={voterChoices}
          label="Invite a voter"
          empty="Everyone local is already invited to vote."
        />
      </section>

      <section className="sheet stack">
        <h2>Lock</h2>
        <p>
          Lock freezes the proof line, the pass criteria, and the target, and moves the stake into
          escrow.
        </p>
        {gaps.length > 0 ? (
          <ul className="checklist">
            {gaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        ) : (
          <p>The contract looks ready. Wallet balance: {balance} pts.</p>
        )}
        <ActionForm action={lockAction}>
          <input type="hidden" name="challengeId" value={challenge.id} />
          <button type="submit">Lock and stake</button>
        </ActionForm>
      </section>
    </div>
  );
}

function PersonSelect({
  action,
  challengeId,
  people,
  label,
  empty,
}: {
  action: (prev: { error: string }, form: FormData) => Promise<{ error: string }>;
  challengeId: string;
  people: UserPublic[];
  label: string;
  empty: string;
}) {
  if (people.length === 0) {
    return <p className="muted">{empty}</p>;
  }
  return (
    <ActionForm action={action} className="row">
      <input type="hidden" name="challengeId" value={challengeId} />
      <label>
        {label}
        <select name="userId" required>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </label>
      <button type="submit">Invite</button>
    </ActionForm>
  );
}

export function TakeFields({
  action,
  challengeId,
  label,
  allowFiles = true,
}: {
  action: (prev: { error: string }, form: FormData) => Promise<{ error: string }>;
  challengeId: string;
  label: string;
  allowFiles?: boolean;
}) {
  return (
    <ActionForm action={action} className="stack">
      <input type="hidden" name="challengeId" value={challengeId} />
      <label>
        Link
        <input name="link" type="url" placeholder="https://" />
      </label>
      {allowFiles ? (
        <label>
          Or a file
          <input name="file" type="file" />
        </label>
      ) : (
        <p className="muted">File uploads are off on this deployment. Only a link is accepted.</p>
      )}
      <label>
        Note
        <textarea name="note" maxLength={500} />
      </label>
      <button type="submit">{label}</button>
    </ActionForm>
  );
}

export function InvitePanel({ overview, people }: { overview: Overview; people: UserPublic[] }) {
  if (!overview.canInviteBacker && !overview.canInviteVoter) {
    return null;
  }
  const backerIds = new Set(overview.backers.map((backer) => backer.userId));
  const voterIds = new Set(overview.invitedVoters.map((voter) => voter.userId));
  const backers = people.filter(
    (person) => person.id !== overview.ownerId && !backerIds.has(person.id),
  );
  const voters = people.filter(
    (person) => person.id !== overview.ownerId && !voterIds.has(person.id),
  );
  return (
    <section className="sheet stack">
      <h2>Invite</h2>
      {overview.canInviteBacker ? (
        <PersonSelect
          action={inviteBackerAction}
          challengeId={overview.id}
          people={backers}
          label="Invite a backer"
          empty="Everyone local is already a backer."
        />
      ) : null}
      {overview.canInviteVoter ? (
        <PersonSelect
          action={inviteVoterAction}
          challengeId={overview.id}
          people={voters}
          label="Invite a voter"
          empty="Everyone local is already invited to vote."
        />
      ) : null}
    </section>
  );
}

export function ActivatePanel({ challengeId }: { challengeId: string }) {
  return (
    <section className="sheet stack">
      <h2>Day 1</h2>
      <p>Activation opens the practice shed. The deadline is already locked.</p>
      <ActionForm action={activateAction}>
        <input type="hidden" name="challengeId" value={challengeId} />
        <button type="submit">Start the challenge</button>
      </ActionForm>
    </section>
  );
}

function lockGaps(challenge: Challenge, balance: number, nowMs: number): string[] {
  const gaps: string[] = [];
  if (!challenge.target.proofLine.trim()) {
    gaps.push("Write the proof line.");
  }
  if (!challenge.passCriteria.trim()) {
    gaps.push("Write the pass criteria.");
  }
  if (!challenge.causeName.trim()) {
    gaps.push("Name the cause.");
  }
  if (!Number.isInteger(challenge.stakePoints) || challenge.stakePoints < 1) {
    gaps.push("Set a stake of at least 1 point.");
  }
  if (balance < challenge.stakePoints) {
    gaps.push("The wallet cannot cover the stake.");
  }
  if (Date.parse(challenge.deadline) <= nowMs) {
    gaps.push("The deadline has to be in the future.");
  }
  const target = challenge.target;
  const hasPiece = Boolean(target.youtube || target.libraryPick || target.freeText?.trim());
  if (!hasPiece) {
    gaps.push("Add a YouTube clip, a library pick, or free text.");
  }
  if (!challenge.baseline) {
    gaps.push("Record a baseline take.");
  }
  if (challenge.sections.length < 1) {
    gaps.push("Add at least one section.");
  }
  return gaps;
}

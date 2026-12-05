import { REACTION_EMOJIS } from "@/domain/constants";
import { ActionForm } from "@/components/action-form";
import { ChallengeNav } from "@/components/challenge-nav";
import { Countdown } from "@/components/countdown";
import { formatBrier, formatPercent, formatSigned, formatUtc } from "@/components/format";
import { InviteWall } from "@/components/invite-wall";
import { StatusPill } from "@/components/status-pill";
import { VoiceNote } from "@/components/voice-note";
import { pledgeAction, reactEmojiAction, saveVoiceAction } from "@/server/actions";
import { openChallenge } from "@/server/open";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

const EMOJI_LABEL: Record<string, string> = {
  "🎸": "Guitar",
  "🔥": "Fire",
  "👏": "Clap",
  "💪": "Strong",
  "😬": "Grimace",
  "🎯": "Target",
  "✨": "Spark",
};

export default async function BackPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opened = await openChallenge(id);
  if (opened.kind === "denied") {
    return <InviteWall id={id} />;
  }
  const runtime = await getRuntime();
  const room = await runtime.app.getBackerView(id, opened.user.id);
  const allowFiles = runtime.uploads.mode === "local";
  return (
    <article className="stack">
      <ChallengeNav id={id} owner={opened.overview.viewerIsOwner} />
      <header className="sheet stack">
        <p className="eyebrow">
          {room.ownerName} · {room.artist}
        </p>
        <div className="row">
          <h1>{room.title}</h1>
          <StatusPill state={room.state} />
        </div>
        <p className="countdown hero-time">
          <Countdown deadline={room.deadline} />
        </p>
        <p>
          Proof line: {room.proofLine}. Cause: {room.causeName}. If it fails, the pot is recorded
          for {room.charityName} and burned.
        </p>
        <p>
          Stake {room.stakePoints} pts in escrow with {room.totalPledged} pledged.
          {` Your pledge is ${room.yourPledge} pts.`}
        </p>
        <p className="muted">
          This room has the countdown and the daily summary built from the practice log. Cheers
          welcome.
        </p>
      </header>

      {room.canPledge ? (
        <section className="sheet stack">
          <h2>Pledge</h2>
          <ActionForm action={pledgeAction} className="stack">
            <input type="hidden" name="challengeId" value={id} />
            <label>
              Points
              <input name="amount" type="number" min={1} step={1} required />
            </label>
            <p className="muted">Pledges leave your wallet. They do not return.</p>
            <button type="submit">Pledge</button>
          </ActionForm>
        </section>
      ) : null}

      <section className="stack">
        <h2>Daily summary</h2>
        {room.summaries.length === 0 ? (
          <p className="sheet">No practice days yet. The summary appears after the first run.</p>
        ) : null}
        {room.summaries.map((day) => (
          <section key={day.date} className="sheet">
            <h3>{day.date}</h3>
            <p>
              {day.runs} runs · {formatPercent(day.cleanPct)} clean · Brier {formatBrier(day.brier)}
            </p>
            <table className="ledger">
              <thead>
                <tr>
                  <th>Section</th>
                  <th>Runs</th>
                  <th>Clean</th>
                  <th>BPM</th>
                  <th>Brier</th>
                </tr>
              </thead>
              <tbody>
                {day.sections.map((section) => (
                  <tr key={section.sectionId}>
                    <td>{section.name}</td>
                    <td>{section.runs}</td>
                    <td>{formatPercent(section.cleanPct)}</td>
                    <td>
                      {section.bpmStart} → {section.bpmEnd} ({formatSigned(section.bpmDelta)})
                    </td>
                    <td>{formatBrier(section.brier)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </section>

      {room.brierTrend.length > 0 ? (
        <section className="sheet">
          <h2>Brier trend</h2>
          <ul className="trend">
            {room.brierTrend.map((point) => (
              <li key={point.date}>
                {point.date} · {formatBrier(point.brier)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="sheet stack">
        <h2>Cheers</h2>
        {room.reactions.length === 0 ? <p className="muted">No reactions yet.</p> : null}
        <ul className="recent">
          {room.reactions.map((reaction) => (
            <li key={reaction.id}>
              <strong>{reaction.authorName}</strong>
              {reaction.emoji ? ` ${reaction.emoji}` : ""}
              <span className="muted"> · {formatUtc(reaction.createdAt)}</span>
              {reaction.hasVoice ? (
                <audio controls src={`/media/reaction/${reaction.id}`} preload="none" />
              ) : null}
            </li>
          ))}
        </ul>
        {room.canReact ? (
          <>
            <ActionForm action={reactEmojiAction}>
              <input type="hidden" name="challengeId" value={id} />
              <div className="emoji-row">
                {REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="submit"
                    name="emoji"
                    value={emoji}
                    aria-label={EMOJI_LABEL[emoji] ?? "React"}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </ActionForm>
            {allowFiles ? (
              <>
                <VoiceNote challengeId={id} />
                <ActionForm action={saveVoiceAction} className="stack">
                  <input type="hidden" name="challengeId" value={id} />
                  <label>
                    Or upload a short voice note
                    <input name="file" type="file" accept="audio/*" required />
                  </label>
                  <button type="submit">Upload note</button>
                </ActionForm>
              </>
            ) : (
              <p className="muted">Voice notes are not available on this deployment.</p>
            )}
          </>
        ) : (
          <p className="muted">Reactions open for backers once the challenge is active.</p>
        )}
      </section>
    </article>
  );
}

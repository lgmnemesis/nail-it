import { ChallengeNav } from "@/components/challenge-nav";
import { InviteWall } from "@/components/invite-wall";
import { PracticePlayer } from "@/components/player";
import { openChallenge } from "@/server/open";
import { getRuntime } from "@/server/runtime";

export const dynamic = "force-dynamic";

export default async function PracticePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opened = await openChallenge(id);
  if (opened.kind === "denied") {
    return <InviteWall id={id} />;
  }
  if (!opened.overview.viewerIsOwner) {
    return (
      <article className="stack">
        <ChallengeNav id={id} owner={false} />
        <section className="sheet stack">
          <h1>The shed stays with the challenger</h1>
          <p>Your room is the back room: a countdown, the daily summary, and a place to cheer.</p>
          <a href={`/challenges/${id}/back`}>Open the back room</a>
        </section>
      </article>
    );
  }
  const shed = await (await getRuntime()).app.getPractice(id, opened.user.id);
  return (
    <article className="stack">
      <ChallengeNav id={id} owner />
      <header className="sheet">
        <p className="eyebrow">{shed.artist}</p>
        <h1>{shed.title}</h1>
        <p>
          <strong>Proof line.</strong> {shed.proofLine}
        </p>
        <p className="muted">{shed.passCriteria}</p>
      </header>
      <PracticePlayer
        challengeId={id}
        videoId={shed.youtube?.videoId ?? null}
        sections={shed.sections}
        queue={shed.queue}
        recent={shed.recentRuns}
        canLog={opened.overview.state === "active"}
      />
    </article>
  );
}

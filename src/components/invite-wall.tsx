import "server-only";
import { getRuntime } from "@/server/runtime";
import { currentUser } from "@/server/session";

export async function InviteWall({ id }: { id: string }) {
  const user = await currentUser();
  let title = "This challenge";
  try {
    const card = await (await getRuntime()).app.getCard(id, user?.id ?? null);
    title = `${card.title} — ${card.artist}`;
  } catch {
    title = "This challenge";
  }
  return (
    <section className="sheet">
      <p className="eyebrow">Invite only</p>
      <h1>{title}</h1>
      <p>The stage opens for the challenger, the invited backers, and the invited voters.</p>
      <p>The board lists the title. The shed, the logs, and the vote stay with that circle.</p>
      <a href="/">Back to the board</a>
    </section>
  );
}

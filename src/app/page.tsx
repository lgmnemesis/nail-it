import { roleLabel, formatUtc } from "@/components/format";
import { StatusPill } from "@/components/status-pill";
import { getRuntime } from "@/server/runtime";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await currentUser();
  const cards = await (await getRuntime()).app.listChallenges(user?.id ?? null);
  return (
    <div className="stack">
      <header className="hero">
        <p className="eyebrow">Non-cashable points · invite-only backers</p>
        <h1>Nail the song. Call the shot.</h1>
        <p className="lede">
          Stake practice points on a deadline, record a baseline, and let invited friends watch the
          countdown. The shed is built for guitar. The challenge engine will hold any target you can
          describe.
        </p>
        {user ? <a href="/challenges/new">Start a challenge</a> : <a href="/login">Sign in</a>}
      </header>
      {cards.length === 0 ? (
        <section className="sheet">
          <h2>The board is empty</h2>
          <p>Seed the demo with npm run seed, or start a challenge after you sign in.</p>
        </section>
      ) : (
        <ul className="board">
          {cards.map((card) => (
            <li key={card.id}>
              <a className="card" href={`/challenges/${card.id}`}>
                <p className="eyebrow">{card.artist}</p>
                <h2>{card.title}</h2>
                <p>
                  <StatusPill state={card.state} /> {card.ownerName}
                </p>
                <p className="muted">
                  {roleLabel(card.role)} · {formatUtc(card.deadline)}
                </p>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

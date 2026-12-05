import { redirect } from "next/navigation";
import { SONG_LIBRARY } from "@/domain/library";
import { ActionForm } from "@/components/action-form";
import { createChallengeAction } from "@/server/actions";
import { currentUser } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function NewChallengePage() {
  const user = await currentUser();
  if (!user) {
    redirect("/login?next=/challenges/new");
  }
  const deadline = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 16);
  return (
    <article className="sheet stack">
      <p className="eyebrow">New challenge</p>
      <h1>Write the contract</h1>
      <p>
        You can save a draft and finish sections, the baseline, and the invites on the next page.
        Lock is what freezes the proof line.
      </p>
      <ActionForm action={createChallengeAction} className="stack">
        <div className="grid-2">
          <label>
            Title
            <input name="title" required />
          </label>
          <label>
            Artist
            <input name="artist" required />
          </label>
        </div>
        <label>
          Cause
          <input name="cause" required />
        </label>
        <div className="grid-2">
          <label>
            Stake (points)
            <input name="stakePoints" type="number" min={1} step={1} defaultValue={100} required />
          </label>
          <label>
            Deadline (UTC)
            <input name="deadline" type="datetime-local" defaultValue={deadline} required />
          </label>
        </div>
        <label>
          Proof line
          <textarea name="proofLine" placeholder="What the final take has to be." />
        </label>
        <label>
          Pass criteria
          <textarea name="passCriteria" placeholder="How a pass is judged." />
        </label>
        <div className="grid-2">
          <label>
            YouTube id or URL
            <input name="youtube" />
          </label>
          <label>
            Library pick
            <select name="libraryPick" defaultValue="">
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
            <input name="startSec" type="number" min={0} step="0.1" defaultValue={0} />
          </label>
          <label>
            Clip end (seconds)
            <input name="endSec" type="number" min={0} step="0.1" />
          </label>
        </div>
        <label>
          Free text
          <textarea name="freeText" />
        </label>
        <label>
          Tab
          <textarea name="tab" className="tab-input" />
        </label>
        <p className="muted">
          Points are non-cashable. The stake leaves your wallet when you lock, not when you save
          this draft.
        </p>
        <button type="submit">Save draft</button>
      </ActionForm>
    </article>
  );
}

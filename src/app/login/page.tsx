import { loadConfig } from "@/server/config";
import { getRuntime } from "@/server/runtime";
import { safeNext } from "@/server/session";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = safeNext(params.next ?? "/");
  const demoLogin = loadConfig().demoLogin;
  const users = demoLogin ? await (await getRuntime()).app.listUsers() : [];
  return (
    <div className="stack login-grid">
      {params.error ? (
        <p className="banner" role="alert">
          {params.error}
        </p>
      ) : null}
      {demoLogin ? (
        <section className="sheet stack">
          <p className="eyebrow">Local stand</p>
          <h1>Pick a player</h1>
          <p>Demo accounts switch with one click. Passwords are the first name, in lowercase.</p>
          {users.length === 0 ? (
            <p>No players yet. Create one below, or run the seed.</p>
          ) : (
            <form method="post" action="/api/session">
              <input type="hidden" name="next" value={nextPath} />
              <div className="pick-grid">
                {users.map((person) => (
                  <button key={person.id} type="submit" name="userId" value={person.id}>
                    {person.name}
                  </button>
                ))}
              </div>
            </form>
          )}
        </section>
      ) : null}
      <section className="sheet stack">
        <h2>Name and password</h2>
        <form method="post" action="/api/session" className="stack">
          <input type="hidden" name="next" value={nextPath} />
          <label>
            Name
            <input name="name" autoComplete="username" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <button type="submit">Sign in</button>
        </form>
        <h2>Create a player</h2>
        <p className="muted">A new player starts with 1000 practice points. They are not money.</p>
        <form method="post" action="/api/session" className="stack">
          <input type="hidden" name="mode" value="register" />
          <input type="hidden" name="next" value={nextPath} />
          <label>
            Name
            <input name="name" autoComplete="nickname" required />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={4}
              required
            />
          </label>
          <button type="submit">Create and sign in</button>
        </form>
      </section>
    </div>
  );
}

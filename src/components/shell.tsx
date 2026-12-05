export function Shell({
  user,
  balance,
}: {
  user: { id: string; name: string } | null;
  balance: number | null;
}) {
  return (
    <header className="topbar">
      <div className="wrap topbar-inner">
        <a className="brand" href="/">
          Nail It
        </a>
        <nav className="top-links" aria-label="Account">
          {user ? (
            <>
              <a href="/challenges/new">New challenge</a>
              <span className="points">
                {user.name}
                {balance === null ? "" : ` · ${balance} pts`}
              </span>
              <form method="post" action="/api/session/logout">
                <button type="submit" className="ghost">
                  Sign out
                </button>
              </form>
            </>
          ) : (
            <a href="/login">Sign in</a>
          )}
        </nav>
      </div>
    </header>
  );
}

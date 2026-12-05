export function ChallengeNav({ id, owner }: { id: string; owner: boolean }) {
  const links = [
    { href: `/challenges/${id}`, label: "Stage" },
    owner
      ? { href: `/challenges/${id}/practice`, label: "Shed" }
      : { href: `/challenges/${id}/back`, label: "Back room" },
    { href: `/challenges/${id}/proof`, label: "Proof" },
    { href: `/challenges/${id}/vote`, label: "Vote" },
    { href: `/challenges/${id}/ledger`, label: "Ledger" },
  ];
  if (owner) {
    links.splice(2, 0, { href: `/challenges/${id}/back`, label: "Summary" });
  }
  return (
    <nav className="nav-pills" aria-label="Challenge">
      {links.map((link) => (
        <a key={link.label} href={link.href}>
          {link.label}
        </a>
      ))}
    </nav>
  );
}

export function formatUtc(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) {
    return iso;
  }
  const stamp = new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  return `${stamp} UTC`;
}

export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  if (days > 0) {
    return `${days}d ${hh}:${mm}:${ss}`;
  }
  return `${hh}:${mm}:${ss}`;
}

export function formatBrier(value: number | null): string {
  if (value === null) {
    return "—";
  }
  return value.toFixed(3);
}

export function formatPercent(value: number): string {
  return `${value}%`;
}

export function formatSigned(value: number): string {
  if (value > 0) {
    return `+${value}`;
  }
  return String(value);
}

export function formatForecast(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function roleLabel(role: "owner" | "backer" | "voter" | "guest"): string {
  switch (role) {
    case "owner":
      return "Your challenge";
    case "backer":
      return "Backer";
    case "voter":
      return "Voter";
    case "guest":
      return "Public title";
  }
}

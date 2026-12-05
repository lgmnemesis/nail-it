"use client";

import { useEffect, useState } from "react";
import { formatRemaining, formatUtc } from "./format";

/** First paint is the absolute UTC time. The tick starts after hydration. */
export function Countdown({ deadline }: { deadline: string }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const absolute = formatUtc(deadline);
  if (now === null) {
    return <time dateTime={deadline}>{absolute}</time>;
  }
  const ms = Date.parse(deadline) - now;
  const live = ms <= 0 ? "Deadline reached" : formatRemaining(ms);
  return (
    <time dateTime={deadline}>
      {live}
      <span className="muted"> · {absolute}</span>
    </time>
  );
}

import { stateLabel } from "@/domain/labels";
import type { ChallengeState } from "@/domain/types";

export function StatusPill({ state }: { state: ChallengeState }) {
  return <span className={`status status-${state}`}>{stateLabel(state)}</span>;
}

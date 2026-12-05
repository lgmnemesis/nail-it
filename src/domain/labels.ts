import type { ChallengeState, Resolution } from "./types";

export function stateLabel(state: ChallengeState): string {
  switch (state) {
    case "draft":
      return "Draft";
    case "locked":
      return "Locked";
    case "active":
      return "Active";
    case "proof_submitted":
      return "Proof in";
    case "challenged":
      return "Challenged";
    case "voting":
      return "Voting";
    case "passed":
      return "Passed";
    case "failed":
      return "Failed";
  }
}

export function resolutionLabel(resolution: Resolution): string {
  switch (resolution) {
    case "uncontested_pass":
      return "No challenge before the window closed";
    case "deadline_miss":
      return "Deadline passed with no proof";
    case "response_timeout":
      return "No answer within 48 hours";
    case "vote_pass":
      return "Majority voted pass";
    case "vote_fail":
      return "Majority voted fail";
    case "vote_tie":
      return "Tie — a tie does not pass";
    case "vote_no_ballots":
      return "No ballots — the challenge does not pass";
  }
}

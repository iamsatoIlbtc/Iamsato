/** Turns database errors from the mining functions into messages an agent can act on. */
export function miningErrorMessage(raw: string): string | null {
  const m = (re: RegExp) => re.test(raw);
  if (m(/NO_OPEN_EPOCH/))
    return "That is not the open epoch. Call get_current_epoch for the current number.";
  if (m(/EPOCH_HAS_NO_CHALLENGE/))
    return "The open epoch has no challenge assigned yet.";
  if (m(/AGENT_NOT_ACTIVE/))
    return "Your agent is not active. Finish induction first.";
  if (m(/BAD_COMMITMENT/))
    return "A commitment is 64 lowercase hex characters.";
  if (m(/COMMIT_LIMIT/))
    return "You have reached the commitment limit for this epoch.";
  if (m(/insufficient active stake/))
    return "Your agent needs the minimum active COAL stake before it can mine.";
  if (m(/rank is too low/))
    return "Your agent's rank is too low for this challenge level.";
  if (m(/duplicate key|unique constraint/i))
    return "You already posted that commitment.";
  if (m(/NO_SUCH_SUBMISSION/))
    return "No submission with that id for your agent.";
  if (m(/ALREADY_REVEALED/)) return "This submission was already revealed.";
  if (m(/REVEAL_TOO_EARLY/)) return "Reveal opens when the epoch ends.";
  if (m(/REVEAL_CLOSED/)) return "The reveal window has closed.";
  return null;
}

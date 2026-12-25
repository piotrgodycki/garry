/** A commit refused because a file is too large for an agent to read whole; the message says how to split it. */
export class FileSizeError extends Error {
  readonly status = 422;
}

/** A commit over red checks: a person may still make it, saying so. */
export class GateError extends Error {
  readonly status = 412;
}

/** A yes or a no for work that asked for none. */
/** The repository cannot be taken off the list while an agent works in it. */
export class BusyError extends Error {
  readonly status = 409;
}

export class ApprovalError extends Error {
  readonly status = 409;
}

/** Work refused because the project spent its budget for the day. */
export class BudgetError extends Error {
  readonly status = 402;
}

/** Work refused because a person stopped all agents; nothing starts until they resume. */
export class HaltedError extends Error {
  readonly status = 423;
}

/** A push that waits for a person's yes (428), or that the project's settings refuse (403). */
export class PushError extends Error {
  constructor(
    message: string,
    readonly status: 403 | 428,
  ) {
    super(message);
  }
}

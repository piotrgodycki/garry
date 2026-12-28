/** A step with a local project that cannot be taken, with the HTTP status that says why. */
export class LocalError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

/** Two pieces of accepted work changed the same lines; the person decides who settles it. */
export class ConflictError extends LocalError {
  constructor(readonly files: string[]) {
    super(`this work and what was accepted before it change the same lines in ${files.join(", ")}`, 409);
  }
}

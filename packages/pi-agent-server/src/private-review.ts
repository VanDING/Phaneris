type ReviewCommand = { action?: string; taskId?: string; goalId?: string }

/** Count actual Host tool receipts. Provider context may be rebuilt after every call. */
export class PrivateReviewAttempts {
  private runId?: string
  private failures = new Map<string, string[]>()

  record(runId: string, command: ReviewCommand | undefined, error?: string): void {
    if (!command?.action) return
    if (this.runId !== runId) {
      this.runId = runId
      this.failures.clear()
    }
    const key = JSON.stringify([command.action, command.taskId ?? command.goalId ?? null])
    if (error === undefined) {
      this.failures.delete(key)
      return
    }
    const reasons = this.failures.get(key) ?? []
    reasons.push(error.slice(0, 1500))
    this.failures.set(key, reasons)
  }

  blocker(runId: string | undefined): string | undefined {
    if (!runId || runId !== this.runId) return
    for (const reasons of this.failures.values()) {
      const last = reasons.at(-1)!
      if (reasons.length >= 6 || reasons.filter(reason => reason === last).length >= 3) return last
    }
  }
}

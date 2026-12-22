/** Remembers recent results in memory, so nothing restricted is written to disk. */
export class Cache<T> {
  readonly #entries = new Map<string, { value: T; expires: number }>();
  readonly #max: number;
  readonly #ttl: number;

  constructor(max: number, minutes: number) {
    this.#max = max;
    this.#ttl = minutes * 60_000;
  }

  get(key: unknown[]): T | undefined {
    const id = JSON.stringify(key);
    const entry = this.#entries.get(id);
    if (!entry) return undefined;
    this.#entries.delete(id);
    if (entry.expires < Date.now()) return undefined;
    this.#entries.set(id, entry); // move to the end: the oldest unused entry is dropped first
    return entry.value;
  }

  set(key: unknown[], value: T): void {
    this.#entries.set(JSON.stringify(key), { value, expires: Date.now() + this.#ttl });
    if (this.#entries.size > this.#max) this.#entries.delete(this.#entries.keys().next().value!);
  }
}

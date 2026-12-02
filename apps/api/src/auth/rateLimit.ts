/**
 * Limitador de falhas em memória (por instância). Suficiente para frear
 * força-bruta casual; em produção multi-instância o ideal é um store
 * compartilhado (Vercel KV / Supabase).
 */
export class FailureLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max = 8,
    private readonly windowMs = 15 * 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  isBlocked(key: string): boolean {
    const hit = this.hits.get(key);
    if (!hit) return false;
    if (hit.resetAt <= this.now()) {
      this.hits.delete(key);
      return false;
    }
    return hit.count >= this.max;
  }

  fail(key: string): void {
    const t = this.now();
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + this.windowMs });
    } else {
      hit.count += 1;
    }
    if (this.hits.size > 5000) this.prune(t);
  }

  clear(key: string): void {
    this.hits.delete(key);
  }

  private prune(t: number): void {
    for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
  }
}

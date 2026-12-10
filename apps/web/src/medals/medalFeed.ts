import { MEDAL_CATALOG, medalsLive } from "@afd/economy";
import { fetchMedals, fetchRecord, onMedalNews } from "../api/economyClient";

/** Uma medalha esperando a vez de aparecer na tela. */
export interface MedalPop {
  key: number;
  id: string;
  /** Quantas a conta tem com esta; null quando não se sabe. */
  count: number | null;
}

let queue: readonly MedalPop[] = [];
let nextKey = 1;
const listeners = new Set<() => void>();

function publish(next: readonly MedalPop[]): void {
  queue = next;
  listeners.forEach((l) => l());
}

export const medalFeed = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  snapshot: (): readonly MedalPop[] => queue,
  push(id: string, count: number | null = null): void {
    if (!MEDAL_CATALOG.some((m) => m.id === id)) return;
    publish([...queue, { key: nextKey++, id, count }]);
  },
  /** Tira da fila a que acabou de passar. */
  done(key: number): void {
    publish(queue.filter((p) => p.key !== key));
  },
};

/** `token:medalha` já mostradas nesta aba, para não animar duas vezes. */
const shown = new Set<string>();

/** Confirmação do servidor: anima só o que ainda não passou. */
function announce(token: string, id: string, count: number | null): void {
  const key = `${token}:${id}`;
  if (shown.has(key)) return;
  shown.add(key);
  medalFeed.push(id, count);
}

// Qualquer resposta da API (compra, missão, partida) pode trazer medalha nova.
onMedalNews((token, ids, total) => {
  ids.forEach((id, i) => announce(token, id, total ? total - (ids.length - 1 - i) : null));
});

/**
 * Acompanha uma partida: sabe o que a conta já tinha, avisa em pleno voo o que
 * for cumprido e não repete quando o servidor confirmar.
 */
export class MedalWatch {
  private have = new Set<string>();
  private career: { kills: number; missiles: number } | null = null;
  private seen = "";
  private token: string | null;
  /** Resolve quando a foto de antes da partida chegou (ou falhou). */
  private baseline: Promise<void> = Promise.resolve();
  private known = false;

  constructor(token: string | null) {
    this.token = token;
    if (!token) return;
    this.baseline = Promise.all([fetchMedals(token), fetchRecord(token)])
      .then(([medals, record]) => {
        for (const m of medals) if (m.unlocked) this.have.add(m.id);
        this.career = { kills: record.career.kills, missiles: record.career.missiles };
        this.known = true;
      })
      .catch(() => {
        /* sem a foto, só o aviso do servidor aparece */
      });
  }

  /** Chamado a cada quadro; só faz conta quando os números mudam. */
  live(kills: number, missiles: number): void {
    if (!this.career) return;
    const mark = `${kills}/${missiles}`;
    if (mark === this.seen) return;
    this.seen = mark;
    const reached = medalsLive({
      kills,
      missiles,
      careerKills: this.career.kills,
      careerMissiles: this.career.missiles,
    });
    // Em voo o servidor ainda não sabe: mostra já e marca para não repetir.
    for (const id of reached) {
      if (this.have.has(id)) continue;
      this.have.add(id);
      shown.add(`${this.token}:${id}`);
      medalFeed.push(id, this.have.size);
    }
  }

  award(ids: readonly string[]): void {
    for (const id of ids) {
      if (this.have.has(id) || !this.token) continue;
      this.have.add(id);
      announce(this.token, id, this.known ? this.have.size : null);
    }
  }

  /**
   * Partida decidida fora do navegador (TvT): pergunta ao servidor o que mudou.
   * O resultado pode demorar a ser gravado, então tenta mais de uma vez.
   */
  async refresh(delaysMs: readonly number[] = [600, 2500, 5000]): Promise<void> {
    await this.baseline;
    if (!this.token || !this.known) return;
    for (const delay of delaysMs) {
      await new Promise((r) => setTimeout(r, delay));
      try {
        const medals = await fetchMedals(this.token);
        this.award(medals.filter((m) => m.unlocked).map((m) => m.id));
      } catch {
        /* tenta de novo */
      }
    }
  }
}

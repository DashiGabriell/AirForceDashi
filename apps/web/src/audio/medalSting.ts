/** Instante do impacto da medalha, em segundos (a animação usa o mesmo). */
export const MEDAL_IMPACT_SEC = 0.38;

/**
 * Toque da medalha: ar subindo, pancada grave, metal e um acorde que brilha.
 * Recebe o contexto para servir tanto ao jogo quanto a um render offline.
 */
export function scheduleMedalSting(ctx: BaseAudioContext, out: AudioNode, at: number): void {
  const hit = at + MEDAL_IMPACT_SEC;
  // Volume geral com folga: as camadas somam no impacto.
  const bus = ctx.createGain();
  bus.gain.value = 0.62;
  bus.connect(out);
  const env = (peak: number, start: number, attack: number, decay: number): GainNode => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(peak, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + attack + decay);
    g.connect(bus);
    return g;
  };
  const tone = (type: OscillatorType, freq: number, start: number, stop: number, g: GainNode) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, start);
    o.connect(g);
    o.start(start);
    o.stop(stop);
    return o;
  };

  // Ruído filtrado: o "whoosh" antes do impacto e o estalo nele.
  const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const hiss = (type: BiquadFilterType, from: number, to: number, start: number, dur: number, g: GainNode) => {
    const src = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    src.buffer = noise;
    f.type = type;
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(from, start);
    f.frequency.exponentialRampToValueAtTime(to, start + dur);
    src.connect(f);
    f.connect(g);
    src.start(start);
    src.stop(start + dur);
  };
  hiss("bandpass", 300, 5200, at, MEDAL_IMPACT_SEC, env(0.28, at, MEDAL_IMPACT_SEC - 0.04, 0.08));
  hiss("highpass", 2600, 5000, hit, 0.12, env(0.3, hit, 0.004, 0.1));

  const boom = tone("sine", 150, hit, hit + 0.6, env(0.8, hit, 0.006, 0.5));
  boom.frequency.exponentialRampToValueAtTime(42, hit + 0.32);

  // Parciais fora da série harmônica: som de chapa de metal.
  for (const [freq, peak, decay] of [[523, 0.12, 0.5], [1187, 0.09, 0.36], [1973, 0.06, 0.26], [3137, 0.04, 0.18]] as const) {
    tone("triangle", freq, hit, hit + decay + 0.1, env(peak, hit, 0.003, decay));
  }

  // Ré maior com nona, notas em cascata.
  [587.33, 739.99, 880, 1174.66, 1318.51].forEach((freq, i) => {
    const start = hit + 0.1 + i * 0.055;
    tone("sine", freq, start, start + 1.4, env(0.11, start, 0.012, 1.3));
    tone("sine", freq * 2.003, start, start + 0.8, env(0.025, start, 0.012, 0.7));
  });
}

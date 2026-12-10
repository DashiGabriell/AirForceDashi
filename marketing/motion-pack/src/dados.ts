// Textos e números que aparecem nos vídeos. Mude aqui e todos acompanham.

export const MARCA = {
  link: "airforcedashi.vercel.app",
  /** Ex.: "@airforcedashi". Vazio = não aparece. */
  arroba: "@airforcedashi",
};

export const AERONAVES: ReadonlyArray<[id: string, nome: string, geracao: string]> = [
  ["f22", "F-22 RAPTOR", "5ª geração"],
  ["f35", "F-35 LIGHTNING II", "5ª geração"],
  ["su57", "SU-57 FELON", "5ª geração"],
  ["yf23", "YF-23 BLACK WIDOW", "5ª geração"],
  ["b2", "B-2 SPIRIT", "5ª geração"],
  ["typhoon", "EUROFIGHTER TYPHOON", "4.5ª geração"],
  ["rafale", "RAFALE M", "4.5ª geração"],
  ["gripen", "JAS 39 GRIPEN", "4.5ª geração"],
  ["su35", "SU-35", "4.5ª geração"],
  ["su34", "SU-34 FULLBACK", "4.5ª geração"],
  ["mig35", "MIG-35", "4.5ª geração"],
  ["fa18", "F/A-18F SUPER HORNET", "4.5ª geração"],
  ["f2", "MITSUBISHI F-2", "4.5ª geração"],
  ["f15", "F-15 EAGLE", "4ª geração"],
  ["f16", "F-16 FALCON", "4ª geração"],
  ["f14", "F-14 TOMCAT", "4ª geração"],
  ["mirage2000", "MIRAGE 2000", "4ª geração"],
  ["mig29", "MIG-29", "4ª geração"],
  ["f4", "F-4 PHANTOM II", "3ª geração"],
  ["a10", "A-10 THUNDERBOLT II", "Apoio"],
  ["u2", "U-2 DRAGON LADY", "Apoio"],
];

export const MODOS = [
  { icone: "checkpoint", nome: "CHECKPOINT", frase: "Atravesse os anéis antes do tempo zerar", selo: "30 níveis + circuito urbano", arte: "art/checkpoint.png" },
  { icone: "anti-drone", nome: "ANTI-DRONE", frase: "Derrube as ondas antes que elas passem", selo: "30 níveis", arte: "art/antidrone.png" },
  { icone: "tiro-ao-alvo", nome: "TIRO AO ALVO", frase: "Treine mira, trava e disparo", selo: "30 níveis", arte: "art/tiro_alvo.png" },
  { icone: "ataque", nome: "ATAQUE", frase: "Destrua alvos no solo contra o relógio", selo: "10 níveis", arte: "art/ataque.jpg" },
  { icone: "time-vs-time", nome: "TIME VS TIME", frase: "Primeiro a 10 abates ou quem abater mais em 10 min", selo: "4 vs 4 online", arte: "art/tvt.jpg" },
  { icone: "voo-livre", nome: "VOO LIVRE", frase: "Explore os mapas sem pressa", selo: "sem tempo, sem ranking", arte: "art/voo_livre.jpg" },
] as const;

export const PATENTES = [
  "00-recruta", "01-cadete", "02-aspirante", "03-segundo-tenente", "04-primeiro-tenente",
  "05-capitao", "06-major", "07-tenente-coronel", "08-coronel", "09-brigadeiro",
];

export const MEDALHAS = [
  "first_flight", "ten_kills", "antidrone_ace", "checkpoint_clear", "tvt_ace", "tvt_win_50",
  "kills_2000", "missiles_1000", "fleet_all", "flight_25h", "pioneer", "rank_46",
  "mastery_5x5", "wins_100", "daily_30", "tvt_flawless",
];

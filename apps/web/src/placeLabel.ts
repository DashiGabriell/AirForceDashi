/**
 * Nomes de exibição (PT) dos pontos de interesse. Os nomes em game-core são
 * chaves estáveis (testes, spawn); a UI traduz aqui.
 */
const PLACE_LABEL_PT: Record<string, string> = {
  "Dashi AFB": "Base Aérea Dashi",
  "Main Apron": "Pátio Principal",
  "Hangar Row": "Linha de Hangares",
  "Fuel Depot": "Depósito de Combustível",
  "Ammo Dump": "Paiol de Munição",
  "Admin Compound": "Complexo Administrativo",
  Helipads: "Helipontos",
  "Control Tower": "Torre de Controle",
  "Crater Peak": "Pico da Cratera",
  "North Radar": "Radar Norte",
  Lighthouse: "Farol",
  "West Chain": "Arquipélago Oeste",
  "SE Ridge": "Serra Sudeste",
  "NE Village": "Vila Nordeste",
  "Carrier Anchorage": "Fundeadouro do Porta-aviões",
};

export function placeLabel(name: string): string {
  return PLACE_LABEL_PT[name] ?? name;
}

import { ApiError } from "./economyClient";

/** Mensagem pronta para a UI: nunca o código cru do servidor. */
export interface FriendlyError {
  code: string;
  title: string;
  detail?: string;
}

const BY_CODE: Record<string, Omit<FriendlyError, "code">> = {
  insufficient_credits: {
    title: "Créditos insuficientes",
    detail: "Ganhe créditos em missões e operações.",
  },
  insufficient_dc: {
    title: "Dashi Coins insuficientes",
    detail: "Recarregue Dashi Coins na Loja.",
  },
  already_owned: { title: "Você já possui este item" },
  already_premium: { title: "Você já tem o Passe Premium" },
  already_claimed: { title: "Recompensa já resgatada" },
  not_claimable: { title: "Ainda não dá para resgatar", detail: "Complete o objetivo primeiro." },
  not_owned: { title: "Item não está no seu inventário" },
  starter_owned: { title: "Esta oferta já foi usada nesta conta" },
  account_required: {
    title: "Conta necessária",
    detail: "Cadastre um e-mail em Configurações para pagar com Pix ou cartão.",
  },
  checkout_unconfigured: {
    title: "Pagamento indisponível",
    detail: "A loja ainda não está recebendo pagamentos.",
  },
  checkout_failed: {
    title: "Não foi possível abrir o pagamento",
    detail: "Tente de novo em instantes.",
  },
  checkout_disabled: {
    title: "Checkout ainda não habilitado",
    detail: "Ative o checkout integrado na conta InfinitePay.",
  },
  checkout_limited: {
    title: "Muitas tentativas",
    detail: "Espere alguns minutos e tente de novo.",
  },
  invalid_price: { title: "Preço indisponível" },
  premium_required: { title: "Exclusivo do Passe Premium" },
  level_locked: { title: "Nível ainda bloqueado" },
  shop_disabled: { title: "Loja temporariamente fechada" },
  combat_item_forbidden: { title: "Item de combate indisponível nesta loja" },
  unknown_aircraft: { title: "Aeronave indisponível" },
  unknown_item: { title: "Item indisponível" },
  unknown_offer: { title: "Oferta indisponível" },
  offer_expired: {
    title: "Esta oferta saiu da vitrine",
    detail: "A vitrine foi renovada. Veja as ofertas de agora.",
  },
  unknown_pack: { title: "Pacote indisponível" },
  unauthorized: {
    title: "Sessão expirada",
    detail: "Entre de novo na sua conta.",
  },
  network: {
    title: "Sem conexão com o servidor",
    detail: "Verifique a internet e tente de novo.",
  },
};

export function friendlyError(e: unknown, fallback = "Não foi possível concluir"): FriendlyError {
  const code =
    e instanceof ApiError ? e.code : e instanceof Error ? e.message : "";
  const known = BY_CODE[code];
  if (known) return { code, ...known };
  if (e instanceof ApiError && e.status === 401) return { code, ...BY_CODE.unauthorized! };
  if (e instanceof ApiError && e.status >= 500) {
    return { code, title: "Servidor indisponível", detail: "Tente de novo em instantes." };
  }
  return { code, title: fallback };
}

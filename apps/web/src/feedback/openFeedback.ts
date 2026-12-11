/**
 * Abre o formulário de feedback de qualquer lugar: botão da faixa de aviso ou
 * o link `…/#feedback` (para mandar no Discord, no WhatsApp etc.).
 */
export const FEEDBACK_HASH = "#feedback";

let open = typeof location !== "undefined" && location.hash === FEEDBACK_HASH;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (open === next) return;
  open = next;
  for (const l of listeners) l();
}

export const openFeedback = () => set(true);

export function closeFeedback() {
  set(false);
  // Tira o #feedback para um recarregar não reabrir o formulário.
  if (location.hash === FEEDBACK_HASH) history.replaceState(null, "", location.pathname + location.search);
}

export const feedbackIsOpen = () => open;

export function subscribeFeedback(l: () => void) {
  listeners.add(l);
  const onHash = () => {
    if (location.hash === FEEDBACK_HASH) set(true);
  };
  window.addEventListener("hashchange", onHash);
  return () => {
    listeners.delete(l);
    window.removeEventListener("hashchange", onHash);
  };
}

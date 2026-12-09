import type { EconomyStore } from "@afd/economy";

/** Tira o jogador da memória para a próxima leitura vir do banco. */
export function releasePlayerCache(store: EconomyStore, playerId: string, orderNsu: string): void {
  const account = store.accounts.get(playerId);
  if (account) {
    store.tokens.delete(account.token);
    if (account.email) store.emails.delete(account.email);
  }
  for (const mail of store.personalMail.get(playerId) ?? []) store.pendingMailIds.delete(mail.id);
  store.accounts.delete(playerId);
  store.wallets.delete(playerId);
  store.txs = store.txs.filter((t) => t.playerId !== playerId);
  store.progression.delete(playerId);
  store.aircraft.delete(playerId);
  store.inventory.delete(playerId);
  store.decals.delete(playerId);
  store.operations.delete(playerId);
  store.mastery.delete(playerId);
  store.medals.delete(playerId);
  store.seasons.delete(playerId);
  store.personalMail.delete(playerId);
  store.cpUnlocked.delete(playerId);
  store.challenges.delete(playerId);
  store.removedAircraft.delete(playerId);
  store.daily.delete(playerId);
  store.mailState.delete(playerId);
  store.settings.delete(playerId);
  store.records.delete(playerId);
  store.opSets.delete(playerId);
  store.grantIds.delete(`ipay_${orderNsu}`);
  store.grantIds.delete(`ipay_refund_${orderNsu}`);
}

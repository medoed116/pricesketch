export const idmSnapshotKey = 'pricesketch.diagnostics.structural-idm.v1';
let snapshot: (() => object) | undefined;

export function registerIdmSnapshot(read: () => object) { snapshot = read; }

/** Снимок по жесту пользователя, без записи на каждом кадре графика. */
export function saveIdmSnapshot() {
  if (snapshot) localStorage.setItem(idmSnapshotKey, JSON.stringify(snapshot()));
}

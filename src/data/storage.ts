export interface StorageInfo { used: number; quota: number; persisted: boolean | null }
export async function storageInfo(): Promise<StorageInfo> {
  const e = await navigator.storage?.estimate?.().catch(() => null)
  const persisted = (await navigator.storage?.persisted?.().catch(() => null)) ?? null
  return { used: e?.usage ?? 0, quota: e?.quota ?? 0, persisted }
}
/** Safari decides silently; it usually agrees for apps on the Home Screen. */
export async function requestPersistence(): Promise<boolean> {
  try { return (await navigator.storage.persisted()) || (await navigator.storage.persist()) } catch { return false }
}

interface PromiseCache<K, T> {
  get(key: K): Promise<T> | undefined;
  set(key: K, value: Promise<T>): unknown;
  delete(key: K): unknown;
}

/** 同一个 key 只加载一次，几处同时要就共用。失败的不留，下次要时重新加载。 */
export function loadOnce<K, T>(cache: PromiseCache<K, T>, key: K, load: () => Promise<T>): Promise<T> {
  const known = cache.get(key);
  if (known) return known;
  const loading = load();
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  return loading;
}

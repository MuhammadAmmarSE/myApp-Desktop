// A small cache that keeps the last `max` things used: one read again moves to the front, and the
// one used longest ago goes when a new one comes in.
export function lruCache<K, V>(max: number) {
  const m = new Map<K, V>();
  return {
    get(k: K): V | undefined {
      if (!m.has(k)) return undefined;
      const v = m.get(k) as V;
      m.delete(k);
      m.set(k, v);
      return v;
    },
    set(k: K, v: V) {
      m.delete(k);
      m.set(k, v);
      while (m.size > max) m.delete(m.keys().next().value as K);
    },
    delete(k: K) {
      m.delete(k);
    },
    get size() {
      return m.size;
    },
  };
}

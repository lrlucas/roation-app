/**
 * Utilidades de concurrencia compartidas por los análisis que hacen muchas
 * consultas a WarcraftLogs. No saben nada de WoW ni de la API: son genéricas a
 * propósito para poder reutilizarlas en cualquier análisis futuro.
 */

/**
 * Reintenta con backoff lineal. La API de WCL devuelve 502 de forma
 * intermitente, y un análisis que encadena ~20 consultas se cae entero por un
 * fallo puntual si no se reintenta.
 */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (i < attempts - 1) {
        await new Promise(resolve => setTimeout(resolve, 600 * (i + 1)));
      }
    }
  }
  throw lastError;
}

/**
 * Recorre `items` en tandas de `size`, en paralelo dentro de cada tanda.
 * Mantener la tanda pequeña evita que WCL empiece a devolver 429/502.
 *
 * `onProgress` recibe cuántos elementos se han completado, para poder pintar
 * una barra de progreso sin que el llamante lleve la cuenta.
 */
export async function mapInBatches<T, R>(
  items: T[],
  size: number,
  fn: (item: T, index: number) => Promise<R>,
  onProgress?: (done: number, total: number) => void,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size);
    const results = await Promise.all(batch.map((item, j) => fn(item, i + j)));
    out.push(...results);
    onProgress?.(Math.min(i + size, items.length), items.length);
  }
  return out;
}

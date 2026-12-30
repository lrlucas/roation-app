/**
 * Caché genérica con TTL sobre Firestore.
 *
 * Los análisis de esta app son caros (decenas de consultas a WarcraftLogs para
 * un solo Top 20) pero sus datos son inmutables en la práctica: los rankings de
 * un parche ya cerrado no cambian. El patrón «mira la caché, si no está calcula
 * y guarda» se repetía copiado en cada vista, así que vive aquí una sola vez.
 *
 * No sabe qué guarda: el llamante elige colección, id de documento y tipo.
 */
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../api/firebase';

/** Firestore rechaza `undefined`; lo normalizamos a null antes de escribir. */
export function stripUndefined(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = stripUndefined(inner);
    }
    return out;
  }
  return value;
}

/** Envoltorio que se guarda realmente en Firestore. */
interface CacheEnvelope<T> {
  payload: T;
  fetchedAt: string;
  expiresAt: string;
}

export interface CacheHit<T> {
  payload: T;
  /** ISO del momento en que se calculó el análisis guardado. */
  fetchedAt: string;
}

/**
 * Lee una entrada viva de la caché. Devuelve null si no existe, si está
 * caducada o si Firestore falla — un problema de caché nunca debe tumbar el
 * análisis, solo obligar a recalcularlo.
 */
export async function readCache<T>(
  collection: string,
  docId: string,
): Promise<CacheHit<T> | null> {
  try {
    const snap = await getDoc(doc(db, collection, docId));
    if (!snap.exists()) return null;

    const data = snap.data() as Partial<CacheEnvelope<T>>;
    if (!data?.payload) return null;
    if (data.expiresAt && new Date(data.expiresAt).getTime() < Date.now()) return null;

    return { payload: data.payload as T, fetchedAt: data.fetchedAt ?? '' };
  } catch {
    return null;
  }
}

/**
 * Guarda el resultado de un análisis. Devuelve un aviso legible si la escritura
 * falla (reglas de Firestore, cuota) en lugar de lanzar: el usuario ya tiene su
 * análisis en pantalla, solo se queda sin cachear.
 */
export async function writeCache<T>(
  collection: string,
  docId: string,
  payload: T,
  ttlDays: number,
): Promise<string | null> {
  const fetchedAt = new Date();
  const expiresAt = new Date(fetchedAt);
  expiresAt.setDate(fetchedAt.getDate() + ttlDays);

  try {
    await setDoc(
      doc(db, collection, docId),
      stripUndefined({
        payload,
        fetchedAt: fetchedAt.toISOString(),
        expiresAt: expiresAt.toISOString(),
      }) as Record<string, unknown>,
    );
    return null;
  } catch (err) {
    return `El análisis se calculó pero no se pudo guardar en caché: ${
      err instanceof Error ? err.message : String(err)
    }`;
  }
}

const KEY = 'visitor_id';

/**
 * Identificador aleatorio de este navegador. Separa el historial de pulls de
 * cada visitante: las reglas de Firestore no dejan listar los ids, así que solo
 * quien conoce el suyo puede leer su historial. No es una cuenta: al borrar los
 * datos del navegador se empieza de cero.
 */
export function getVisitorId(): string {
  let id = localStorage.getItem(KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(KEY, id);
  }
  return id;
}

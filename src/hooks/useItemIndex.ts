/**
 * Resuelve nombre e icono de una lista de ids de objeto.
 *
 * Pensado para las gemas, que WCL devuelve solo como id, pero sirve para
 * cualquier objeto. La petición va en lote y `fetchItems` memoriza por id, así
 * que volver a pedir los mismos no cuesta nada.
 */
import { useEffect, useState } from 'react';
import { fetchItems } from '../api/warcraftlogs';
import type { GameItem } from '../api/warcraftlogs';

export type ItemIndex = Record<number, GameItem>;

export function useItemIndex(ids: number[]): { items: ItemIndex; loading: boolean } {
  const [items, setItems] = useState<ItemIndex>({});
  const [loading, setLoading] = useState(false);

  // Los ids llegan en un array nuevo en cada render; se compara por contenido
  // para no entrar en un bucle de peticiones.
  const key = [...new Set(ids)].sort((a, b) => a - b).join(',');

  useEffect(() => {
    const wanted = key ? key.split(',').map(Number) : [];
    if (wanted.length === 0) {
      setItems({});
      return;
    }

    let cancelled = false;
    setLoading(true);
    fetchItems(wanted)
      .then(result => {
        if (!cancelled) setItems(result);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [key]);

  return { items, loading };
}

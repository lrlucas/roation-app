/**
 * Número de tarjeta, para poder referirse a una de un vistazo («mira la 4»).
 *
 * La numeración es **posicional**, no fija por tipo de tarjeta: varias son
 * condicionales (sin gemas no hay tarjeta de gemas, sin log propio no hay
 * comparación), y lo que interesa es contar de arriba abajo lo que se ve en
 * pantalla. Por eso quien pinta decide el número en orden de render, en vez de
 * llevar cada tarjeta uno cosido.
 */
import React from 'react';

const BADGE: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 22,
  height: 22,
  borderRadius: 6,
  marginRight: 9,
  backgroundColor: '#1e293b',
  border: '1px solid #334155',
  color: '#94a3b8',
  fontSize: 12,
  fontWeight: 700,
  fontVariantNumeric: 'tabular-nums',
  verticalAlign: 'middle',
  flexShrink: 0,
};

export function CardNumber({ n, style }: { n: number; style?: React.CSSProperties }) {
  return (
    <span aria-hidden style={{ ...BADGE, ...style }}>
      {n}
    </span>
  );
}

/**
 * Reparte números en orden de render. `take()` devuelve el siguiente y
 * `skip()` no consume ninguno, para las tarjetas que no se pintan.
 */
export function cardCounter(start = 1) {
  let next = start;
  return {
    take: () => next++,
    /** Número solo si la tarjeta se va a pintar; si no, null y no gasta turno. */
    takeIf: (shown: boolean) => (shown ? next++ : null),
    get count() {
      return next - start;
    },
  };
}

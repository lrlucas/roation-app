/**
 * Iconos y chips de objeto, compartidos por los paneles del análisis.
 *
 * Viven aquí y no dentro de un panel porque la resolución de nombre e icono
 * (`useItemIndex` → `gameData.item`) la necesitan tanto el Top N como la
 * comparación, y el enlace a Wowhead es el mismo en los dos sitios.
 */
import React from 'react';
import type { ItemIndex } from '../hooks/useItemIndex';

/** URL del icono en el CDN de Wowhead; cae al interrogante si no hay archivo. */
export function iconUrl(icon: string | null | undefined): string {
  const file = icon && icon.trim() !== '' ? icon : 'inv_misc_questionmark.jpg';
  return `https://wow.zamimg.com/images/wow/icons/large/${file.toLowerCase()}`;
}

export function ItemImage({
  icon,
  size = 18,
  alt = '',
}: {
  icon: string | null | undefined;
  size?: number;
  alt?: string;
}) {
  return (
    <img
      src={iconUrl(icon)}
      alt={alt}
      style={{ width: size, height: size, borderRadius: 3, display: 'block', flexShrink: 0 }}
      onError={e => {
        (e.target as HTMLImageElement).src = iconUrl(null);
      }}
    />
  );
}

/**
 * Chip con icono, nombre y enlace a Wowhead. El nombre sale de `name` si la
 * fuente lo trae, si no de `items` (lo que resolvió la API) y, en último
 * término, del propio id: las gemas y los encantamientos llegan solo como id.
 */
export function ItemChip({
  id,
  name,
  items,
  size = 16,
  color = '#cbd5e1',
  style,
  suffix,
}: {
  id: number;
  name?: string | null;
  items?: ItemIndex;
  size?: number;
  color?: string;
  style?: React.CSSProperties;
  suffix?: React.ReactNode;
}) {
  const resolved = items?.[id];
  const label = name ?? resolved?.name ?? `#${id}`;
  return (
    <a
      href={`https://www.wowhead.com/item=${id}`}
      target="_blank"
      rel="noreferrer"
      title={label}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        color,
        textDecoration: 'none',
        ...style,
      }}
    >
      <ItemImage icon={resolved?.icon} size={size} />
      <span>{label}</span>
      {suffix}
    </a>
  );
}

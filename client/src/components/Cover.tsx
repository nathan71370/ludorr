import { useState } from 'react';
import type { Game } from '../types.ts';

export function coverUrl(id: string | null): string | null {
  if (!id) return null;
  if (id.startsWith('steam:')) return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id.slice(6)}/library_600x900.jpg`;
  return `https://images.igdb.com/igdb/image/upload/t_cover_big/${id}.jpg`;
}

/** Teinte stable tirée du nom : chaque jeu sans jaquette garde la sienne. */
function hue(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return h;
}

/** Jaquette au format 3:4. Sans image (ou si elle ne charge pas) : un dos de boîte coloré avec le titre. */
export function Cover({ game, eager }: { game: Pick<Game, 'name' | 'coverImageId'>; eager?: boolean }) {
  const url = coverUrl(game.coverImageId);
  const [broken, setBroken] = useState(false);
  if (!url || broken) {
    return (
      <div className="cover cover-blank" style={{ '--h': hue(game.name) } as React.CSSProperties} aria-hidden="true">
        <span>{game.name}</span>
      </div>
    );
  }
  return <img className="cover" src={url} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setBroken(true)} />;
}

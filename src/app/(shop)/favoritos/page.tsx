import { BackLink } from '@/components/ui/BackLink';

import { FavoritesView } from './FavoritesView';
import './favoritos.css';

export default function FavoritesPage() {
  return (
    <FavoritesView
      backLink={<BackLink href="/conta">Área do cliente</BackLink>}
      title={
        <h1 className="font-display text-[1.9rem] leading-[1.05] font-normal tracking-[-0.015em] text-ink sm:text-4xl">
          Favoritos
        </h1>
      }
    />
  );
}

import { IconStarSolid } from '@/components/ui/Icon';

interface Props {
  value: number; // 0-5, aceita decimal para média
  size?: number;
  className?: string;
}

export function StarRating({ value, size = 14, className = '' }: Props) {
  return (
    <div
      role="img"
      className={`inline-flex items-center gap-0.5 ${className}`}
      aria-label={`${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} de 5 estrelas`}
    >
      {Array.from({ length: 5 }).map((_, i) => {
        const fill = Math.max(0, Math.min(1, value - i));
        return (
          <span key={i} className="relative inline-block" style={{ width: size, height: size }}>
            <IconStarSolid size={size} className="absolute inset-0 text-mist" />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <IconStarSolid size={size} className="text-clay" />
            </span>
          </span>
        );
      })}
    </div>
  );
}

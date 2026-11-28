import type { CategoryResponse } from '@time-tracker/shared';
import { categoryColors } from './category-appearance';

export function CategoryColorDot({ color }: { color?: CategoryResponse['color'] }) {
  if (!color) return null;
  const { label, hex } = categoryColors[color];
  return (
    <span
      role="img"
      aria-label={label}
      className="size-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: hex }}
    />
  );
}

import type { TagResponse } from '@time-tracker/shared';
import { tagColors } from './tag-colors';

export function TagColorDot({ color }: { color?: TagResponse['color'] }) {
  if (!color) return null;
  const { label, hex } = tagColors[color];
  return (
    <span
      role="img"
      aria-label={label}
      className="size-2.5 shrink-0 rounded-full"
      style={{ backgroundColor: hex }}
    />
  );
}

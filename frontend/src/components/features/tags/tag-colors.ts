import type { TagResponse } from '@time-tracker/shared';

export const tagColors = {
  blue: { label: 'Modrá', hex: '#367ff0' },
  orange: { label: 'Oranžová', hex: '#f59e0b' },
  green: { label: 'Zelená', hex: '#10b981' },
  red: { label: 'Červená', hex: '#ef4444' },
  purple: { label: 'Fialová', hex: '#8b5cf6' },
  pink: { label: 'Růžová', hex: '#ec4899' },
  gray: { label: 'Šedá', hex: '#6b7280' },
} satisfies Record<TagResponse['color'], { label: string; hex: string }>;

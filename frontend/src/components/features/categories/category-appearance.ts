import {
  BriefcaseBusiness,
  CalendarDays,
  CircleDot,
  Dumbbell,
  Folder,
  GraduationCap,
  Monitor,
} from 'lucide-react';
import type { CategoryResponse } from '@time-tracker/shared';

export const categoryColors = {
  green: { label: 'Zelená', hex: '#50735d' },
  sage: { label: 'Šalvějová', hex: '#c5d0bd' },
  sand: { label: 'Béžová', hex: '#ecdec8' },
  gold: { label: 'Zlatá', hex: '#c58e36' },
  blue: { label: 'Modrá', hex: '#9ebce2' },
  purple: { label: 'Fialová', hex: '#b99bd9' },
  pink: { label: 'Růžová', hex: '#db8aa2' },
  red: { label: 'Červená', hex: '#ca4146' },
  gray: { label: 'Šedá', hex: '#6b7280' },
} satisfies Record<CategoryResponse['color'], { label: string; hex: string }>;

export const categoryIcons = {
  folder: { label: 'Složka', icon: Folder },
  calendar: { label: 'Kalendář', icon: CalendarDays },
  dumbbell: { label: 'Činka', icon: Dumbbell },
  briefcase: { label: 'Aktovka', icon: BriefcaseBusiness },
  education: { label: 'Vzdělávání', icon: GraduationCap },
  ball: { label: 'Sportovní míč', icon: CircleDot },
  computer: { label: 'Počítač', icon: Monitor },
} as const;

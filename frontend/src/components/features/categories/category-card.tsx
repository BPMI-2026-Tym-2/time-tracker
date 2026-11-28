import type { CategoryResponse } from '@time-tracker/shared';
import { Card, CardContent } from '@/components/ui/card';
import { categoryColors, categoryIcons } from './category-appearance';

type CategoryCardProps = Pick<CategoryResponse, 'name' | 'color' | 'icon'> & {
  scope?: string;
};

export function CategoryCard({ name, color, icon, scope }: CategoryCardProps) {
  const appearance = categoryColors[color];
  const { icon: Icon, label } = categoryIcons[icon];

  return (
    <Card className="min-w-0 gap-0 overflow-hidden border py-0 shadow-none">
      <CardContent
        className="flex min-w-0 items-start gap-4 border-l-[6px] p-4"
        style={{ borderLeftColor: appearance.hex }}
      >
        <span
          className="text-foreground flex size-11 shrink-0 items-center justify-center rounded-xl"
          title={appearance.label}
          style={{ backgroundColor: appearance.hex + '38' }}
        >
          <Icon role="img" aria-label={label} className="size-6" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-base font-semibold wrap-break-word">{name}</p>
          {scope && <p className="text-muted-foreground text-sm">{scope}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

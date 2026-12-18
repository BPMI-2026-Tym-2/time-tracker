import type { CategoryResponse } from '@time-tracker/shared';
import { Trash2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { TagColorDot } from '../tags/tag-color-dot';
import { tagColors } from '../tags/tag-colors';
import { categoryColors, categoryIcons } from './category-appearance';

type CategoryCardProps = Pick<CategoryResponse, 'name' | 'color' | 'icon'> & {
  scope?: string;
  tags?: CategoryResponse['tags'];
  onDelete?: () => void;
};

export function CategoryCard({ name, color, icon, scope, tags, onDelete }: CategoryCardProps) {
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
          {!!tags?.length && (
            <ul className="flex flex-wrap gap-1.5">
              {tags.map((tag) => (
                <li
                  key={tag.id}
                  className="flex max-w-full min-w-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-sm"
                  style={{ backgroundColor: tagColors[tag.color].hex + '26' }}
                >
                  <TagColorDot color={tag.color} />
                  <span className="min-w-0 wrap-break-word">{tag.name}</span>
                </li>
              ))}
            </ul>
          )}
          {scope && <p className="text-muted-foreground text-sm">{scope}</p>}
        </div>
        {onDelete && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={`Odstranit kategorii ${name}`}
            className="ml-auto text-destructive hover:bg-destructive/10"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

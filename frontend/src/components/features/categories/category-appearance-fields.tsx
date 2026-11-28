import { Check } from 'lucide-react';
import type { CategoryResponse } from '@time-tracker/shared';
import { categoryColors, categoryIcons } from './category-appearance';

interface AppearanceProps {
  color: CategoryResponse['color'];
  icon: CategoryResponse['icon'];
  onColor: (value: CategoryResponse['color']) => void;
  onIcon: (value: CategoryResponse['icon']) => void;
}

export function CategoryAppearanceFields({ color, icon, onColor, onIcon }: AppearanceProps) {
  return (
    <>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">
          Barva kategorie{' '}
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </legend>
        <div className="flex flex-wrap gap-2.5">
          {(Object.keys(categoryColors) as CategoryResponse['color'][]).map((key) => {
            const option = categoryColors[key];
            return (
              <label key={key} className="cursor-pointer">
                <input
                  type="radio"
                  name="category-color"
                  aria-label={option.label}
                  checked={color === key}
                  onChange={() => onColor(key)}
                  className="peer sr-only"
                />
                <span
                  style={{ backgroundColor: option.hex }}
                  className="flex size-10 items-center justify-center rounded-xl border border-black/10 peer-checked:outline-2 peer-checked:outline-offset-2 peer-focus-visible:ring-4"
                >
                  {color === key && (
                    <Check
                      aria-hidden="true"
                      className="size-5 rounded-full bg-white p-0.5 text-black"
                    />
                  )}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">Ikona kategorie</legend>
        <div className="flex flex-wrap gap-2.5">
          {(Object.keys(categoryIcons) as CategoryResponse['icon'][]).map((key) => {
            const { icon: Icon, label } = categoryIcons[key];
            return (
              <label key={key} className="cursor-pointer">
                <input
                  type="radio"
                  name="category-icon"
                  aria-label={label}
                  checked={icon === key}
                  onChange={() => onIcon(key)}
                  className="peer sr-only"
                />
                <span className="border-input text-foreground peer-checked:border-primary peer-checked:bg-muted flex size-10 items-center justify-center rounded-xl border peer-focus-visible:ring-4">
                  <Icon aria-hidden="true" className="size-5" />
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}

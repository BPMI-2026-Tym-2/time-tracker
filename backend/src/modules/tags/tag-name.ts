export const duplicateTagNameMessage = 'Štítek s tímto názvem již existuje';

export function normalizeTagName(name: string) {
  return name.trim().normalize('NFC').toLocaleLowerCase('cs-CZ').normalize('NFC');
}

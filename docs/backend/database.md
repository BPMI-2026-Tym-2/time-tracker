# Databáze

## MongoDB

Lokální MongoDB běží přes Docker Compose jako replica set `rs0`. Replica set
je nutný pro Prisma transakce.

```sh
npm run db:up
npm run db:logs
npm run db:down
```

## Prisma

Databázové schema je v
[backend/prisma/schema.prisma](../../backend/prisma/schema.prisma). Po jeho
změně spusťte:

```sh
npm run generate
```

Prisma Client i generované Prisma/Zod typy zůstávají backend-only. Generované
soubory v `backend/src/generated` se neupravují ručně.

MongoDB nepoužívá Prisma Migrate. Změny uložených dat je potřeba řešit
samostatně podle konkrétního transformačního skriptu nebo jiného migračního
postupu.

## Aktuální model

Schema aktuálně obsahuje model `Task`:

- `id`,
- `title`,
- volitelný `description`,
- `createdAt`.

API response není přímo Prisma model. Převod zajišťuje
`backend/src/modules/tasks/task.mapper.ts`.

### Skupiny

- `Group` – `id`, `name`, `createdAt`, `updatedAt`.
- `GroupMember` – členství uživatele ve skupině: `groupId`, `userId`,
  `role` (`"member"` nebo `"owner"` = zakladatel) a `joinedAt`. Dvojice
  `groupId` + `userId` je unikátní.
- `User.role` – globální role `"user"` (výchozí) nebo `"admin"`. Zdroj pravdy je
  `GlobalRole` v `shared/src/permissions.ts`.

Při smazání skupiny nebo uživatele se příslušná členství smažou automaticky
(`onDelete: Cascade`).

## Migrace unikátních názvů štítků

Každý štítek patří nejvýše jedné kategorii. Názvy se porovnávají v rámci
uživatele nebo skupiny a kategorie. Samostatné štítky mohou zůstat bez
kategorie. Pokud při odebrání z kategorie již existuje volný štítek stejného
názvu, pole `detachedId` zachová obě ID a vazby na aktivity.
Nová prázdná databáze získá indexy při startu backendu.

Pro existující databázi nejdřív vytvořte zálohu a po dobu migrace zastavte
všechny procesy, které do databáze zapisují štítky nebo jejich vazby. Použijte
sestavený backend nové verze a ověřte, kam směřuje `DATABASE_URL` (případně
`backend/.env`). Nejprve spusťte kontrolu bez zápisu:

```sh
npm run db:tag-names --workspace backend
```

Pokud kontrola nahlásí duplicity, vypíše kolekci, rozsah, normalizovaný název
a ID kolidujících dokumentů. Po dohodě s vlastníkem dat upravte názvy tak,
aby byly v daném rozsahu jedinečné, a kontrolu zopakujte. Ponechte původní ID,
aby se zachovaly existující vazby. Skript žádné záznamy nemaže ani neslučuje.

Po úspěšném auditu, stále bez běžících zapisujících procesů, spusťte:

```sh
npm run db:tag-names --workspace backend -- --apply
```

Příkaz znovu provede audit obou kolekcí, doplní pouze `normalizedName`
a vytvoří unikátní indexy. Po přerušení jej lze spustit znovu. Backend
spusťte až po úspěšném dokončení. V produkčním kontejneru lze se stejnou
konfigurací spustit `node backend/dist/scripts/backfill-tag-names.js`
s volitelným přepínačem `--apply`. Účet databáze použitý pro migraci a
start backendu musí smět vytvářet indexy v obou kolekcích.

### Převod vazeb kategorií a štítků na 1:N

Po doplnění názvů a před spuštěním serveru ponechte zápisy zastavené.
Se zálohou databáze a oprávněním měnit indexy spusťte nejdřív audit,
potom převod a znovu audit (výsledek má být `copies: 0`).

```sh
npm run db:category-tags --workspace backend
npm run db:category-tags --workspace backend -- --apply
npm run db:category-tags --workspace backend
```

Nejstarší kategorie si ponechá původní ID štítku. Ostatní dostanou vlastní
kopie. U aktivit se převedou pouze už vybrané štítky podle jejich kategorií.
Převod nahradí původní indexy názvů, pracuje po kategoriích v transakcích
a po přerušení jej lze opakovat. Při návratu ke staré verzi obnovte zálohu.

## Unikátní názvy kategorií ve skupině

Backend při startu vytváří částečný unikátní index
`category_organizationId_name_key` pro dvojici `organizationId` a `name`.
Index zahrnuje jen dokumenty s řetězcovým `organizationId`. Osobní kategorie
s chybějícím nebo nulovým `organizationId` do indexu nevstupují. API ukládá
názvy bez okolních mezer. Index rozlišuje velikost písmen i diakritiku.

Před nasazením zálohujte databázi, zastavte procesy zapisující kategorie
a ve správné databázi spusťte v `mongosh` tento audit:

```javascript
db.category.aggregate(
  [
    { $match: { organizationId: { $type: 'string' } } },
    {
      $group: {
        _id: { organizationId: '$organizationId', name: '$name' },
        ids: { $push: '$_id' },
        count: { $sum: 1 },
      },
    },
    { $match: { count: { $gt: 1 } } },
  ],
  { collation: { locale: 'simple' } },
);
```

Přejmenujte kolidující kategorie po dohodě s vlastníkem dat a zachovejte jejich
ID kvůli existujícím vazbám. Po prázdném výsledku auditu spusťte backend
s databázovým účtem, který smí vytvářet index v kolekci `category`. Pokud
duplicity zůstanou, MongoDB odmítne vytvořit index a backend se nespustí.
Volitelný popis kategorie nevyžaduje doplnění starších dokumentů.

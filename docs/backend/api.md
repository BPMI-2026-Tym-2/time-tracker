# Backend API

Base URL lokálního backendu je `http://localhost:3001`.

## Záznamník

- `GET /api/users/activities` vrací aktivity uložené ve vlastním záznamníku přihlášeného uživatele.
- `GET /api/organizations/:organizationId/activities` vrací aktivity uložené ve skupině i aktivity s ní sdílené. Přístup má zakladatel nebo člen vybrané skupiny.

Oba endpointy přijímají volitelné parametry:

- `from` a `to` jsou časové hranice v ISO 8601 s časovou zónou. Vrací se aktivity, které zasahují do zadaného období. Pokud jsou zadané obě hranice, musí být `from` menší než `to`.
- `categoryId` a `tagId` lze zadat opakovaně. Aktivita musí odpovídat alespoň jedné vybrané kategorii a alespoň jednomu vybranému štítku, pokud jsou oba filtry zadané.

Okrajové mezery v ID filtrů se oříznou. Prázdné ID nebo neznámý parametr vrátí `400`.

Odpověď `200` obsahuje `items` s aktivitami seřazenými od nejdřívějšího začátku. Každá aktivita má `id`, `name`, `startedAt`, `endedAt`, `categoryIds` a `tagIds`. Příznak `hasActivities` označuje, zda záznamník obsahuje nějaké aktivity bez ohledu na zvolené období a filtry. Při prázdném záznamníku vrací API `{"items":[],"hasActivities":false}`.

### Přidání aktivity

- `POST /api/users/activities` uloží aktivitu do vlastního záznamníku.
- `POST /api/organizations/:organizationId/activities` uloží aktivitu přímo do záznamníku vybrané skupiny. Přístup má zakladatel nebo člen skupiny.

JSON požadavek obsahuje `name` (1 až 200 znaků po oříznutí), `startedAt` a
`endedAt` (ISO 8601 s časovou zónou). Konec musí být po začátku. Odpověď `201`
obsahuje uloženou aktivitu ve stejném formátu jako položka seznamu.

### Detail aktivity

- `GET /api/users/activities/:activityId` vrací detail vlastní aktivity z osobního záznamníku.
- `GET /api/organizations/:organizationId/activities/:activityId` vrací detail libovolné aktivity uložené ve skupině nebo s ní sdílené. Vyžaduje členství ve skupině.

Odpověď `200` obsahuje stejná pole jako položka seznamu a navíc `organizationId`
(`null` pro osobní aktivitu), `sharedOrganizationIds`, `isAuthor`,
`author` (`{ id, name, surname }`), vyřešené `categories` a `tags` (`{ id, name, color? }`).
Pokud volající není autorem aktivity (`isAuthor: false`), odpověď **neobsahuje `description`**
(pole je vynecháno). Pro ID mimo vybraný záznamník vrací API `404`.

Stejné cesty přijímají `PATCH` pro automatické uložení úprav. Požadavek obsahuje
alespoň jedno z polí `name`, `description`, `startedAt`, `endedAt`,
`categoryIds`, `tagIds` a `sharedOrganizationIds`. Odpověď `200` vrací
aktualizovaný detail.

- `name` (1 až 200 znaků) a `description` (1 až 2000 znaků) musí po oříznutí obsahovat text, pokud jsou součástí požadavku.
- Časy se posílají ve formátu ISO 8601 s časovou zónou. Konec musí být po začátku. Při změně data lze poslat obě časové hranice společně.
- Pole ID nahrazují dosavadní výběr. Prázdné pole výběr vymaže. Kategorie a štítky musí patřit do původního záznamníku aktivity a sdílení lze nastavit do skupin, ve kterých je uživatel zakladatelem nebo členem.
- Pokud štítek patří k určité kategorii, lze ho k aktivitě přiřadit pouze tehdy, pokud má aktivita tuto kategorii přiřazenou (jinak `400`). Při odebrání kategorie z aktivity se její přiřazené štítky z aktivity automaticky odeberou.
- Odebráním skupiny ze sdílení se odstraní i její uložené zprávy.

Při neplatné hodnotě API vrací `400` s tělem `{"error":"Špatně vyplněné pole."}`
a hodnoty z požadavku se neuloží. Pokud některý štítek z `tagIds` neexistuje nebo
nepatří do záznamníku aktivity, vrací API `409` s tělem
`{"error":"Vybraný štítek již neexistuje nebo byl odstraněn."}` a také nic neuloží.

Stejné cesty přijímají `DELETE` pro trvalé odstranění vlastní aktivity (včetně
jejího zobrazení ve všech skupinách, ve kterých byla sdílena). Odpověď je `204`.
Pro cizí aktivitu nebo ID mimo vybraný záznamník vrací API `404`.

### Sdílení aktivity se skupinou

`POST /api/users/activities/:activityId/share` nasdílí aktivitu se skupinami.
Sdílet smí jen autor aktivity a jen se skupinami, jejichž je členem.

JSON požadavek obsahuje `organizationIds` (alespoň jedno UUID skupiny, duplicity
se sloučí) a volitelnou `message` (zpráva pro členy, nejvýše 2000 znaků po
oříznutí). Zpráva se uloží ke každé vybrané skupině zvlášť. Odpověď `200`
obsahuje aktivitu ve stejném formátu jako položka seznamu.

- `400` – prázdný výběr skupin (`Není vybrána žádná skupina.`) nebo neplatný vstup,
- `403` – uživatel není autor aktivity nebo není členem některé vybrané skupiny,
- `404` – aktivita neexistuje,
- `409` – aktivita už je s některou skupinou sdílená nebo v ní byla vytvořená. Nic se
  nesdílí a `details.alreadySharedOrganizationIds` obsahuje tyto skupiny. Pro
  „Pokračovat“ klient pošle požadavek znovu jen se zbývajícími skupinami.

## Štítky

- `GET /api/users/group-tags` vrací štítky dostupné v přehledu uživatele. Každá položka obsahuje `organizationId` a `organizationName`.
- `GET /api/organizations/:organizationId/tags` vrací štítky skupiny pro zakladatele i členy skupiny.
- `POST /api/organizations/:organizationId/tags` vytvoří štítek ve skupině. Přístup má pouze vlastník skupiny (`owner`).
- `PUT /api/users/tags/:tagId` upraví osobní štítek přihlášeného uživatele.
- `PUT /api/organizations/:organizationId/tags/:tagId` upraví štítek ve skupině. Přístup má pouze vlastník skupiny (`owner`).
- `DELETE /api/organizations/:organizationId/tags/:tagId` odstraní štítek ze skupiny a odpojí ho ze souvisejících aktivit i kategorií. Přístup má pouze vlastník skupiny (`owner`). Odpověď je `204`.

Požadavek na úpravu obsahuje povinná pole `name` a `color` a nepovinné pole
`description`. Vynechaný nebo prázdný popis se smaže. Odpověď `200` vrací
aktualizovaný štítek se stejným `id`. Název obsazený v daném rozsahu vrátí `409`.

## Tasks

### `POST /tasks`

Vytvoří nový task.

Request body:

```json
{
  "title": "Implement login",
  "description": "Add authentication flow"
}
```

`title` je povinný, po oříznutí musí mít 1 až 200 znaků. `description` je
volitelný a může mít nejvýše 5000 znaků.

Response `201`:

```json
{
  "id": "generated-id",
  "title": "Implement login",
  "description": "Add authentication flow",
  "createdAt": "2026-10-29T12:00:00.000Z"
}
```

### `GET /tasks/:id`

Načte task podle ID.

Response `200` používá stejný tvar jako response z `POST /tasks`.

## Chyby

Chyby jsou vracené ve tvaru:

```json
{
  "error": "Task not found"
}
```

- `400` – nevalidní vstup,
- `404` – požadovaný task neexistuje,
- `500` – neočekávaná chyba serveru.

Nevalidní requesty ověřované přes Zod vrací `400` a obsahují popis problémů
v poli `details`.

Endpointy users a auth jsou ve struktuře připravené, ale jejich API zatím není
implementované.

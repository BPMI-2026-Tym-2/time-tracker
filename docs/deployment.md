# Deployment

## Produkční Docker Compose (lokální / školní nasazení)

### 1. Příprava proměnných prostředí

V kořeni repozitáře vytvořte soubor `.env` podle šablony [.env.example](../.env.example):

```sh
cp .env.example .env
```

Vygenerujte bezpečný `BETTER_AUTH_SECRET` (alespoň 32 náhodných bajtů):

```sh
openssl rand -base64 32
```

Doplňte hodnoty pro Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` a shodný
`NEXT_PUBLIC_GOOGLE_CLIENT_ID`). `NEXT_PUBLIC_*` proměnné se do Next.js aplikace vkládají
při buildu – po jejich změně je nutné znovu spustit `npm run compose:build`.

Volitelně lze nastavit `COMPOSE_DATABASE_URL` na externí MongoDB (např. MongoDB Atlas); pokud ji
nevyplníte, použije se kontejner `mongodb` z [compose.yml](../compose.yml). Samostatný název
proměnné brání kolizi s lokálním vývojovým `DATABASE_URL` (`127.0.0.1:27017`).

### 2. Nastavení Google OAuth

V Google Cloud Console u svého OAuth 2.0 klienta povolte:

- **Authorized JavaScript origins**: `http://localhost:3000` (nebo cílovou `https://` doménu)
- **Authorized redirect URIs**: `http://localhost:3001/api/auth/callback/google`
  (při jedné doméně za reverse proxy `https://vas-domain.cz/api/auth/callback/google`)

### 3. Build a spuštění stacku

```sh
npm run compose:build
npm run compose:up
```

Kontrola stavu služeb (všechny služby by měly být `healthy`):

```sh
docker compose --profile production ps
curl http://localhost:3001/api/health
```

Služby jsou dostupné na:

- frontend: <http://localhost:3000>
- backend: <http://localhost:3001>
- healthcheck: <http://localhost:3001/api/health>

Zastavení stacku:

```sh
npm run compose:down
```

Produkční kontejnery `backend` a `frontend` běží pod neprivilegovaným uživatelem `node`
s politikou `restart: unless-stopped`.

### 4. Migrace existující databáze

Při nasazení na existující databázi se staršími štítky nejdřív vytvořte zálohu a spusťte
audit/migraci uvnitř kontejneru (podrobnosti viz
[migrace štítků](backend/database.md#migrace-unikátních-názvů-štítků)):

```sh
docker compose --profile production exec backend node backend/dist/scripts/backfill-tag-names.js
docker compose --profile production exec backend node backend/dist/scripts/backfill-tag-names.js --apply
```

## Volitelné nasazení na vlastní doménu (Caddy reverse proxy)

Pokud aplikaci později nasadíte na vlastní doménu s HTTPS, doporučujeme vést frontend i
backend přes jednu doménu (`/api/*` → `backend:3001`, `/*` → `frontend:3000`). Připravenou
šablonu najdete v [infra/Caddyfile.example](../infra/Caddyfile.example).

Jedna doména zajistí, že cookie `better-auth.session_token` (na HTTPS
`__Secure-better-auth.session_token`) bude bez omezení viditelná i pro Next.js middleware
ve [frontend/src/proxy.ts](../frontend/src/proxy.ts). Backend má zapnuté
`app.set('trust proxy', 1)` pro správnou detekci HTTPS a klientské IP adresy za proxy.

## Záloha a aktualizace

Záloha MongoDB volume (`mongodb-data`):

```sh
docker compose --profile production exec mongodb mongodump --archive --gzip > backup.archive.gz
```

Aktualizace na novou verzi kódu:

```sh
git pull
npm run compose:build
npm run compose:up
```

## Lokální backend po buildu

```sh
npm run start --workspace backend
```

Před spuštěním musí proběhnout `npm run build` a musí být dostupná databáze.

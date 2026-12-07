# SIS-FE-REACT

React 19 + TypeScript + Vite administrator interface for the **DYCI Mock School Information System** (simulated directory, fictional records).
It has no database access and holds no secrets: everything goes through the authenticated JSON API of
[SIS-BE-LARAVEL](../SIS-BE-LARAVEL) (`/api/admin/*`, Sanctum bearer token kept in `sessionStorage` and revoked on sign-out).

Features: sign-in/sign-out, dashboard, college / senior high school / employee records (search, filters, create, edit,
activate/deactivate), webhook deliveries with manual retry, and integration logs. The look (`src/sis.css`) is the original SIS design.

## Run locally

```bash
npm install
cp .env.example .env     # VITE_API_BASE_URL=http://127.0.0.1:8100
npm run dev              # http://localhost:5174
```

The backend must allow this origin: `FRONTEND_URLS=http://localhost:5174` in SIS-BE-LARAVEL's `.env`.

## Checks and build

```bash
npm run typecheck
npm run build            # static files in dist/
```

## Deployment (not deployed yet)

Static hosting: build with `VITE_API_BASE_URL` set to the deployed backend URL, serve `dist/`, and route unknown paths to `index.html`
(`public/_redirects` does this on Netlify-style hosts). Add the deployed origin to the backend's `FRONTEND_URLS`.
Only public values may be put in `VITE_*` variables; they are embedded in the browser bundle.

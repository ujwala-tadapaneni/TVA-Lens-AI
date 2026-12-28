# Multi-User Architecture

## Identity & Session Flow

1. Users sign up or sign in through Supabase Auth (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/auth/callback`).
2. `frontend/src/components/auth/AuthProvider.tsx` tracks the Supabase session, enables automatic token refresh, scopes `localStorage` analysis keys per `user.id`, and clears Zustand state on logout or account switch.
3. `frontend/src/components/layout/HistoryAccess.tsx` keeps `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, and `/auth/callback` public and redirects unauthenticated visitors on protected routes to `/login?next=<path>`.
4. `frontend/src/lib/api.ts` attaches `Authorization: Bearer <access_token>` to backend `/api/*` and `/outputs/*` requests.

## Backend Enforcement

- `backend/main.py` protects all private routes via `private = APIRouter(dependencies=[Depends(authorize)])` and returns `Cache-Control: private, no-store`.
- `MAX_CONCURRENT_PER_USER = 2` limits simultaneous jobs per user alongside `MAX_CONCURRENT_ANALYSES = 4`.
- `backend/services/account_service.py` persists `profiles`, `user_preferences`, and `saved_locations` via Supabase REST API (when `STORAGE_MODE=supabase`) or local SQLite `backend/data/account.db` (when `STORAGE_MODE=local`).

## Frontend Routes

### Public Auth Pages
- `/login` — Email/password + Google OAuth + Forgot Password
- `/signup` — Registration with password strength meter + email verification resend
- `/forgot-password` — Recovery email request with cooldown
- `/reset-password` — Password update from recovery link
- `/auth/callback` — OAuth & email confirmation redirect handler

### Protected Account Pages
- `/account/dashboard` — Welcome banner, 6 real summary stats, recent runs, saved locations
- `/account/history` — Search/filter/paginate, rename, reopen, PDF/CSV/ZIP download, delete
- `/account/reports` — Completed reports with View, PDF, CSV, and JSON exports
- `/account/saved-locations` — Manage bookmarked radius/polygon AOIs
- `/account/profile` — Profile metadata, change password, Sign Out
- `/account/settings` — Default location, radius, measurement unit, years, overlay opacity

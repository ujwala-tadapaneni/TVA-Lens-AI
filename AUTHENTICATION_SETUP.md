# Authentication & Supabase Setup Guide

TVA Lens AI uses **Supabase Authentication** exclusively (no custom password tables).

## 1. Run the SQL Migration

Open **Supabase Dashboard → SQL Editor** and execute the full contents of:

- [`backend/supabase/multi_user_migration.sql`](backend/supabase/multi_user_migration.sql)

This idempotent migration creates:
- `public.profiles` + `handle_new_auth_user()` trigger on `auth.users`
- `public.user_preferences`
- `public.saved_locations`
- `public.validation_records`
- Strict Row Level Security (RLS) policies on all user-owned tables and `public.terralens_searches`
- Private Storage SELECT policy for `terralens-private`

## 2. Configure Redirect URLs

In **Supabase Dashboard → Authentication → URL Configuration**:

- **Site URL**: `https://tvalensai.vercel.app`
- **Additional Redirect URLs**:
  - `http://localhost:3000/auth/callback`
  - `http://localhost:3000/reset-password`
  - `https://tvalensai.vercel.app/auth/callback`
  - `https://tvalensai.vercel.app/reset-password`

## 3. Enable Google OAuth (Optional)

In **Supabase Dashboard → Authentication → Providers → Google**:
1. Enable the Google provider.
2. Add your Google Cloud OAuth **Client ID** and **Client Secret**.
3. Copy the Supabase callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) into your Google Cloud OAuth authorized redirect URIs.

## 4. Environment Variables

### Frontend (`frontend/.env.local` / Vercel)
```env
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<supabase-anon-or-publishable-key>
NEXT_PUBLIC_API_URL=https://tva-lens-ai.onrender.com
```

### Backend (`backend/.env` / Render)
```env
STORAGE_MODE=supabase
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<supabase-anon-or-publishable-key>
SUPABASE_SECRET_KEY=<supabase-service-role-or-secret-key>
```

> Never expose `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` in frontend environment variables.

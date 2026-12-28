-- TVA Lens AI — Non-Destructive Multi-User Supabase Migration
-- Safe to run multiple times (idempotent) in Supabase Dashboard -> SQL Editor.
-- Preserves existing public.terralens_searches records and private storage bucket.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- =========================================================================
-- 1. USER PROFILES (NO passwords or auth secrets stored here)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    organization TEXT NOT NULL DEFAULT '',
    occupation TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.set_row_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

-- Auto-create profile row when a new Supabase Auth user signs up
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.profiles (id, full_name)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1))
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.user_preferences (user_id)
    VALUES (NEW.id)
    ON CONFLICT (user_id) DO NOTHING;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
    FOR SELECT USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- =========================================================================
-- 2. SAVED LOCATIONS (Bookmarks for radius / polygon AOIs)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.saved_locations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    location_name TEXT NOT NULL,
    custom_name TEXT NOT NULL,
    latitude DOUBLE PRECISION NOT NULL CHECK (latitude >= -90 AND latitude <= 90),
    longitude DOUBLE PRECISION NOT NULL CHECK (longitude >= -180 AND longitude <= 180),
    selection_type TEXT NOT NULL CHECK (selection_type IN ('radius', 'polygon')),
    radius_km DOUBLE PRECISION,
    polygon_geometry JSONB,
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saved_locations_user_created
    ON public.saved_locations (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_saved_locations_updated_at ON public.saved_locations;
CREATE TRIGGER trg_saved_locations_updated_at
    BEFORE UPDATE ON public.saved_locations
    FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

ALTER TABLE public.saved_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "saved_locations_select_own" ON public.saved_locations;
CREATE POLICY "saved_locations_select_own" ON public.saved_locations
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_locations_insert_own" ON public.saved_locations;
CREATE POLICY "saved_locations_insert_own" ON public.saved_locations
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_locations_update_own" ON public.saved_locations;
CREATE POLICY "saved_locations_update_own" ON public.saved_locations
    FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "saved_locations_delete_own" ON public.saved_locations;
CREATE POLICY "saved_locations_delete_own" ON public.saved_locations
    FOR DELETE USING (auth.uid() = user_id);

-- =========================================================================
-- 3. USER PREFERENCES
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.user_preferences (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    default_location TEXT NOT NULL DEFAULT 'Visakhapatnam',
    default_radius DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    preferred_map_layer TEXT NOT NULL DEFAULT 'changeMask',
    preferred_measurement_unit TEXT NOT NULL DEFAULT 'km2' CHECK (preferred_measurement_unit IN ('km2', 'ha', 'm2')),
    default_start_year INTEGER NOT NULL DEFAULT 2019,
    default_end_year INTEGER NOT NULL DEFAULT 2026,
    overlay_opacity INTEGER NOT NULL DEFAULT 45 CHECK (overlay_opacity >= 0 AND overlay_opacity <= 100),
    notification_preferences JSONB NOT NULL DEFAULT '{"analysis_complete": true, "validation_reminder": false}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
    BEFORE UPDATE ON public.user_preferences
    FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_preferences_select_own" ON public.user_preferences;
CREATE POLICY "user_preferences_select_own" ON public.user_preferences
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_preferences_insert_own" ON public.user_preferences;
CREATE POLICY "user_preferences_insert_own" ON public.user_preferences
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_preferences_update_own" ON public.user_preferences;
CREATE POLICY "user_preferences_update_own" ON public.user_preferences
    FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- =========================================================================
-- 4. VALIDATION RECORDS (linked to existing private analyses)
-- =========================================================================
CREATE TABLE IF NOT EXISTS public.validation_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    analysis_id TEXT NOT NULL,
    validation_status TEXT NOT NULL DEFAULT 'pending',
    evaluated_samples INTEGER NOT NULL DEFAULT 0,
    accuracy DOUBLE PRECISION,
    precision DOUBLE PRECISION,
    recall DOUBLE PRECISION,
    f1_score DOUBLE PRECISION,
    iou DOUBLE PRECISION,
    confusion_matrix JSONB,
    reference_labels_path TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, analysis_id)
);

CREATE INDEX IF NOT EXISTS idx_validation_records_user_created
    ON public.validation_records (user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_validation_records_updated_at ON public.validation_records;
CREATE TRIGGER trg_validation_records_updated_at
    BEFORE UPDATE ON public.validation_records
    FOR EACH ROW EXECUTE FUNCTION public.set_row_updated_at();

ALTER TABLE public.validation_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "validation_records_select_own" ON public.validation_records;
CREATE POLICY "validation_records_select_own" ON public.validation_records
    FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "validation_records_insert_own" ON public.validation_records;
CREATE POLICY "validation_records_insert_own" ON public.validation_records
    FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "validation_records_update_own" ON public.validation_records;
CREATE POLICY "validation_records_update_own" ON public.validation_records
    FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "validation_records_delete_own" ON public.validation_records;
CREATE POLICY "validation_records_delete_own" ON public.validation_records
    FOR DELETE USING (auth.uid() = user_id);

-- =========================================================================
-- 5. HARDEN EXISTING terralens_searches RLS (non-destructive)
-- =========================================================================
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'terralens_searches'
    ) THEN
        ALTER TABLE public.terralens_searches ENABLE ROW LEVEL SECURITY;
        EXECUTE 'DROP POLICY IF EXISTS "terralens_searches_select_own" ON public.terralens_searches';
        EXECUTE 'CREATE POLICY "terralens_searches_select_own" ON public.terralens_searches FOR SELECT USING (auth.uid() = owner_id)';
        EXECUTE 'DROP POLICY IF EXISTS "terralens_searches_insert_own" ON public.terralens_searches';
        EXECUTE 'CREATE POLICY "terralens_searches_insert_own" ON public.terralens_searches FOR INSERT WITH CHECK (auth.uid() = owner_id)';
        EXECUTE 'DROP POLICY IF EXISTS "terralens_searches_update_own" ON public.terralens_searches';
        EXECUTE 'CREATE POLICY "terralens_searches_update_own" ON public.terralens_searches FOR UPDATE USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id)';
        EXECUTE 'DROP POLICY IF EXISTS "terralens_searches_delete_own" ON public.terralens_searches';
        EXECUTE 'CREATE POLICY "terralens_searches_delete_own" ON public.terralens_searches FOR DELETE USING (auth.uid() = owner_id)';
    END IF;
END $$;

-- =========================================================================
-- 6. PRIVATE STORAGE POLICIES (users/{uid}/... & existing {uid}/... layout)
-- =========================================================================
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'objects'
    ) THEN
        EXECUTE 'DROP POLICY IF EXISTS "terralens_private_select_own" ON storage.objects';
        EXECUTE $pol$CREATE POLICY "terralens_private_select_own" ON storage.objects FOR SELECT USING (
            bucket_id = 'terralens-private'
            AND (storage.foldername(name))[1] = auth.uid()::text
        )$pol$;
    END IF;
END $$;

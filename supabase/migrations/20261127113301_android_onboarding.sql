DO $mobile_tables$
BEGIN
  -- The shared backend can have desktop tables without the mobile baseline.
  IF to_regclass('public.user_profiles') IS NULL OR to_regclass('public.user_settings') IS NULL THEN
    CREATE FUNCTION public.set_humm_mobile_updated_at()
    RETURNS trigger
    LANGUAGE plpgsql
    SET search_path = ''
    AS $timestamp$
    BEGIN
      NEW.updated_at = now();
      RETURN NEW;
    END;
    $timestamp$;

    REVOKE ALL ON FUNCTION public.set_humm_mobile_updated_at() FROM PUBLIC, anon, authenticated;
  END IF;

  IF to_regclass('public.user_profiles') IS NULL THEN
    CREATE TABLE public.user_profiles (
      id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      name text NOT NULL DEFAULT '',
      age text NOT NULL DEFAULT '',
      languages text[] NOT NULL DEFAULT '{}',
      plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'premium')),
      email text,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TRIGGER set_updated_at_user_profiles
      BEFORE UPDATE ON public.user_profiles
      FOR EACH ROW EXECUTE FUNCTION public.set_humm_mobile_updated_at();

    ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.user_profiles FROM PUBLIC, anon, authenticated;
    CREATE POLICY "Users can access own profile"
      ON public.user_profiles FOR ALL TO authenticated
      USING (id = (SELECT auth.uid()))
      WITH CHECK (id = (SELECT auth.uid()));
  END IF;

  IF to_regclass('public.user_settings') IS NULL THEN
    CREATE TABLE public.user_settings (
      id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      privacy_mode boolean NOT NULL DEFAULT true,
      engine_choice text NOT NULL DEFAULT 'local' CHECK (engine_choice IN ('local', 'sarvam', 'byok')),
      sound_enabled boolean NOT NULL DEFAULT true,
      haptic_enabled boolean NOT NULL DEFAULT true,
      byok_key text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TRIGGER set_updated_at_user_settings
      BEFORE UPDATE ON public.user_settings
      FOR EACH ROW EXECUTE FUNCTION public.set_humm_mobile_updated_at();

    ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.user_settings FROM PUBLIC, anon, authenticated;
    CREATE POLICY "Users can access own settings"
      ON public.user_settings FOR ALL TO authenticated
      USING (id = (SELECT auth.uid()))
      WITH CHECK (id = (SELECT auth.uid()));
  END IF;
END;
$mobile_tables$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_profiles, public.user_settings TO authenticated;

ALTER TABLE public.user_profiles
  ADD COLUMN job_title text,
  ADD COLUMN company text,
  ADD COLUMN country text,
  ADD COLUMN referral_source text,
  ADD COLUMN referral_other text,
  ADD COLUMN onboarding_completed_at timestamptz,
  ADD CONSTRAINT user_profiles_referral_answer_valid CHECK (
    CASE referral_source
      WHEN 'other' THEN
        referral_other IS NOT NULL
        -- Match JavaScript's whitespace definition independently of the database locale.
        AND regexp_count(
          referral_other,
          U&'[^\0009-\000D \00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+'
        ) BETWEEN 1 AND 20
      ELSE
        referral_other IS NULL
        AND (
          referral_source IS NULL
          OR referral_source IN ('twitter', 'linkedin', 'youtube', 'instagram', 'friend_family')
        )
    END
  );

CREATE TABLE public.whats_new_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (title ~ '[^[:space:]]'),
  body text NOT NULL CHECK (body ~ '[^[:space:]]'),
  published_at timestamptz,
  is_active boolean NOT NULL DEFAULT false,
  CONSTRAINT whats_new_active_requires_publication CHECK (NOT is_active OR published_at IS NOT NULL)
);

CREATE UNIQUE INDEX whats_new_one_active_announcement
  ON public.whats_new_announcements (is_active)
  WHERE is_active;

ALTER TABLE public.whats_new_announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.whats_new_announcements FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.whats_new_announcements TO authenticated;

CREATE POLICY "Authenticated users can view the published announcement"
  ON public.whats_new_announcements FOR SELECT TO authenticated
  USING (is_active AND published_at <= now());

CREATE TABLE public.whats_new_dismissals (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  announcement_id uuid NOT NULL REFERENCES public.whats_new_announcements(id) ON DELETE CASCADE,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, announcement_id)
);

CREATE INDEX whats_new_dismissals_announcement_id_idx
  ON public.whats_new_dismissals (announcement_id);

ALTER TABLE public.whats_new_dismissals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.whats_new_dismissals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.whats_new_dismissals TO authenticated;
GRANT INSERT (user_id, announcement_id) ON TABLE public.whats_new_dismissals TO authenticated;

CREATE POLICY "Users can view own announcement dismissals"
  ON public.whats_new_dismissals FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can dismiss announcements for themselves"
  ON public.whats_new_dismissals FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()));

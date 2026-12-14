CREATE TABLE IF NOT EXISTS public.tayari_user_state (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.tayari_user_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their own Tayari state" ON public.tayari_user_state;
CREATE POLICY "Users can read their own Tayari state"
  ON public.tayari_user_state FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert their own Tayari state" ON public.tayari_user_state;
CREATE POLICY "Users can insert their own Tayari state"
  ON public.tayari_user_state FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update their own Tayari state" ON public.tayari_user_state;
CREATE POLICY "Users can update their own Tayari state"
  ON public.tayari_user_state FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete their own Tayari state" ON public.tayari_user_state;
CREATE POLICY "Users can delete their own Tayari state"
  ON public.tayari_user_state FOR DELETE
  USING ((SELECT auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.set_tayari_user_state_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS set_tayari_user_state_updated_at ON public.tayari_user_state;
CREATE TRIGGER set_tayari_user_state_updated_at
BEFORE UPDATE ON public.tayari_user_state
FOR EACH ROW EXECUTE FUNCTION public.set_tayari_user_state_updated_at();

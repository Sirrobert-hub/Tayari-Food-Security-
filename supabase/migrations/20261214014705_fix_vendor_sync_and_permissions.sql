CREATE OR REPLACE FUNCTION public.save_vendor_workspace(
  p_display_name text,
  p_phone text,
  p_eatery jsonb,
  p_requirements jsonb,
  p_staff jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  current_user_id uuid := auth.uid();
  saved_eatery_id uuid;
BEGIN
  IF current_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign-in is required' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_active_tayari_subscription() THEN
    RAISE EXCEPTION 'An active subscription is required' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(p_eatery) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_requirements) IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_staff) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid vendor workspace data' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.vendor_profiles (user_id, display_name, phone)
  VALUES (current_user_id, p_display_name, p_phone)
  ON CONFLICT (user_id) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        phone = EXCLUDED.phone;

  INSERT INTO public.eateries (
    owner_id,
    name,
    subcounty,
    seat_band,
    business_type,
    floor_area,
    owner_phone,
    food_handlers,
    serves_alcohol,
    plays_music,
    needs_tourism_licence
  )
  VALUES (
    current_user_id,
    COALESCE(p_eatery->>'name', ''),
    COALESCE(p_eatery->>'subcounty', ''),
    COALESCE(NULLIF(p_eatery->>'seat_band', '')::smallint, 1),
    COALESCE(p_eatery->>'business_type', 'Restaurant'),
    NULLIF(p_eatery->>'floor_area', '')::numeric,
    NULLIF(p_eatery->>'owner_phone', ''),
    COALESCE(NULLIF(p_eatery->>'food_handlers', '')::integer, 4),
    COALESCE((p_eatery->>'serves_alcohol')::boolean, false),
    COALESCE((p_eatery->>'plays_music')::boolean, false),
    COALESCE((p_eatery->>'needs_tourism_licence')::boolean, false)
  )
  ON CONFLICT (owner_id) DO UPDATE
    SET name = EXCLUDED.name,
        subcounty = EXCLUDED.subcounty,
        seat_band = EXCLUDED.seat_band,
        business_type = EXCLUDED.business_type,
        floor_area = EXCLUDED.floor_area,
        owner_phone = EXCLUDED.owner_phone,
        food_handlers = EXCLUDED.food_handlers,
        serves_alcohol = EXCLUDED.serves_alcohol,
        plays_music = EXCLUDED.plays_music,
        needs_tourism_licence = EXCLUDED.needs_tourism_licence
  RETURNING id INTO saved_eatery_id;

  DELETE FROM public.eatery_requirements
  WHERE eatery_id = saved_eatery_id;

  INSERT INTO public.eatery_requirements (
    eatery_id,
    requirement_code,
    expiry_date,
    issued_date,
    is_done
  )
  SELECT
    saved_eatery_id,
    requirement.requirement_code,
    requirement.expiry_date,
    requirement.issued_date,
    COALESCE(requirement.is_done, false)
  FROM jsonb_to_recordset(p_requirements) AS requirement(
    requirement_code text,
    expiry_date date,
    issued_date date,
    is_done boolean
  );

  DELETE FROM public.staff_members
  WHERE eatery_id = saved_eatery_id;

  INSERT INTO public.staff_members (
    eatery_id,
    name,
    role,
    certificate_expiry
  )
  SELECT
    saved_eatery_id,
    person.name,
    person.role,
    person.certificate_expiry
  FROM jsonb_to_recordset(p_staff) AS person(
    name text,
    role text,
    certificate_expiry date
  );

  RETURN saved_eatery_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.save_vendor_workspace(text, text, jsonb, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_vendor_workspace(text, text, jsonb, jsonb, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.handle_new_vendor() FROM PUBLIC, anon, authenticated;
DO $migration$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
END;
$migration$;

CREATE INDEX IF NOT EXISTS eatery_documents_eatery_id_idx ON public.eatery_documents (eatery_id);
CREATE INDEX IF NOT EXISTS eatery_documents_requirement_code_idx ON public.eatery_documents (requirement_code);
CREATE INDEX IF NOT EXISTS eatery_requirements_requirement_code_idx ON public.eatery_requirements (requirement_code);
CREATE INDEX IF NOT EXISTS fix_actions_requirement_code_idx ON public.fix_actions (requirement_code);
CREATE INDEX IF NOT EXISTS help_requests_eatery_id_idx ON public.help_requests (eatery_id);
CREATE INDEX IF NOT EXISTS help_requests_owner_id_idx ON public.help_requests (owner_id);
CREATE INDEX IF NOT EXISTS payment_records_eatery_id_idx ON public.payment_records (eatery_id);
CREATE INDEX IF NOT EXISTS staff_members_eatery_id_idx ON public.staff_members (eatery_id);
CREATE INDEX IF NOT EXISTS subscription_payments_reviewed_by_idx ON public.subscription_payments (reviewed_by);

DROP POLICY IF EXISTS "Admins manage requirement catalog" ON public.requirement_catalog;
DROP POLICY IF EXISTS "Anyone reads requirement catalog" ON public.requirement_catalog;
CREATE POLICY requirement_catalog_public_read
  ON public.requirement_catalog FOR SELECT TO public
  USING (true);
CREATE POLICY requirement_catalog_admin_insert
  ON public.requirement_catalog FOR INSERT TO authenticated
  WITH CHECK (public.is_tayari_admin());
CREATE POLICY requirement_catalog_admin_update
  ON public.requirement_catalog FOR UPDATE TO authenticated
  USING (public.is_tayari_admin())
  WITH CHECK (public.is_tayari_admin());
CREATE POLICY requirement_catalog_admin_delete
  ON public.requirement_catalog FOR DELETE TO authenticated
  USING (public.is_tayari_admin());

DROP POLICY IF EXISTS tayari_admins_read_eateries ON public.eateries;
DROP POLICY IF EXISTS vendors_manage_eatery_with_active_subscription ON public.eateries;
CREATE POLICY eateries_read_owner_or_admin
  ON public.eateries FOR SELECT TO authenticated
  USING (
    (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
    OR public.is_tayari_admin()
  );
CREATE POLICY eateries_insert_subscribed_owner
  ON public.eateries FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY eateries_update_subscribed_owner
  ON public.eateries FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
  WITH CHECK (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY eateries_delete_subscribed_owner
  ON public.eateries FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());

DROP POLICY IF EXISTS tayari_admins_read_eatery_requirements ON public.eatery_requirements;
DROP POLICY IF EXISTS subscribed_vendors_manage_eatery_requirements ON public.eatery_requirements;
CREATE POLICY eatery_requirements_read_owner_or_admin
  ON public.eatery_requirements FOR SELECT TO authenticated
  USING (
    public.is_tayari_admin()
    OR (
      public.has_active_tayari_subscription()
      AND EXISTS (
        SELECT 1 FROM public.eateries eatery
        WHERE eatery.id = eatery_requirements.eatery_id
          AND eatery.owner_id = (SELECT auth.uid())
      )
    )
  );
CREATE POLICY eatery_requirements_insert_subscribed_owner
  ON public.eatery_requirements FOR INSERT TO authenticated
  WITH CHECK (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = eatery_requirements.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );
CREATE POLICY eatery_requirements_update_subscribed_owner
  ON public.eatery_requirements FOR UPDATE TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = eatery_requirements.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = eatery_requirements.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );
CREATE POLICY eatery_requirements_delete_subscribed_owner
  ON public.eatery_requirements FOR DELETE TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = eatery_requirements.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS tayari_admins_read_staff ON public.staff_members;
DROP POLICY IF EXISTS subscribed_vendors_manage_own_staff ON public.staff_members;
CREATE POLICY staff_read_owner_or_admin
  ON public.staff_members FOR SELECT TO authenticated
  USING (
    public.is_tayari_admin()
    OR (
      public.has_active_tayari_subscription()
      AND EXISTS (
        SELECT 1 FROM public.eateries eatery
        WHERE eatery.id = staff_members.eatery_id
          AND eatery.owner_id = (SELECT auth.uid())
      )
    )
  );
CREATE POLICY staff_insert_subscribed_owner
  ON public.staff_members FOR INSERT TO authenticated
  WITH CHECK (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = staff_members.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );
CREATE POLICY staff_update_subscribed_owner
  ON public.staff_members FOR UPDATE TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = staff_members.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = staff_members.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );
CREATE POLICY staff_delete_subscribed_owner
  ON public.staff_members FOR DELETE TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = staff_members.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS tayari_admins_read_fix_actions ON public.fix_actions;
DROP POLICY IF EXISTS subscribed_vendors_manage_own_fix_actions ON public.fix_actions;
CREATE POLICY fix_actions_read_owner_or_admin
  ON public.fix_actions FOR SELECT TO authenticated
  USING (
    public.is_tayari_admin()
    OR (
      public.has_active_tayari_subscription()
      AND EXISTS (
        SELECT 1 FROM public.eateries eatery
        WHERE eatery.id = fix_actions.eatery_id
          AND eatery.owner_id = (SELECT auth.uid())
      )
    )
  );
CREATE POLICY fix_actions_insert_subscribed_owner
  ON public.fix_actions FOR INSERT TO authenticated
  WITH CHECK (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = fix_actions.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );
CREATE POLICY fix_actions_update_subscribed_owner
  ON public.fix_actions FOR UPDATE TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = fix_actions.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = fix_actions.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );
CREATE POLICY fix_actions_delete_subscribed_owner
  ON public.fix_actions FOR DELETE TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = fix_actions.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS tayari_admins_read_help_requests ON public.help_requests;
DROP POLICY IF EXISTS subscribed_vendors_manage_own_help_requests ON public.help_requests;
CREATE POLICY help_requests_read_owner_or_admin
  ON public.help_requests FOR SELECT TO authenticated
  USING (
    public.is_tayari_admin()
    OR (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
  );
CREATE POLICY help_requests_insert_subscribed_owner
  ON public.help_requests FOR INSERT TO authenticated
  WITH CHECK (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY help_requests_update_subscribed_owner
  ON public.help_requests FOR UPDATE TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
  WITH CHECK (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY help_requests_delete_subscribed_owner
  ON public.help_requests FOR DELETE TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());

DROP POLICY IF EXISTS tayari_admins_read_payment_records ON public.payment_records;
DROP POLICY IF EXISTS vendors_read_own_subscription_payments ON public.payment_records;
CREATE POLICY payment_records_read_owner_or_admin
  ON public.payment_records FOR SELECT TO authenticated
  USING (
    public.is_tayari_admin()
    OR (
      public.has_active_tayari_subscription()
      AND EXISTS (
        SELECT 1 FROM public.eateries eatery
        WHERE eatery.id = payment_records.eatery_id
          AND eatery.owner_id = (SELECT auth.uid())
      )
    )
  );

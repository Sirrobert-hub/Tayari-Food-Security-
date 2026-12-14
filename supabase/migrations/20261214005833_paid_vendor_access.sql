CREATE TABLE public.tayari_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tayari_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tayari_admins FROM anon, authenticated;

DO $$
DECLARE
  admin_user_id uuid;
BEGIN
  SELECT id INTO admin_user_id
  FROM auth.users
  WHERE lower(email) = lower('brianrobert4361@gmail.com')
  LIMIT 1;

  IF admin_user_id IS NULL THEN
    RAISE EXCEPTION 'The configured Tayari admin must first exist in Supabase Auth';
  END IF;

  INSERT INTO public.tayari_admins (user_id)
  VALUES (admin_user_id)
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

CREATE TABLE public.subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  business_name text NOT NULL CHECK (char_length(btrim(business_name)) BETWEEN 2 AND 120),
  contact_phone text CHECK (contact_phone IS NULL OR char_length(btrim(contact_phone)) <= 32),
  plan_code text NOT NULL CHECK (plan_code = 'single_eatery_monthly'),
  amount_kes integer NOT NULL CHECK (amount_kes = 750),
  mpesa_reference text NOT NULL CHECK (char_length(btrim(mpesa_reference)) BETWEEN 6 AND 32),
  payment_date date NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES auth.users(id),
  expires_at timestamptz
);

ALTER TABLE public.subscription_payments ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX subscription_payments_reference_unique
  ON public.subscription_payments (lower(btrim(mpesa_reference)));
CREATE UNIQUE INDEX subscription_payments_one_pending_per_owner
  ON public.subscription_payments (owner_id)
  WHERE status = 'pending';
CREATE INDEX subscription_payments_owner_status_idx
  ON public.subscription_payments (owner_id, status, expires_at DESC);
REVOKE ALL ON public.subscription_payments FROM anon, authenticated;
GRANT SELECT, INSERT ON public.subscription_payments TO authenticated;

CREATE OR REPLACE FUNCTION public.is_tayari_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.tayari_admins admin
      WHERE admin.user_id = auth.uid()
    );
$$;

CREATE OR REPLACE FUNCTION public.has_active_tayari_subscription()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.subscription_payments payment
      WHERE payment.owner_id = auth.uid()
        AND payment.status = 'verified'
        AND payment.expires_at > statement_timestamp()
    );
$$;

CREATE OR REPLACE FUNCTION public.admin_review_subscription_payment(
  payment_id uuid,
  decision text
)
RETURNS public.subscription_payments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  reviewed_payment public.subscription_payments;
  access_start timestamptz;
BEGIN
  IF NOT public.is_tayari_admin() THEN
    RAISE EXCEPTION 'Admin access required' USING ERRCODE = '42501';
  END IF;

  IF decision NOT IN ('verify', 'reject') THEN
    RAISE EXCEPTION 'Decision must be verify or reject' USING ERRCODE = '22023';
  END IF;

  IF decision = 'verify' THEN
    SELECT GREATEST(
      COALESCE(max(expires_at), statement_timestamp()),
      statement_timestamp()
    )
    INTO access_start
    FROM public.subscription_payments
    WHERE owner_id = (
      SELECT owner_id
      FROM public.subscription_payments
      WHERE id = payment_id AND status = 'pending'
    )
      AND status = 'verified';
  END IF;

  UPDATE public.subscription_payments payment
  SET status = CASE WHEN decision = 'verify' THEN 'verified' ELSE 'rejected' END,
      reviewed_at = statement_timestamp(),
      reviewed_by = auth.uid(),
      expires_at = CASE
        WHEN decision = 'verify' THEN access_start + interval '1 month'
        ELSE NULL
      END
  WHERE payment.id = payment_id
    AND payment.status = 'pending'
  RETURNING payment.* INTO reviewed_payment;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending payment request not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN reviewed_payment;
END;
$$;

REVOKE ALL ON FUNCTION public.is_tayari_admin() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.has_active_tayari_subscription() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.admin_review_subscription_payment(uuid, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_tayari_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_active_tayari_subscription() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_subscription_payment(uuid, text) TO authenticated;

CREATE POLICY subscription_payments_read_own
  ON public.subscription_payments FOR SELECT TO authenticated
  USING (owner_id = (SELECT auth.uid()) OR public.is_tayari_admin());
CREATE POLICY subscription_payments_submit_own_pending
  ON public.subscription_payments FOR INSERT TO authenticated
  WITH CHECK (
    owner_id = (SELECT auth.uid())
    AND status = 'pending'
    AND reviewed_at IS NULL
    AND reviewed_by IS NULL
    AND expires_at IS NULL
  );

DROP POLICY IF EXISTS "Vendors manage own eatery" ON public.eateries;
CREATE POLICY vendors_manage_eatery_with_active_subscription
  ON public.eateries FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
  WITH CHECK (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY tayari_admins_read_eateries
  ON public.eateries FOR SELECT TO authenticated
  USING (public.is_tayari_admin());

DROP POLICY IF EXISTS "Vendors read own profile" ON public.vendor_profiles;
DROP POLICY IF EXISTS "Vendors insert own profile" ON public.vendor_profiles;
DROP POLICY IF EXISTS "Vendors update own profile" ON public.vendor_profiles;
CREATE POLICY subscribed_vendors_read_own_profile
  ON public.vendor_profiles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY subscribed_vendors_insert_own_profile
  ON public.vendor_profiles FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY subscribed_vendors_update_own_profile
  ON public.vendor_profiles FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
  WITH CHECK (user_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY tayari_admins_read_vendor_profiles
  ON public.vendor_profiles FOR SELECT TO authenticated
  USING (public.is_tayari_admin());

DROP POLICY IF EXISTS "Vendors manage own eatery requirements" ON public.eatery_requirements;
CREATE POLICY subscribed_vendors_manage_eatery_requirements
  ON public.eatery_requirements FOR ALL TO authenticated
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
CREATE POLICY tayari_admins_read_eatery_requirements
  ON public.eatery_requirements FOR SELECT TO authenticated
  USING (public.is_tayari_admin());

DROP POLICY IF EXISTS "Vendors manage own staff" ON public.staff_members;
CREATE POLICY subscribed_vendors_manage_own_staff
  ON public.staff_members FOR ALL TO authenticated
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
CREATE POLICY tayari_admins_read_staff
  ON public.staff_members FOR SELECT TO authenticated
  USING (public.is_tayari_admin());

DROP POLICY IF EXISTS "Vendors manage own fix actions" ON public.fix_actions;
CREATE POLICY subscribed_vendors_manage_own_fix_actions
  ON public.fix_actions FOR ALL TO authenticated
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
CREATE POLICY tayari_admins_read_fix_actions
  ON public.fix_actions FOR SELECT TO authenticated
  USING (public.is_tayari_admin());

DROP POLICY IF EXISTS "Vendors manage own help requests" ON public.help_requests;
CREATE POLICY subscribed_vendors_manage_own_help_requests
  ON public.help_requests FOR ALL TO authenticated
  USING (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
  WITH CHECK (owner_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription());
CREATE POLICY tayari_admins_read_help_requests
  ON public.help_requests FOR SELECT TO authenticated
  USING (public.is_tayari_admin());

DROP POLICY IF EXISTS "Vendors manage own payments" ON public.payment_records;
CREATE POLICY vendors_read_own_subscription_payments
  ON public.payment_records FOR SELECT TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = payment_records.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );
CREATE POLICY tayari_admins_read_payment_records
  ON public.payment_records FOR SELECT TO authenticated
  USING (public.is_tayari_admin());
REVOKE INSERT, UPDATE, DELETE ON public.payment_records FROM authenticated;

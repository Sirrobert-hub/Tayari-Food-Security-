DROP POLICY IF EXISTS subscribed_vendors_read_own_profile ON public.vendor_profiles;
DROP POLICY IF EXISTS tayari_admins_read_vendor_profiles ON public.vendor_profiles;

CREATE POLICY vendor_profiles_read_owner_or_admin
  ON public.vendor_profiles FOR SELECT TO authenticated
  USING (
    (user_id = (SELECT auth.uid()) AND public.has_active_tayari_subscription())
    OR public.is_tayari_admin()
  );

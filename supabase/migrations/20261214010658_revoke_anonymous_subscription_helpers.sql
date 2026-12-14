REVOKE ALL ON FUNCTION public.is_tayari_admin() FROM anon, PUBLIC;
REVOKE ALL ON FUNCTION public.has_active_tayari_subscription() FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_tayari_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_active_tayari_subscription() TO authenticated;

REVOKE ALL ON FUNCTION public.admin_review_subscription_payment(uuid, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_review_subscription_payment(uuid, text) TO authenticated;

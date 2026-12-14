REVOKE INSERT ON public.subscription_payments FROM authenticated;
GRANT INSERT (
  owner_id,
  business_name,
  contact_phone,
  plan_code,
  amount_kes,
  mpesa_reference,
  payment_date
) ON public.subscription_payments TO authenticated;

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

  IF decision IS NULL OR decision NOT IN ('verify', 'reject') THEN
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

REVOKE ALL ON FUNCTION public.admin_review_subscription_payment(uuid, text) FROM anon, PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_review_subscription_payment(uuid, text) TO authenticated;

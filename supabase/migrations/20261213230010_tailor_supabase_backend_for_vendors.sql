CREATE TABLE IF NOT EXISTS public.vendor_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text,
  phone text,
  role text NOT NULL DEFAULT 'vendor',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CONSTRAINT vendor_profiles_role_check CHECK (role IN ('vendor', 'admin'))
);

CREATE TABLE IF NOT EXISTS public.eateries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT '',
  subcounty text NOT NULL DEFAULT '',
  seat_band smallint NOT NULL DEFAULT 1 CHECK (seat_band BETWEEN 0 AND 3),
  business_type text NOT NULL DEFAULT 'Restaurant',
  floor_area numeric,
  owner_phone text,
  food_handlers integer NOT NULL DEFAULT 4 CHECK (food_handlers BETWEEN 1 AND 50),
  serves_alcohol boolean NOT NULL DEFAULT false,
  plays_music boolean NOT NULL DEFAULT false,
  needs_tourism_licence boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.requirement_catalog (
  code text PRIMARY KEY,
  name text NOT NULL,
  office text NOT NULL DEFAULT '',
  applies_to text NOT NULL DEFAULT '',
  validity text NOT NULL DEFAULT 'Confirm',
  source_url text,
  fee_text text,
  checked_at timestamptz,
  tick_when_done boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.eatery_requirements (
  eatery_id uuid NOT NULL REFERENCES public.eateries(id) ON DELETE CASCADE,
  requirement_code text NOT NULL REFERENCES public.requirement_catalog(code) ON DELETE CASCADE,
  expiry_date date,
  issued_date date,
  is_done boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (eatery_id, requirement_code)
);

CREATE TABLE IF NOT EXISTS public.staff_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eatery_id uuid NOT NULL REFERENCES public.eateries(id) ON DELETE CASCADE,
  name text NOT NULL,
  role text NOT NULL,
  certificate_expiry date,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.fix_actions (
  eatery_id uuid NOT NULL REFERENCES public.eateries(id) ON DELETE CASCADE,
  requirement_code text NOT NULL REFERENCES public.requirement_catalog(code) ON DELETE CASCADE,
  assigned_to text,
  due_date date,
  estimated_cost numeric,
  is_done boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  PRIMARY KEY (eatery_id, requirement_code)
);

CREATE TABLE IF NOT EXISTS public.payment_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eatery_id uuid NOT NULL REFERENCES public.eateries(id) ON DELETE CASCADE,
  plan_name text NOT NULL,
  amount numeric NOT NULL,
  mpesa_reference text NOT NULL,
  payment_date date NOT NULL,
  verification_status text NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified', 'pending', 'verified', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.help_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eatery_id uuid REFERENCES public.eateries(id) ON DELETE SET NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  service text NOT NULL,
  details text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'contacted', 'closed')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.vendor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eateries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.eatery_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fix_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.help_requests ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.set_updated_at()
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

CREATE OR REPLACE FUNCTION public.handle_new_vendor()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.vendor_profiles (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS on_auth_user_created_vendor ON auth.users;
CREATE TRIGGER on_auth_user_created_vendor
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_vendor();

DROP TRIGGER IF EXISTS set_vendor_profiles_updated_at ON public.vendor_profiles;
CREATE TRIGGER set_vendor_profiles_updated_at BEFORE UPDATE ON public.vendor_profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_eateries_updated_at ON public.eateries;
CREATE TRIGGER set_eateries_updated_at BEFORE UPDATE ON public.eateries
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_eatery_requirements_updated_at ON public.eatery_requirements;
CREATE TRIGGER set_eatery_requirements_updated_at BEFORE UPDATE ON public.eatery_requirements
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_staff_members_updated_at ON public.staff_members;
CREATE TRIGGER set_staff_members_updated_at BEFORE UPDATE ON public.staff_members
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_fix_actions_updated_at ON public.fix_actions;
CREATE TRIGGER set_fix_actions_updated_at BEFORE UPDATE ON public.fix_actions
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.is_tayari_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.vendor_profiles
    WHERE user_id = auth.uid() AND role = 'admin'
  );
$function$;

DROP POLICY IF EXISTS "Vendors read own profile" ON public.vendor_profiles;
CREATE POLICY "Vendors read own profile" ON public.vendor_profiles FOR SELECT
USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Vendors update own profile" ON public.vendor_profiles;
CREATE POLICY "Vendors update own profile" ON public.vendor_profiles FOR UPDATE
USING ((SELECT auth.uid()) = user_id)
WITH CHECK ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Vendors insert own profile" ON public.vendor_profiles;
CREATE POLICY "Vendors insert own profile" ON public.vendor_profiles FOR INSERT
WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Vendors manage own eatery" ON public.eateries;
CREATE POLICY "Vendors manage own eatery" ON public.eateries FOR ALL
USING ((SELECT auth.uid()) = owner_id)
WITH CHECK ((SELECT auth.uid()) = owner_id);

DROP POLICY IF EXISTS "Anyone reads requirement catalog" ON public.requirement_catalog;
CREATE POLICY "Anyone reads requirement catalog" ON public.requirement_catalog FOR SELECT USING (true);
DROP POLICY IF EXISTS "Admins manage requirement catalog" ON public.requirement_catalog;
CREATE POLICY "Admins manage requirement catalog" ON public.requirement_catalog FOR ALL
USING (public.is_tayari_admin())
WITH CHECK (public.is_tayari_admin());

DROP POLICY IF EXISTS "Vendors manage own eatery requirements" ON public.eatery_requirements;
CREATE POLICY "Vendors manage own eatery requirements" ON public.eatery_requirements FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Vendors manage own staff" ON public.staff_members;
CREATE POLICY "Vendors manage own staff" ON public.staff_members FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Vendors manage own fix actions" ON public.fix_actions;
CREATE POLICY "Vendors manage own fix actions" ON public.fix_actions FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Vendors manage own payments" ON public.payment_records;
CREATE POLICY "Vendors manage own payments" ON public.payment_records FOR ALL
USING (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.eateries e
    WHERE e.id = eatery_id AND e.owner_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Vendors manage own help requests" ON public.help_requests;
CREATE POLICY "Vendors manage own help requests" ON public.help_requests FOR ALL
USING ((SELECT auth.uid()) = owner_id)
WITH CHECK ((SELECT auth.uid()) = owner_id);

INSERT INTO public.requirement_catalog (
  code, name, office, applies_to, validity, source_url, fee_text, tick_when_done, sort_order
)
VALUES
  ('permit','Trade licence','Nairobi County','All businesses','1 year','https://nairobiassembly.go.ke/ncca/wp-content/uploads/act/2026/The-Nairobi-City-County-Finance-Act-2026_compressed-1.pdf','Confirm fee with county',false,1),
  ('fire','County fire charge','Nairobi County','All businesses','1 year','https://nairobiassembly.go.ke/ncca/wp-content/uploads/act/2026/The-Nairobi-City-County-Finance-Act-2026_compressed-1.pdf','Confirm fee with county',false,2),
  ('hyg','Food hygiene and premises health approval','County Public Health','Food businesses','Confirm','https://nairobiassembly.go.ke/ncca/wp-content/uploads/act/2026/The-Nairobi-City-County-Finance-Act-2026_compressed-1.pdf','Confirm fee with county',false,3),
  ('med','Food handler certificates (earliest expiry)','County Public Health','Every food handler','Confirm','','Fee depends on staff count',false,4),
  ('pest','Pest control record','Licensed provider','Food premises','Confirm','','Provider quote',false,5),
  ('ext','Fire extinguisher service','Fire service provider','All premises','Confirm','','Provider quote',false,6),
  ('reg','DOSHS workplace registration','DOSHS','Workplaces','1 year','https://www.doshmis.go.ke/','About KSh 2,000 a year',false,7),
  ('osh','Safety and health audit','DOSHS adviser','Workplaces','1 year','https://leadafrik.com/compliance/kenya/workplace-safety','Adviser quote',false,8),
  ('fsa','Fire safety audit','DOSHS auditor','Workplaces','1 year','https://leadafrik.com/compliance/kenya/workplace-safety','Auditor quote',false,9),
  ('odpc','Data protection registration','ODPC','Depends on size and sector','2 years','https://www.odpc.go.ke/faqs/','Check if it applies. From KSh 4,000',false,10),
  ('kra','KRA PIN and eTIMS invoicing','KRA','Businesses','Ongoing','','KSh 0',true,11),
  ('liq','Liquor licence','Nairobi County','Alcohol sellers','Confirm','','Confirm fee with county',false,12),
  ('music','Music copyright licence','Licensing body','Premises playing music','Confirm','','Confirm fee',false,13),
  ('tour','TRA licence','Tourism Regulatory Authority','Some food businesses','Ends 31 December','','Fee depends on turnover',false,14)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  office = EXCLUDED.office,
  applies_to = EXCLUDED.applies_to,
  validity = EXCLUDED.validity,
  source_url = EXCLUDED.source_url,
  fee_text = EXCLUDED.fee_text,
  tick_when_done = EXCLUDED.tick_when_done,
  sort_order = EXCLUDED.sort_order;

INSERT INTO public.vendor_profiles (user_id)
SELECT id FROM auth.users
ON CONFLICT (user_id) DO NOTHING;

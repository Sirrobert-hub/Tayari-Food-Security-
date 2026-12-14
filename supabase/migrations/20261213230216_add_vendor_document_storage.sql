INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'tayari-documents',
  'tayari-documents',
  false,
  10485760,
  ARRAY['image/jpeg','image/png','image/webp','application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.eatery_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  eatery_id uuid NOT NULL REFERENCES public.eateries(id) ON DELETE CASCADE,
  requirement_code text NOT NULL REFERENCES public.requirement_catalog(code) ON DELETE CASCADE,
  storage_path text NOT NULL,
  mime_type text,
  file_name text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE UNIQUE INDEX IF NOT EXISTS eatery_documents_path_idx
  ON public.eatery_documents (storage_path);
ALTER TABLE public.eatery_documents ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_eatery_documents_updated_at ON public.eatery_documents;
CREATE TRIGGER set_eatery_documents_updated_at
BEFORE UPDATE ON public.eatery_documents
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP POLICY IF EXISTS "Vendors manage own eatery documents" ON public.eatery_documents;
CREATE POLICY "Vendors manage own eatery documents" ON public.eatery_documents FOR ALL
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

DROP POLICY IF EXISTS "Vendors read own document files" ON storage.objects;
CREATE POLICY "Vendors read own document files" ON storage.objects FOR SELECT
USING (
  bucket_id = 'tayari-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
DROP POLICY IF EXISTS "Vendors upload own document files" ON storage.objects;
CREATE POLICY "Vendors upload own document files" ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'tayari-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
DROP POLICY IF EXISTS "Vendors update own document files" ON storage.objects;
CREATE POLICY "Vendors update own document files" ON storage.objects FOR UPDATE
USING (
  bucket_id = 'tayari-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
)
WITH CHECK (
  bucket_id = 'tayari-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
DROP POLICY IF EXISTS "Vendors delete own document files" ON storage.objects;
CREATE POLICY "Vendors delete own document files" ON storage.objects FOR DELETE
USING (
  bucket_id = 'tayari-documents'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

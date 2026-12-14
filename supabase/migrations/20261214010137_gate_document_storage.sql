DROP POLICY IF EXISTS "Vendors manage own eatery documents" ON public.eatery_documents;
CREATE POLICY subscribed_vendors_manage_own_eatery_documents
  ON public.eatery_documents FOR ALL TO authenticated
  USING (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = eatery_documents.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    public.has_active_tayari_subscription()
    AND EXISTS (
      SELECT 1 FROM public.eateries eatery
      WHERE eatery.id = eatery_documents.eatery_id
        AND eatery.owner_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Vendors read own document files" ON storage.objects;
DROP POLICY IF EXISTS "Vendors upload own document files" ON storage.objects;
DROP POLICY IF EXISTS "Vendors update own document files" ON storage.objects;
DROP POLICY IF EXISTS "Vendors delete own document files" ON storage.objects;

CREATE POLICY subscribed_vendors_read_own_document_files
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'tayari-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND public.has_active_tayari_subscription()
  );
CREATE POLICY subscribed_vendors_upload_own_document_files
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'tayari-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND public.has_active_tayari_subscription()
  );
CREATE POLICY subscribed_vendors_update_own_document_files
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'tayari-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND public.has_active_tayari_subscription()
  )
  WITH CHECK (
    bucket_id = 'tayari-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND public.has_active_tayari_subscription()
  );
CREATE POLICY subscribed_vendors_delete_own_document_files
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'tayari-documents'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
    AND public.has_active_tayari_subscription()
  );

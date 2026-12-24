-- Tighten table-level privileges while preserving row-level authorization.
-- Authenticated members can update/delete only their own pending records under RLS.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.dogs FROM anon, authenticated, service_role;
REVOKE INSERT ON TABLE public.dogs FROM anon;
GRANT UPDATE, DELETE ON TABLE public.dogs TO authenticated;

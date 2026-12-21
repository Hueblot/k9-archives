ALTER TABLE public.dogs ADD COLUMN IF NOT EXISTS pedigree_data jsonb;
COMMENT ON COLUMN public.dogs.pedigree_data IS 'Structured pedigree extraction and source metadata submitted for human review.';

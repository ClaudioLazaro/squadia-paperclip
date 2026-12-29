CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_brand_kits (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'SquadIA',
  language text NOT NULL DEFAULT 'pt-BR',
  palette jsonb NOT NULL DEFAULT '{}'::jsonb,
  fonts jsonb NOT NULL DEFAULT '{}'::jsonb,
  logos jsonb NOT NULL DEFAULT '[]'::jsonb,
  guidelines text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id)
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_templates (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  slug text NOT NULL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'image',
  description text,
  spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, slug)
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_jobs (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  issue_id uuid,
  project_id text,
  run_id text,
  agent_id text,
  tool_name text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL DEFAULT 'queued',
  progress double precision NOT NULL DEFAULT 0,
  progress_label text,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  error text,
  error_code text,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 2,
  timeout_ms integer NOT NULL DEFAULT 600000,
  cancel_requested boolean NOT NULL DEFAULT false,
  work_dir text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_job_events (
  id uuid PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES plugin_squadia_creative_55108a1ae6.creative_jobs(id) ON DELETE CASCADE,
  level text NOT NULL DEFAULT 'info',
  message text NOT NULL,
  data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_artifacts (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  issue_id uuid,
  job_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_jobs(id) ON DELETE SET NULL,
  filename text NOT NULL,
  slug text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  content_type text NOT NULL,
  byte_size bigint NOT NULL,
  sha256 text NOT NULL,
  file_path text NOT NULL,
  attachment_id text,
  work_product_id text,
  review_state text NOT NULL DEFAULT 'unreviewed',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_components (
  component_id text PRIMARY KEY,
  version text NOT NULL,
  install_path text NOT NULL,
  install_source text NOT NULL,
  sha256 text,
  license text NOT NULL,
  status text NOT NULL DEFAULT 'installed',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  installed_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_provider_usage (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  job_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_jobs(id) ON DELETE SET NULL,
  provider_id text NOT NULL,
  kind text NOT NULL,
  cost_cents integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'succeeded',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

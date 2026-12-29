CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_studio_projects (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  client_id text,
  campaign_id text,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'image',
  width integer NOT NULL DEFAULT 1080,
  height integer NOT NULL DEFAULT 1080,
  fps integer NOT NULL DEFAULT 30,
  duration_ms integer NOT NULL DEFAULT 1000,
  version integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'draft',
  document jsonb NOT NULL DEFAULT '{}'::jsonb,
  thumbnail_artifact_id uuid,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS creative_studio_projects_company_idx
  ON plugin_squadia_creative_55108a1ae6.creative_studio_projects (company_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_studio_versions (
  id uuid PRIMARY KEY,
  project_id uuid NOT NULL REFERENCES plugin_squadia_creative_55108a1ae6.creative_studio_projects(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  version integer NOT NULL,
  document jsonb NOT NULL DEFAULT '{}'::jsonb,
  sha256 text NOT NULL,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, version)
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_assets (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  client_id text,
  campaign_id text,
  kind text NOT NULL DEFAULT 'reference',
  name text NOT NULL,
  description text,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'draft',
  filename text NOT NULL,
  content_type text NOT NULL DEFAULT 'application/octet-stream',
  byte_size bigint NOT NULL DEFAULT 0,
  sha256 text NOT NULL,
  file_path text NOT NULL,
  width integer,
  height integer,
  duration_ms integer,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  license jsonb NOT NULL DEFAULT '{}'::jsonb,
  version integer NOT NULL DEFAULT 1,
  parent_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  approved boolean NOT NULL DEFAULT false,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS creative_assets_company_idx
  ON plugin_squadia_creative_55108a1ae6.creative_assets (company_id, kind, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_asset_versions (
  id uuid PRIMARY KEY,
  asset_id uuid NOT NULL REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  version integer NOT NULL,
  file_path text NOT NULL,
  sha256 text NOT NULL,
  byte_size bigint NOT NULL DEFAULT 0,
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  license jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (asset_id, version)
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_production_runs (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  client_id text,
  campaign_id text,
  issue_id uuid,
  project_id uuid,
  name text NOT NULL,
  brief jsonb NOT NULL DEFAULT '{}'::jsonb,
  spec jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued',
  current_stage text,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  cost_cents integer NOT NULL DEFAULT 0,
  max_cost_cents integer NOT NULL DEFAULT 0,
  deadline_at timestamptz,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS creative_production_runs_company_idx
  ON plugin_squadia_creative_55108a1ae6.creative_production_runs (company_id, created_at DESC);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_production_steps (
  id uuid PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES plugin_squadia_creative_55108a1ae6.creative_production_runs(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  stage text NOT NULL,
  attempt integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'running',
  score integer,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS creative_production_steps_run_idx
  ON plugin_squadia_creative_55108a1ae6.creative_production_steps (run_id, started_at ASC);

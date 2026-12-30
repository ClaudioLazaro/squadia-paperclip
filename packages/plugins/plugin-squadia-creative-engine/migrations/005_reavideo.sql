-- ReaVideo audiovisual intelligence: persisted analyses, VIDEO.md packages, storyboard/timeline knowledge and provenance.
CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_video_analyses (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  client_id text,
  campaign_id text,
  issue_id uuid,
  source_asset_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  source_artifact_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_artifacts(id) ON DELETE SET NULL,
  source_sha256 text NOT NULL DEFAULT '',
  source_filename text NOT NULL DEFAULT '',
  source_content_type text NOT NULL DEFAULT 'video/mp4',
  duration_ms integer,
  width integer,
  height integer,
  fps double precision,
  kind text NOT NULL DEFAULT 'analysis',
  status text NOT NULL DEFAULT 'queued',
  language text NOT NULL DEFAULT 'en',
  options jsonb NOT NULL DEFAULT '{}'::jsonb,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  knowledge jsonb NOT NULL DEFAULT '{}'::jsonb,
  semantic jsonb NOT NULL DEFAULT '{}'::jsonb,
  limitations jsonb NOT NULL DEFAULT '[]'::jsonb,
  package_dir text NOT NULL DEFAULT '',
  video_md_asset_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  breakdown_asset_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  report_asset_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  storyboard_asset_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  timeline_asset_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  keyframes jsonb NOT NULL DEFAULT '[]'::jsonb,
  artifacts jsonb NOT NULL DEFAULT '{}'::jsonb,
  provider_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  cost_cents integer NOT NULL DEFAULT 0,
  error text,
  error_code text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS creative_video_analyses_company_idx
  ON plugin_squadia_creative_55108a1ae6.creative_video_analyses (company_id, created_at DESC);

CREATE INDEX IF NOT EXISTS creative_video_analyses_scope_idx
  ON plugin_squadia_creative_55108a1ae6.creative_video_analyses (company_id, client_id, campaign_id, source_sha256, status);

-- Creative Engine evolution (fb28): persistent Creative Memory & reference continuity.
CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_memory_items (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  client_id text,
  campaign_id text,
  kind text NOT NULL DEFAULT 'reference',
  name text NOT NULL,
  description text,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  scope text NOT NULL DEFAULT 'campaign',
  shared_with jsonb NOT NULL DEFAULT '[]'::jsonb,
  asset_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_assets(id) ON DELETE SET NULL,
  reference_asset_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  content jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'active',
  approved boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS creative_memory_items_company_idx
  ON plugin_squadia_creative_55108a1ae6.creative_memory_items (company_id, status, kind, updated_at DESC);

CREATE INDEX IF NOT EXISTS creative_memory_items_scope_idx
  ON plugin_squadia_creative_55108a1ae6.creative_memory_items (company_id, scope, client_id, campaign_id);

CREATE INDEX IF NOT EXISTS creative_provider_usage_company_idx
  ON plugin_squadia_creative_55108a1ae6.creative_provider_usage (company_id, created_at DESC);

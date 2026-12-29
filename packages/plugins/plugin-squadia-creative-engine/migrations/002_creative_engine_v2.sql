CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_art_directions (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  issue_id uuid,
  name text NOT NULL,
  segment text NOT NULL DEFAULT 'generic',
  brief jsonb NOT NULL DEFAULT '{}'::jsonb,
  plan jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_scenes (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  issue_id uuid,
  art_direction_id uuid,
  scene_key text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  parent_scene_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_scenes(id) ON DELETE SET NULL,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'image',
  width integer NOT NULL,
  height integer NOT NULL,
  scene jsonb NOT NULL DEFAULT '{}'::jsonb,
  layout_audit jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, scene_key, version)
);

CREATE TABLE IF NOT EXISTS plugin_squadia_creative_55108a1ae6.creative_visual_reviews (
  id uuid PRIMARY KEY,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  artifact_id uuid REFERENCES plugin_squadia_creative_55108a1ae6.creative_artifacts(id) ON DELETE SET NULL,
  scene_id uuid,
  score integer NOT NULL DEFAULT 0,
  passed boolean NOT NULL DEFAULT false,
  threshold integer NOT NULL DEFAULT 85,
  rubric jsonb NOT NULL DEFAULT '{}'::jsonb,
  critical_failures jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  methods jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

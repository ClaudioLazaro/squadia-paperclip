export const PLUGIN_ID = "squadia.creative-engine";
export const PLUGIN_VERSION = "0.2.0";

/**
 * PostgreSQL schema derived by the Paperclip plugin-database service from
 * `database.namespaceSlug = "squadia_creative"` and sha256(PLUGIN_ID)[0..10].
 * Migration SQL must use this exact, fully-qualified schema name.
 */
export const DB_NAMESPACE = "plugin_squadia_creative_55108a1ae6";

export const JOB_STATUSES = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "canceled",
  "timed_out",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const TERMINAL_JOB_STATUSES: ReadonlySet<JobStatus> = new Set([
  "succeeded",
  "failed",
  "canceled",
  "timed_out",
]);

export const MAX_JOB_TIMEOUT_MS = 30 * 60 * 1000;
export const DEFAULT_JOB_TIMEOUT_MS = 10 * 60 * 1000;
export const DEFAULT_WAIT_MS = 20_000;
export const MAX_WAIT_MS = 28_000;

export const MAX_TEXT_INPUT_CHARS = 200_000;
export const MAX_INLINE_BASE64_BYTES = 20 * 1024 * 1024;

/** Tool names, kept in one place so manifest and worker never drift. */
export const TOOLS = {
  systemInfo: "creative_system_info",
  componentsStatus: "creative_components_status",
  componentsInstall: "creative_components_install",
  brandGet: "creative_brand_get",
  brandSet: "creative_brand_set",
  templateList: "creative_template_list",
  templateSave: "creative_template_save",
  generateImage: "creative_generate_image",
  editImage: "creative_edit_image",
  generateCarousel: "creative_generate_carousel",
  composeVideo: "creative_compose_video",
  generateMotionGraphics: "creative_generate_motion_graphics",
  generateVoiceover: "creative_generate_voiceover",
  transcribeAudio: "creative_transcribe_audio",
  generateSubtitles: "creative_generate_subtitles",
  mixAudio: "creative_mix_audio",
  createDocument: "creative_create_document",
  createPresentation: "creative_create_presentation",
  render: "creative_render",
  convertFile: "creative_convert_file",
  validateArtifact: "creative_validate_artifact",
  registerArtifact: "creative_register_artifact",
  requestApproval: "creative_request_approval",
  listArtifacts: "creative_list_artifacts",
  jobStatus: "creative_job_status",
  jobWait: "creative_job_wait",
  jobCancel: "creative_job_cancel",
  jobsList: "creative_jobs_list",
  // Creative Engine 2.0
  artDirection: "creative_art_direction",
  artDirectionGet: "creative_art_direction_get",
  sceneSave: "creative_scene_save",
  sceneGet: "creative_scene_get",
  sceneList: "creative_scene_list",
  sceneAdapt: "creative_scene_adapt",
  sceneRender: "creative_scene_render",
  generateAsset: "creative_generate_asset",
  editAsset: "creative_edit_asset",
  visualReview: "creative_visual_review",
  videoStoryboard: "creative_video_storyboard",
  renderVideoTimeline: "creative_render_video_timeline",
} as const;

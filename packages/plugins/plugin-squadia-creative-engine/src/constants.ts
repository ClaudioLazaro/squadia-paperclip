export const PLUGIN_ID = "squadia.creative-engine";
export const PLUGIN_VERSION = "0.3.0";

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
  // Creative Studio & Advanced Media Engine (fb28)
  studioProjectCreate: "creative_studio_project_create",
  studioProjectGet: "creative_studio_project_get",
  studioProjectList: "creative_studio_project_list",
  studioProjectSave: "creative_studio_project_save",
  studioProjectDelete: "creative_studio_project_delete",
  studioLayerEdit: "creative_studio_layer_edit",
  studioRender: "creative_studio_render",
  studioOtioExport: "creative_studio_otio_export",
  studioOtioImport: "creative_studio_otio_import",
  studioVersion: "creative_studio_version",
  assetLibrarySave: "creative_asset_library_save",
  assetLibraryList: "creative_asset_library_list",
  assetLibraryGet: "creative_asset_library_get",
  assetLibraryUpdate: "creative_asset_library_update",
  providerCapabilities: "creative_provider_capabilities",
  mediaGenerate: "creative_media_generate",
  designBridge: "creative_design_bridge",
  blenderRender: "creative_blender_render",
  blenderExport: "creative_blender_export",
  productionRun: "creative_production_run",
  productionGet: "creative_production_get",
  productionList: "creative_production_list",
  recommendEngine: "creative_recommend_engine",
  // Creative Engine evolution (fb28): orchestration, memory, incremental edits, governance
  orchestrate: "creative_orchestrate",
  memorySave: "creative_memory_save",
  memoryList: "creative_memory_list",
  memoryGet: "creative_memory_get",
  memoryUpdate: "creative_memory_update",
  incrementalEdit: "creative_incremental_edit",
  providerUsage: "creative_provider_usage",
  // ReaVideo audiovisual intelligence integration (fb28)
  videoAnalyze: "creative_video_analyze",
  videoDecompose: "creative_video_decompose",
  storyboardExtract: "creative_storyboard_extract",
  cameraAnalyze: "creative_camera_analyze",
  audioSeparate: "creative_audio_separate",
  videoReferenceImport: "creative_video_reference_import",
  videoPlan: "creative_video_plan",
  videoCompare: "creative_video_compare",
  // HyperFrames programmatic audiovisual composition integration (fb28)
  hyperframesCreate: "creative_hyperframes_create",
  hyperframesEdit: "creative_hyperframes_edit",
  hyperframesPreview: "creative_hyperframes_preview",
  hyperframesRender: "creative_hyperframes_render",
  hyperframesValidate: "creative_hyperframes_validate",
  hyperframesSnapshot: "creative_hyperframes_snapshot",
  hyperframesTimeline: "creative_hyperframes_timeline",
  hyperframesCatalogSearch: "creative_hyperframes_catalog_search",
  hyperframesExport: "creative_hyperframes_export",
  // Three.js real-time 3D production layer integration (fb28)
  threeSceneCreate: "creative_3d_scene_create",
  threeSceneEdit: "creative_3d_scene_edit",
  threeModelImport: "creative_3d_model_import",
  threeMaterialApply: "creative_3d_material_apply",
  threeEnvironmentSetup: "creative_3d_environment_setup",
  threeLightingSetup: "creative_3d_lighting_setup",
  threeCameraAnimate: "creative_3d_camera_animate",
  threeEffectsApply: "creative_3d_effects_apply",
  threeScenePreview: "creative_3d_scene_preview",
  threeSceneRender: "creative_3d_scene_render",
  threeSceneExport: "creative_3d_scene_export",
  threeSceneValidate: "creative_3d_scene_validate",
  // Landing Page Intelligence & Website Builder (fb28)
  landingPageCreate: "creative_landing_page_create",
  landingPageEdit: "creative_landing_page_edit",
  landingPagePreview: "creative_landing_page_preview",
  landingPageRender: "creative_landing_page_render",
  landingPageAudit: "creative_landing_page_audit",
  landingPageOptimize: "creative_landing_page_optimize",
  landingPageExport: "creative_landing_page_export",
  landingPagePublish: "creative_landing_page_publish",
  landingPageAbTest: "creative_landing_page_ab_test",
  landingPageAnalyzeReference: "creative_landing_page_analyze_reference",
} as const;

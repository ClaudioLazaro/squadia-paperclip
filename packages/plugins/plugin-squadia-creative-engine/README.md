# SquadIA Creative Studio & Advanced Media Engine (`squadia.creative-engine`)

Plugin nativo do Paperclip que evolui o Creative Engine 2.0 para um **estúdio de produção multimídia profissional**, operável por agentes (ferramentas estruturadas `creative_*`) e por usuários (página `/studio` da UI do Paperclip). Local-first, multiplataforma (Linux/Windows/macOS x64/arm64), com biblioteca de ativos versionada, gateway multimodal sem acoplamento a fornecedores, Blender headless, ComfyUI gerenciado/remoto, OpenTimelineIO e pipeline de qualidade com revisão visual real.

> Documento arquitetural completo, matriz de decisão tecnológica e detalhes de segurança: [`docs/CREATIVE_STUDIO.md`](../../../../docs/CREATIVE_STUDIO.md) no repositório raiz.

## Novidades 3.5 — Three.js: camada 3D em tempo real integrada ao HyperFrames e ao Creative Studio (fb28)

- **12 ferramentas novas**: `creative_3d_scene_create`, `creative_3d_scene_edit`, `creative_3d_model_import`, `creative_3d_material_apply`, `creative_3d_environment_setup`, `creative_3d_lighting_setup`, `creative_3d_camera_animate`, `creative_3d_effects_apply`, `creative_3d_scene_preview`, `creative_3d_scene_render`, `creative_3d_scene_export`, `creative_3d_scene_validate` — total **99 tools** `creative_*`.
- **Runtime local**: bundle IIFE `dist/three/squadia-three-runtime.min.js` (Three.js 0.188.0 MIT + addons oficiais, sem CDN), compartilhado por HyperFrames (render determinístico seiq-by-frame) e pelo viewport interativo da UI (`ui/public/three/`).
- **Fonte de verdade versionada**: `squadia.3d.scene.v1` em `metadata.three.scene3d` (objetos/hierarquia, geometrias/modelos GLB, materiais PBR/GLSL/texturas/rótulos, luzes/sombras, câmera/keyframes, ambiente/HDRI, efeitos, overlay HTML/CSS, assets/proveniência) com edições incrementais e rollback no Creative Studio.
- **Composição HyperFrames**: HTML/CSS/GSAP pausada + canvas WebGL2 sincronizado por `seek(t)` determinístico, fontes/ativos locais embutidos, overlay 2D agrupado por posição, sem relógio real/`Math.random`/timers; render via Chromium headless WebGL2 (`--no-browser-gpu` SwiftShader determinístico) + FFmpeg; still de alta resolução até 7680 px.
- **Creative Studio**: aba **3D** (`ThreeStudio.tsx`) AI-first com viewport interativo (OrbitControls, seleção por raycast), ajustes por linguagem natural/presets, material/ambiente/luz/câmera/efeitos, timeline, import GLB, render de vídeo/still inline, validação/benchmark, export e histórico de versões.
- **Interoperabilidade**: Blender → GLB → `creative_3d_model_import` → Three.js → HyperFrames → FFmpeg → revisão visual; perdas documentadas em `docs/THREEJS_INTEGRATION.md` e no ZIP exportado.
- **Skills**: `threejs-3d-artist`, `threejs-motion-designer`, `threejs-product-visualization`, `threejs-cinematography`, `threejs-lighting-materials`, `threejs-creative-direction` no `squadia-bundle`.
- **Licenças**: Three.js MIT, decoders Draco/Basis Apache-2.0 (ver `THIRD_PARTY_NOTICES.md`); `pnpm-lock.yaml` atualizado com `three@0.188.0`.

## Novidades 3.4 — Integração nativa do HyperFrames (fb28)

- **Motor de composição audiovisual programática** (`src/hyperframes.ts`): HTML/CSS/JS/GSAP original, determinístico e offline, com subcomposições, timelines GSAP pausadas em `window.__timelines`, cenas `title/statement/feature/product/metric/chart/captions/cta/outro/quote` + HTML autoral por cena, fontes OFL mapeadas, ativos aprovados e componentes do Registry curado (commit `16ada556f0…`). Comporta motion graphics, anúncios, institucional, produto, explicador, tipografia cinética, dados animados, legendas dinâmicas e vídeo social sem depender de templates fixos.
- **9 ferramentas novas**: `creative_hyperframes_create`, `creative_hyperframes_edit`, `creative_hyperframes_preview`, `creative_hyperframes_render`, `creative_hyperframes_validate`, `creative_hyperframes_snapshot`, `creative_hyperframes_timeline`, `creative_hyperframes_catalog_search`, `creative_hyperframes_export`. Execução na fila persistente (`hyperframes.create/edit/preview/render/validate/snapshot/export`) com progresso (`@hf-progress`), timeout, cancelamento e artefatos; timeline e catálogo síncronos.
- **Componente gerenciado opcional `hyperframes`**: ~650 MB, requer autorização explícita; Node.js **22.19.0** (SHA-256/tamanho oficiais), pacotes npm **0.10.82** (`hyperframes`, `@hyperframes/sdk`, `@hyperframes/player`, `@hyperframes/producer`, `@hyperframes/engine`), GSAP **3.15.0** local, Chromium headless-shell **158.0.8127.107** (Chrome for Testing com SHA-256/versão) e Registry curado em commit fixo. Plataformas: linux-x64/arm64, darwin-x64/arm64, win32-x64; **win32-arm64 não suportado** porque o Chrome for Testing não publica chrome-headless-shell para Windows ARM64 nessa versão. Reutiliza FFmpeg/FFprobe existentes. Instalação com `npm install --ignore-scripts`/`PUPPETEER_SKIP_DOWNLOAD=true`, verificação de versões e lock, launcher isolado e desinstalação.
- **Segurança de código executável**: `scanHyperframesSecurity`/`assertHyperframesSecurity` bloqueiam scripts/CSS/mídia remotos, `fetch`/XHR/WebSocket/beacon, `require`/APIs Node, `eval`/`new Function`, bridge Tauri (`__TAURI__`), parent/top/opener, storage/cookies/credentials, iframes, `<base>` e URLs `javascript:`. Render roda em Chromium headless com rede restrita (`PRODUCER_RESTRICT_PAGE_NETWORK=1`), telemetria/update/skills/auto-install desligados, `HOME`/tmp/config/cache/histórico isolados por job e sem segredos. Preview usa rota autenticada com cookie HttpOnly/SameSite=Strict restrito a `/creative/hyperframes/` e CSP com `connect-src 'none'`, `frame-src 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`; GSAP, runtime HyperFrames e chunks do player são servidos localmente pelo componente/UI, e a rota de preview injeta runtime + shim de `fetch` em memória para montar subcomposições sem rede. Após o render, a UI exibe o vídeo inline com controles e download. Isolamento de ativos e referências por empresa/cliente/campanha.
- **Creative Studio / UI** (`ui/src/pages/squadia/HyperFramesStudio.tsx`, aba **Motion HTML**): instalação autorizada, criação por linguagem natural, seleção de componentes do Registry, referência ReaVideo opcional, preview embarcado com `@hyperframes/player` local, timeline clicável, edição estrutural/propriedades e refinamento por IA, validação/revisão visual, snapshots/contact sheets, render multi-formato, consistência preview × render, export ZIP editável e versões/rollback. API em `server/src/routes/squadia/routes-studio.ts`: `POST /creative/hyperframes/create`, `/projects/:id/{edit,preview,render,validate,snapshot,export}`, `GET /projects/:id/timeline` e rota de preview `/projects/:id/view/:companyId/*`; `POST /creative/produce` aceita `renderEngine: auto|studio|hyperframes`.
- **Orquestração e qualidade**: `orchestrator.ts` detecta intenção de motion/HTML/GSAP e escolhe HyperFrames dinamicamente (ou respeita `renderEngine: studio|hyperframes`), com fallback explícito quando o componente falta; `pipeline.ts` suporta o ramo HyperFrames (`videoEngine`, `hyperframesProjectId`, `previewConsistency`, SRT/VTT). ReaVideo orienta ritmo/transições/câmera/luz como técnica via `referenceAnalysisId`. Ciclo: sandbox → lint → check Chromium → snapshots → revisão visual (scene graph autoral sintético + pixels + multimodal quando configurado) → refinamento → render → validação final/consistência. Edição incremental via `@hyperframes/sdk` (preserva elementos não envolvidos); timeline derivada e export OTIO documentam que a fonte de verdade é o HTML/CSS/JS e que tweens GSAP/subcomposições não são convertidos.
- **Multi-engine e skills/docs**: combinação real com Blender headless (render 3D) e modelo generativo local via Provider Gateway (`kind: text`, OpenAI-compatível em loopback sem segredo dedicado), além de Skia/Konva/FFmpeg/ComfyUI/ReaVideo. Skills sanitizadas no bundle: `hyperframes`, `hyperframes-cli`, `hyperframes-registry`, `media-use`, `reverse-any-video`, `style-sampling`; `producao-multimidia`, `identidade-visual`, `criativos-anuncios`, `artefatos-entregaveis` e `agents/diretor-criativo/AGENTS.md` atualizados. Arquitetura, licenças, evidências reais e limitações em `docs/HYPERFRAMES_INTEGRATION.md` e `THIRD_PARTY_NOTICES.md`.

## Novidades 3.3 — Integração nativa do ReaVideo (fb28)

- **Camada de inteligência audiovisual** (`src/reavideo.ts`, migração `005_reavideo.sql`, tabela `creative_video_analyses`): analisa/decompõe vídeos autorizados e persiste `VIDEO.md` (formato aberto videomd, validado por `rea-video videomd --check`), `breakdown.json`, storyboard, keyframes, timeline/OTIO, relatório, stems de áudio, metadados/proveniência, `knowledge` estruturado (evidência observada × inferência com `confidence`), `semantic` (gateway opcional) e limitações. Cache por SHA-256 + escopo empresa/cliente/campanha e leitura seletiva de seções do `VIDEO.md` para economizar tokens/reprocessamento. ReaVideo **não** substitui Skia/Konva/FFmpeg/Blender/ComfyUI/gateway — apenas informa e valida.
- **8 ferramentas novas** (`src/constants.ts`, `MANIFEST`): `creative_video_analyze`, `creative_video_decompose`, `creative_storyboard_extract`, `creative_camera_analyze`, `creative_audio_separate`, `creative_video_reference_import`, `creative_video_plan`, `creative_video_compare`. Execução assíncrona/persistente na fila (`reavideo.analyze`, `reavideo.stems`, `reavideo.camera`, `reavideo.storyboard`, `reavideo.plan`, `reavideo.compare`), com progresso, cancelamento, timeout e artefatos no Artifact Manager.
- **Componente gerenciado opcional `reavideo`** (`src/components.ts`): Apache-2.0 commit `fc2879f92e7392311aa312bbba2fe5c1a7c30362`, Python 3.12 via `uv` 0.14.0 (reaproveitando o runtime existente), dependências pinadas (`numpy`, `opencv-python-headless`, `pillow`, `pyyaml`, `videomd`, `onnxruntime` 1.32.0 em Linux/Windows e 1.23.2 em macOS — wheel disponível para macOS x64/arm64, `rapidocr-onnxruntime`, com remoção de `opencv-python` GUI), pesos ONNX fixos com tamanho/SHA-256 (UVR-MDX-NET-Inst_HQ_3, BandIt-v2, YuNet, MediaPipe FaceLandmarker, PP-OCRv4), progresso, verificação de integridade, launcher por plataforma, desinstalação e isolamento de processo; requer autorização explícita (~720 MB). FFmpeg/FFprobe existentes são reutilizados.
- **Provider Gateway**: nova operação `vision_analyze` (`analyzeImages`/`analyzeImagesWithProvider`) para provedores OpenAI-compatíveis e Gemini já configurados, com BYOK/segredos, autorização de gasto, custo/uso e fallback — sem segundo sistema de configuração de provedores. Sem provedor de visão, a análise local determinística continua e `semantic` declara indisponibilidade.
- **Planejamento e produção guiada**: `orchestrator.ts`/`pipeline.ts` aceitam `referenceVideo`/`spec.referenceAnalysisId` com validação de escopo cliente/campanha e status; usam ritmo, duração, enquadramento, luz e transições como técnica, mas reescrevem copy/prompts/ativos para o briefing e brand kit do cliente, registrando aviso de IP e limitações. `creative_storyboard_extract` cria projeto editável do Studio + OTIO + memória `storyboard`; `creative_video_compare` gera comparação determinística referência × entrega.
- **API/UI**: rotas `POST/GET /api/squadia/creative/video/analyses`, `GET /video/analyses/:id` (seções seletivas do `VIDEO.md`), `POST /video/analyses/:id/storyboard`, `POST /video/analyses/:id/compare`, `GET /components`, `POST /components/install` (install/uninstall). Aba “Referência audiovisual” em `/studio`: instalação autorizada, upload autorizado, pergunta em linguagem natural, gateway opcional, cenas/keyframes/evidências/inferências/técnicas/limitações, extrair storyboard, criar vídeo original e comparar com criação entregue.
- **Skills/agente e docs**: `producao-multimidia`, `identidade-visual`, `criativos-anuncios`, `artefatos-entregaveis` e `agents/diretor-criativo/AGENTS.md` adaptam a skill oficial do ReaVideo aos papéis SquadIA; arquitetura/evidências em `docs/REAVIDEO_INTEGRATION.md`; licenças do componente/pesos em `THIRD_PARTY_NOTICES.md`.

## Novidades 3.2 — Evolução do Creative Engine (fb28)

- **Creative Orchestration Engine** (`src/orchestrator.ts`, `creative_orchestrate`): plano criativo estruturado `squadia.creative-plan.v1` (conceito, big idea, direção de arte/fotografia/cinematografia, copy, storyboard multicenas com continuidade, tarefas decompostas, motor/operação/custo/fallback por tarefa, orçamento, critérios de revisão, riscos/limitações). Planejamento por LLM quando há provedor de texto autorizado e fallback determinístico declarado.
- **Creative Memory** (`src/creative-memory.ts`, `creative_memory_save/list/get/update`, tabela `creative_memory_items`): referências persistentes com escopo empresa/cliente/campanha, compartilhamento explícito, bloqueio cross-client/cross-campaign sem autorização; paleta, tipografia, `brandName`, tokens, continuidade, logo e produto aprovados são efetivamente aplicados à composição, ao planejamento, ao storyboard e à revisão.
- **Operações reais no pipeline**: referências visuais reais (`inputImages`) encaminhadas ao gateway; negociação de `text_to_image`, `image_to_image`, `inpainting`, `outpainting`, `upscaling`, `segmentation` e operações de vídeo; distinção explícita entre vídeo generativo e animação programática; falha explícita quando a operação exigida não é suportada, sem substituição silenciosa.
- **Vídeo multicenas profissional**: vídeo programático com cenas compostas, produto/logo aprovados, motion/transições, trilha original procedural (`synthesizeProceduralMusicBed`), narração Piper/TTS quando disponível (limitação explícita quando ausente), legendas queimadas + sidecars SRT/VTT; vídeo generativo por cenas (clipes + keyframes); montagem final via `assembleVideoClips` ou `renderStoryboardFrames`; regeneração individual de cena via edição incremental.
- **Creative Quality Engine**: revisão híbrida com dimensões 0–100 (estética, composição, hierarquia, legibilidade, brief, marca, realismo, artefatos, consistência visual, continuidade temporal, técnico-audiovisual); modo `premium` exige revisão multimodal e fica `needs_revision` sem artefato se não houver provedor de visão; nunca aprova só por validade técnica.
- **Edição incremental e versionamento** (`src/incremental-edit.ts`, `creative_incremental_edit`): operações estruturadas PT/EN (título, corpo, CTA, texto, camada, produto, logo, fundo, paleta, iluminação, cenas, narração, formato, estilo) preservando camadas não envolvidas, com `changedLayers`/`preservedLayers`, `editHistory`, lineage e nova versão; `POST /api/squadia/creative/projects/:id/restore` para rollback.
- **Governança do gateway**: provedor `kind: "text"` + `generateText`, `models` por operação, `fallbackProviderIds`/fallback automático transitório, `estimateOperationCost`, uso agregado por empresa (`creative_provider_usage`), filtros de parâmetros oficiais OpenAI/Gemini. `creative_provider_usage` expõe chamadas, custo, operações, modelos e provedores.
- **Studio UI/API**: upload/seleção de referências, memórias, orçamento/autorização de gasto, provedor/modelo, modo de vídeo, storyboard com regeneração de cena, dimensões/sidecars, export/import de projeto editável, histórico/restauração de versões; rotas novas `POST /creative/assets`, `GET/POST/PATCH /creative/memories`, `POST /creative/projects/:id/restore` e `POST /creative/produce` estendido.
- **Skills e agente**: `producao-multimidia`, `identidade-visual`, `criativos-anuncios`, `artefatos-entregaveis` e `agents/diretor-criativo/AGENTS.md` com papéis (Creative Director, Art Director, Graphic Designer, Motion Designer, Video Producer, 3D Artist, Brand Guardian, Visual Quality Reviewer), uso coordenado das ferramentas, restrições e critérios de qualidade.

## Novidades 3.0 (fb28)

- **Creative Studio em camadas** (`squadia.studio.v1`): imagem/banner/anúncio/carrossel/vídeo/story/thumbnail com camadas `rect/ellipse/line/polygon/star/text/image/video/vector/group/audio`, gradientes, sombras/filtros, máscaras (rect/elipse/path/alpha), keyframes com easing, transições, tipografia com fontes OFL, crop/fit e timeline com áudio/marcadores. Render server-side em **Skia** (`@napi-rs/canvas`) e export de vídeo com **FFmpeg**; edição e preview em tempo real na UI com **Konva** (`react-konva`). Projetos editáveis, versionados (snapshot + hash + restore) e reutilizáveis.
- **OpenTimelineIO**: import/export JSON `Timeline.1` (Stack/Track/Clip/Gap/ExternalReference/Transition) em TypeScript nativo, com round-trip fiel via `metadata.squadia_studio`.
- **Creative Asset Library**: ativos persistentes segregados por empresa/cliente/campanha com tipo, tags, status/aprovação, SHA-256, proveniência preservada, licença, versão e histórico (`creative_assets`, `creative_asset_versions`); diretório `<dataDir>/assets/<company>/<client>/<campaign>/`. Inclui prompts/workflows textuais, brand kits, fotos de produto, personagens, moodboards, modelos 3D, texturas, fontes, logos, templates, máscaras e referências. Pipeline só reutiliza ativos **aprovados**.
- **Gateway multimodal** (`creative_provider_capabilities`, `creative_media_generate`, `creative_design_bridge`): adaptadores para **OpenAI Images**, **Google Gemini / Nano Banana / Gemini Omni / Veo**, **fal.ai**, **Replicate**, **Runway**, **ComfyUI**, **Canva Connect API** e **Penpot**; operações `text_to_image`, `image_to_image`, `image_to_video`, `text_to_video`, `video_to_video`, `inpainting`, `outpainting`, `upscaling`, `segmentation` + `design_list`/`design_export`. Cada provedor declara operações, disponibilidade, formatos, limites, custo, suporte a referência visual e licença. Mantém governança de custo/segredo e o `ProviderService` legado.
- **Blender headless** (`creative_blender_render`, `creative_blender_export`): cena estruturada `squadia.blender.scene.v1` (primitivas, malhas, imports GLB/glTF/OBJ/FBX/STL, PBR/texturas, luzes, câmera, keyframes, Cycles/EEVEE Next/Workbench) executada em workspace isolado com `--factory-startup --disable-autoexec`, sem shell; render still/animação (frames → MP4) e export `.blend/GLB/glTF/OBJ/FBX/STL`. Componente `blender` 4.2.9 LTS oficial com SHA-256 fixado e instalação sob autorização.
- **ComfyUI gerenciado**: provedor HTTP/workflows + componente `comfyui` que instala runtime local sem Python/Node/Docker manuais (`uv` 0.14.0 + ComfyUI em commit fixo `b4856d12…`, SHA-256, Python 3.12 gerenciado e venv); quando instalado, o engine inicia o launcher em porta loopback livre e o expõe como `comfyui-managed`. Modelos/checkpoints são baixados à parte respeitando licenças.
- **Pipeline de produção** (`creative_production_run/get/list`): briefing → direção de arte → seleção de referências aprovadas → geração de ativo (quando autorizada) → composição determinística (texto/logo/produto fiéis) → renderização real → revisão visual no arquivo renderizado (determinística + scene graph + OCR/multimodal quando configurado) → refinamento limitado por tentativas/custo/tempo → entrega no Artifact Manager (`pending_approval`). Nunca aprova só por validade técnica: exige score ≥ threshold (mín. 85; padrão 88), zero falhas críticas e bloqueia fotorrealismo sem revisão multimodal.
- **Recomendação de motor** (`creative_recommend_engine`): escolhe Studio/Blender/ComfyUI/provedores externos/ponte de design conforme objetivo, qualidade, hardware (CPU/GPU/VRAM/memória), referências, orçamento e fidelidade de produto/logo/texto.
- **Hardware e capacidades** (`src/hardware.ts`, `creative_system_info`): perfil de hardware multiplataforma, relatório de capacidades com indisponibilidades/fallbacks por SO/arquitetura/GPU e status dos componentes gerenciados.
- **UI Creative Studio** (`/studio`), **AI-first para usuários leigos**: a aba padrão “Criar com IA” recebe um pedido em linguagem natural, deriva título/apoio/CTA e formato, usa marca/ativos aprovados, executa o pipeline autônomo em tempo real (briefing → direção de arte → composição → render → revisão → entrega), mostra preview/download e aceita “Pedir ajuste à IA” conversacional. “Minhas criações” lista entregas/revisões; “Biblioteca” aprova/arquiva ativos; “Avançado” mantém o editor manual Konva (timeline/keyframes/render/OTIO) como opção secundária para designers.

Lista completa de ferramentas: `src/manifest.ts` (**99 tools**, prefixo `squadia.creative-engine:` no catálogo de agentes).

## Funcionalidades preservadas (2.0 e 1.0)

- **Art Direction Engine** (`creative_art_direction`, `creative_art_direction_get`): 15 perfis de segmento, conceito, moodboard, fotografia/iluminação, composição, tipografia, paleta do cliente (nunca aplica estética SquadIA a clientes), prompts de assets e motion.
- **Scene Graph Engine** (`creative_scene_save/get/list/adapt/render`): `squadia.scene.v1` versionado, camadas, grid/auto-layout, tipografia medida (opentype.js + fontes OFL), autoFit, auditoria de layout, adaptação de formatos (1:1, 4:5, 9:16, 16:9, 1.91:1, 3:4), render Resvg/Sharp.
- **Media Generation 2.0** (`creative_generate_asset`, `creative_edit_asset`): assets separados da composição, provedores OpenAI/ComfyUI, operações locais determinísticas (`generative: false` quando aplicável), remove/replace background, inpaint/outpaint/upscale.
- **Visual Quality Engine** (`creative_visual_review`): rubrica 0–100 (25/20/15/15/15/10), limiar 85, evidências, falhas críticas; OCR/multimodal só com provedor de visão, métodos declarados honestamente.
- **Vídeo/motion**: `creative_video_storyboard`, `creative_render_video_timeline` (Scene Graph por frame, keyframes, transições, narração/trilha, legendas queimadas + SRT/VTT, revisão de frames), `creative_generate_voiceover`, `creative_transcribe_audio`, `creative_generate_subtitles`, `creative_mix_audio`, legados `creative_compose_video`/`creative_generate_motion_graphics`.
- **Imagens/carrosséis/documentos/apresentações/render/conversão**: `creative_generate_image`, `creative_edit_image`, `creative_generate_carousel`, `creative_create_document`, `creative_create_presentation`, `creative_render`, `creative_convert_file`.
- **Validação/entrega/gestão**: `creative_validate_artifact`, `creative_register_artifact`, `creative_request_approval`, `creative_list_artifacts`, `creative_job_status/wait/cancel`, `creative_jobs_list`, `creative_system_info`, `creative_components_status`, `creative_components_install`.

## Arquitetura

```
src/
  manifest.ts / worker.ts       Manifesto V1 + registro das tools no PluginContext
  engine.ts                     Orquestração, bridge com host, executors de jobs
  sql-store.ts                  Persistência no schema plugin_squadia_creative_55108a1ae6
  job-queue.ts                  Fila persistente (DB), concorrência, timeout, cancelamento, recuperação
  studio.ts                     Creative Studio: modelo squadia.studio.v1, render Skia, vídeo FFmpeg, OTIO
  asset-library.ts              Biblioteca de ativos, segregação, versões, proveniência/licença
  provider-gateway.ts           Gateway multimodal (adaptadores por tipo, capacidades, custos)
  blender.ts                    Blender headless isolado (spec estruturada + script Python + execução)
  pipeline.ts                   Pipeline de produção (briefing → orquestração → ... → revisão → refinamento → entrega)
  orchestrator.ts               Creative Orchestration Engine (plano criativo, storyboard, tarefas, LLM/rules)
  creative-memory.ts            Memória criativa persistente, isolamento e resolução de referências
  incremental-edit.ts           Edição incremental estruturada, preservação de camadas e lineage
  reavideo.ts                   ReaVideo: knowledge observado/inferido, VIDEO.md/videomd, storyboard/camera/prompt, comparação
  hyperframes.ts                HyperFrames: gerador original, sandbox estático, SDK edits, timeline/OTIO, export, runtime
  hardware.ts                   Detecção de hardware/capacidades/fallbacks multiplataforma
  components.ts / archive.ts    Catálogo, download HTTPS, SHA-256, extração zip/tar.gz/tar.xz/dmg, runtime ComfyUI
  process-runner.ts             Execução allowlisted sem shell, timeout/abort, ambiente mínimo, saída limitada
  media.ts / fonts.ts           Probe/encoders FFmpeg; fontes OFL embarcadas e métricas reais
  providers.ts                  ProviderService legado (OpenAI-compatível/ComfyUI; TTS/STT/visão)
  art-direction.ts / scene-builder.ts / scene-graph.ts / media-assets.ts / visual-review.ts / timeline.ts
  composer.ts / image-ops.ts / video.ts / audio.ts / subtitles.ts / documents.ts / presentations.ts / render.ts
  validation.ts / brand.ts / templates.ts / artifact-service.ts / source-resolver.ts / paths.ts
migrations/001_creative_engine.sql
migrations/002_creative_engine_v2.sql
migrations/003_creative_studio.sql     Studio projects/versions, assets/versions, production runs/steps
migrations/004_creative_evolution.sql  Creative Memory + índice de uso por empresa
migrations/005_reavideo.sql            Análises audiovisuais ReaVideo (escopo/cliente/campanha, VIDEO.md, knowledge)
assets/fonts/                           Fontes OFL + licenças (copiadas para dist/fonts)
tests/                                  Testes reais (studio/render/OTIO, assets, gateway mock HTTP, Blender mock, pipeline, SQL, manifest, regressão visual)
```

### Banco de dados

Namespace `plugin_squadia_creative_55108a1ae6` (slug `squadia_creative` + hash do plugin key):

- `creative_brand_kits`, `creative_templates`, `creative_jobs`, `creative_job_events`, `creative_artifacts`, `creative_components`, `creative_provider_usage`
- `creative_art_directions`, `creative_scenes`, `creative_visual_reviews`
- `creative_studio_projects`, `creative_studio_versions`
- `creative_assets`, `creative_asset_versions`
- `creative_production_runs`, `creative_production_steps`
- `creative_memory_items` (migração 004; memória criativa com escopo e compartilhamento explícito)
- `creative_video_analyses` (migração 005; análises audiovisuais ReaVideo com escopo/cliente/campanha, `VIDEO.md`, `breakdown.json`, `knowledge`, `semantic`, limitações e artefatos)

O plugin usa `ctx.db.query/execute` (validado pelo host) e lê `public.heartbeat_runs` (core read table) para resolver a issue da run atual. A fila faz poll a cada ~2 s (`SQUADIA_CREATIVE_QUEUE_POLL_MS`) para permitir render enfileirado pela UI.

### Entrega de artefatos

Arquivos são copiados para `<dataDir>/artifacts/<companyId>/` e registrados em `creative_artifacts` (versão, SHA-256, attachmentId, workProductId, reviewState, metadados). Artefatos criados sem issue (Creative Studio, HyperFrames, ReaVideo, pipeline pela UI) são publicados automaticamente na issue da empresa **Estúdio Criativo — Artefatos** (`originId: squadia-creative-studio-artifacts`, origem `plugin:squadia.creative-engine`), garantindo que apareçam na página **Artefatos** do Paperclip; o backfill idempotente publica artefatos antigos no início do worker e a projeção de Artefatos inclui anexos de issues de origem `plugin:*`. Com issue, `ctx.issues.createAttachment` anexa via storage do Paperclip e cria work product `artifact` quando há run registrada. Renderizações do Studio pela UI (sem issue) ficam disponíveis para preview/download pelas rotas `/api/squadia/creative/artifacts/:id/content`.

### Fila persistente

Concorrência configurável (padrão 2), progresso/eventos, timeout (padrão 10 min, máx. 30 min), cancelamento, recuperação após reinício (`queued`/`interrupted_by_restart`). Ferramentas retornam `jobId` se o job exceder ~20 s; use `creative_job_wait`.

### Componentes e licenças

| Componente | Licença | Plataformas | Observação |
|---|---|---|---|
| `ffmpeg` (FFmpeg + FFprobe) | LGPL-2.1-or-later | Linux x64/arm64, Windows x64/arm64 (BtbN LGPL tag fixa); macOS arm64/x64 (ffmpeg-lgpl, sem ffprobe) | Essencial, instala automaticamente. |
| `piper` / vozes | MIT | Linux/macOS/Windows | Requer autorização. |
| `whisper` (whisper.cpp) / modelos | MIT | Linux/Windows (macOS via `SQUADIA_WHISPER_PATH`) | Requer autorização. |
| `blender` 4.2.9 LTS | GPL-3.0-or-later | Linux x64 tar.xz, Windows x64 zip, macOS arm64/x64 dmg | Builds oficiais com SHA-256; requer autorização; extração dmg via `hdiutil`. |
| `comfyui` | GPL-3.0-only (ComfyUI) + dependências/modelos próprios | Linux x64/arm64, Windows x64/arm64, macOS arm64/x64 | Runtime gerenciado via `uv` 0.14.0 + ComfyUI commit fixo (SHA-256); requer autorização; modelos/checkpoints baixados pelo usuário. |
| `reavideo` | Apache-2.0 (ReaVideo) + dependências/pesos com licenças próprias (BandIt CC BY-SA 4.0, UVR, OpenCV, MediaPipe, RapidOCR) | Linux x64/arm64, Windows x64/arm64, macOS arm64/x64 | Runtime gerenciado via `uv` 0.14.0 + Python 3.12 + commit fixo `fc2879f9…`; dependências e pesos ONNX com tamanho/SHA-256 fixos; requer autorização (~720 MB); launcher por plataforma e uninstall. |
| `hyperframes` | Apache-2.0 (HyperFrames); Node.js MIT; Chromium BSD-style; GSAP 3.15.0 Standard no-charge; dependências npm com licenças próprias | Linux x64/arm64, macOS x64/arm64, Windows x64 (**sem Windows ARM64** por ausência de chrome-headless-shell oficial) | Node 22.19.0 + pacotes HyperFrames 0.10.82 + GSAP local + Chromium headless-shell 158.0.8127.107 + Registry curado em commit fixo; SHA-256/tamanho verificados; requer autorização (~650 MB); reutiliza FFmpeg/FFprobe; render offline com rede restrita e telemetria desligada. |

Dependências npm do runtime: `sharp` (Apache-2.0 / libvips LGPL), `@resvg/resvg-js` (MPL-2.0), **`@napi-rs/canvas` (MIT; binários Skia por plataforma)**, `pdf-lib` (MIT), `docx` (MIT), `pptxgenjs` (MIT), `fflate` (MIT), `opentype.js` (MIT). A UI usa `konva`/`react-konva` (MIT). Detalhes em `THIRD_PARTY_NOTICES.md`.

### Provedores externos

Configuração por empresa (`instanceConfigSchema`):

- Flags: `externalProvidersEnabled`, `allowPaidProviders`, `maxExternalCallsPerJob`, `maxCostCentsPerJob`.
- Shorthands: `openaiBaseUrl`, `openaiApiKey` (secret-ref), `openaiImageModel/TtsModel/TtsVoice/SttModel/VisionModel/TextModel`; `comfyuiUrl`, `comfyuiApiKey`, `comfyuiWorkflow`, `comfyuiCheckpoint`.
- `providers[]`: `{ id, kind: image|video|tts|stt|vision|design|multimodal|text, type: openai|comfyui|gemini|google|fal|replicate|runway|canva|penpot, baseUrl, secretRef, secretRefSecondary, model, models (mapa operação→modelo), fallbackProviderIds, voice, workflow, checkpoint, enabled, costPerCallCents, timeoutMs, capabilities, formats, limits, pricingNote, extra }`. Provedores `text` (OpenAI-compatível `/chat/completions` ou Gemini `generateContent`) alimentam o planejador criativo quando autorizados; chamadas e custos são registrados em `creative_provider_usage` (ferramenta `creative_provider_usage` agrega por empresa/operação/modelo).
- Segredos resolvidos em tempo de chamada via `ctx.secrets.resolve`; nunca logados/gravados. Provedores pagos exigem `allowPaidProviders`, teto configurado e `authorizeSpend: true`; uso em `creative_provider_usage`.
- Sem provedor de visão (`kind: vision`/`multimodal` compatível com `/chat/completions` ou provedor Google via gateway), a revisão declara `methods.multimodal/ocr = "unavailable"`.

### Diretório de dados e segurança

- Padrão: app data do SquadIA (`~/.local/share/com.squadia.desktop/creative-engine` no Linux; `~/Library/Application Support/com.squadia.desktop/creative-engine` no macOS; `%LOCALAPPDATA%\com.squadia.desktop\creative-engine` no Windows); sobrescrevível por `dataDir` absoluto ou `SQUADIA_CREATIVE_DATA_DIR`.
- Layout: `components/`, `jobs/`, `artifacts/`, `brands/`, `tmp/`, `assets/<company>/<client>/<campaign>/`, `studio/`.
- `filePath` só é aceito dentro do diretório de dados ou `SQUADIA_CREATIVE_ALLOWED_ROOTS`; prefira `attachmentId`/`artifactId`/`assetId`.
- Processos externos via `spawn` sem shell, ambiente mínimo (sem segredos), timeout/abort, saída limitada; Blender em workspace isolado copiando assets e sem caminhos do host; ComfyUI gerenciado em loopback com porta dinâmica.
- Downloads exigem HTTPS com SHA-256/tamanho verificados; archives têm proteção contra path traversal e limites; `.dmg` só é extraído no macOS via `hdiutil`.
- Documentos do Studio/OTIO são validados e sanitizados no worker e nas rotas da UI (limites de tamanho/camadas/chaves; sem protótipos/URLs remotas implícitas).

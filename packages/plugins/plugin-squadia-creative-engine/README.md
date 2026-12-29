# SquadIA Creative Engine 2.0 (`squadia.creative-engine`)

Plugin nativo do Paperclip que transforma briefing em **criativos com qualidade de agência**: direção de arte por segmento, composição em scene graph editável/versionada, geração/edição de assets separada da composição, vídeo em timeline com storyboard/keyframes, revisão de qualidade visual 0–100 com evidências e entrega versionada no **Artifact Manager** (anexos + work products `artifact`). Local-first, multiplataforma (Linux/Windows/macOS x64/arm64) e com provedores externos opcionais governados por custo/credenciais.

## O que ele faz

- **Art Direction Engine:** `creative_art_direction`/`creative_art_direction_get` geram plano por segmento (saúde, food, tech, varejo, beleza, imobiliário, educação, fitness, jurídico, finanças, indústria, turismo, pets, serviços, genérico): conceito, moodboard, fotografia/iluminação, composição, tipografia embarcada, paleta do cliente (nunca aplica a estética SquadIA a clientes), prompts de assets e direção de motion. 15 perfis de segmento com paletas/fontes/layouts distintos.
- **Scene Graph Engine:** `creative_scene_save/get/list/adapt/render` com documento `squadia.scene.v1` versionado: camadas `text/image/shape/vector/group/frame`, posição/escala/rotação/opacidade/sombras/máscaras/clip, grids e auto-layout (`stack`/`row`/`grid`), tipografia com medição real (opentype.js + fontes OFL embarcadas: Inter, Poppins, DM Serif Display, Bebas Neue), kerning, quebra balanceada, autoFit e auditoria de overflow/corte/sobreposição/contraste/distorção. Adaptação inteligente para 1:1, 4:5, 9:16, 16:9, 1.91:1 e 3:4. Renderização com Resvg/Sharp; templates agora são pontos de partida.
- **Media Generation Engine:** `creative_generate_asset` e `creative_edit_asset` separam geração de assets (sem texto/logo) da composição final: provedores OpenAI-compatível/ComfyUI com `productImages`/`referenceImages` para preservar produto, remove/replace background, inpaint/outpaint e upscale (locais informam honestamente `generative: false`); `provider: "local"` cria fundos/padrões procedurais. Requer autorização para gasto em provedores pagos.
- **Visual Quality Engine:** `creative_visual_review` pontua o artefato efetivamente renderizado em 0–100 (composição 25, elementos visuais 20, tipografia 15, marca 15, briefing 15, técnico 10), com limiar 85 e zero falhas críticas; combina verificações determinísticas + scene graph, OCR e modelo multimodal apenas quando um provedor de visão está configurado (métodos declarados como `vision` ou `unavailable` — nunca inventa revisão por IA). Persiste revisões e evidências.
- **Vídeo/motion 2.0:** `creative_video_storyboard` monta storyboard cinematográfico (beats, narração, câmeras, transições, keyframes, legendas) e `creative_render_video_timeline` renderiza MP4/WebM quadro a quadro pelo Scene Graph com keyframes/easing, transições, mix de narração/trilha, legendas queimadas + SRT/VTT e revisão de frames representativos.
- **Imagens legado/editorial:** `creative_generate_image` com `artDirectionId`/`brief`/`segment`/`engine:"scene-graph"` usa o pipeline 2.0; sem esses campos mantém o compositor clássico de templates. Edição de imagem (crop, resize, compressão, overlays) e carrosséis multi-slide com PDF continuam disponíveis.
- **Vídeo e motion:** `creative_compose_video` (cenas, transições fade, Ken Burns, narração + música com ducking/sidechain, legendas gravadas e sidecar SRT/VTT) e `creative_generate_motion_graphics` (animação quadro a quadro com SVG → Resvg → FFmpeg, estilos `fade`, `slide-up`, `zoom`, `typewriter`, `reveal`, `pulse`, `slide-left`).
- **Áudio e fala:** narração local com **Piper TTS**, transcrição local com **whisper.cpp** (modelos ggml tiny/base), geração de legendas SRT/VTT e mixagem/transcodificação via FFmpeg.
- **Documentos e apresentações:** `creative_create_document` (MD/HTML/PDF/DOCX com capa, títulos, listas, tabelas, callouts e rodapé), `creative_create_presentation` (PPTX real via pptxgenjs + PDF/PNG de preview), `creative_render` (SVG/HTML → PNG/JPEG/WebP/PDF; HTML via Chromium headless isolado sem JS/rede).
- **Conversão/compressão:** imagens, áudios e vídeos (`creative_convert_file`) com limite de tamanho (`maxBytes`), bitrate, fps, resolução, corte e extração de frame.
- **Validação técnica e entrega:** `creative_validate_artifact` (dimensões, proporção, duração, codecs, FPS, páginas, PDF/DOCX/PPTX, legendas, idioma, placeholders, brilho/contraste, cores da marca — não substitui a revisão estética), `creative_register_artifact`, `creative_request_approval`, `creative_list_artifacts`.
- **Sistema e componentes:** detecção de SO/arquitetura/CPU/GPU/memória/encoders, catálogo com licença/tamanho/SHA-256, instalação com verificação de integridade e autorização para itens pesados.

Lista completa de ferramentas: veja `src/manifest.ts` (**40 tools**, prefixo `squadia.creative-engine:` no catálogo de agentes).

## Arquitetura

```
src/
  manifest.ts / worker.ts     Manifesto V1 + registro das tools no PluginContext
  engine.ts                   Orquestração, bridge com o host e executors dos jobs
  sql-store.ts                Acesso ao schema plugin_squadia_creative_55108a1ae6
  job-queue.ts                Fila persistente (DB), concorrência, timeout, cancelamento, recuperação
  components.ts / archive.ts  Catálogo de componentes, download HTTPS, SHA-256, extração zip/tar.gz/tar.xz
  process-runner.ts           Execução allowlisted de binários (sem shell), timeout/abort, env mínimo
  media.ts                    Probe (ffprobe/ffmpeg), seleção de encoders, aceleração + fallback CPU
  providers.ts                Provedores externos opcionais (OpenAI-compatível, ComfyUI), segredos e custos
  fonts.ts                    Registro de fontes OFL embarcadas, resolução multiplataforma, métricas reais (opentype.js)
  art-direction.ts            Art Direction Engine (15 segmentos, conceito/moodboard/paleta/tipografia/prompts)
  scene-builder.ts            Composição inicial de alta qualidade a partir da direção de arte
  scene-graph.ts              Scene Graph Engine (layout, auditoria, SVG, render, adaptação)
  media-assets.ts             Prompts de assets, asset procedural local, edições Sharp (recorte/fundo/upscale/extensão)
  visual-review.ts            Visual Quality Engine (rubrica 0–100, evidências, OCR/multimodal opcional)
  timeline.ts                 Storyboard e timeline de vídeo por frames do Scene Graph
  composer.ts / image-ops.ts  Composição legada/template + integração art-directed, edição, compressão
  video.ts / audio.ts / subtitles.ts  FFmpeg, Piper, whisper.cpp, SRT/VTT, mixagem
  documents.ts / presentations.ts / render.ts  PDF/DOCX/MD/HTML/PPTX/PNG/SVG
  validation.ts               Validação técnica + visual + de marca
  brand.ts / templates.ts     Brand kit por empresa e templates parametrizados
  artifact-service.ts         Cópia versionada, registro e upload via ctx.issues.createAttachment
  source-resolver.ts          Origens permitidas: attachmentId, artifactId, filePath autorizado, dataBase64
migrations/001_creative_engine.sql
migrations/002_creative_engine_v2.sql  Art directions, scenes versionadas, revisões visuais
assets/fonts/                 Fontes OFL licenciadas + textos de licença (copiadas para dist/fonts)
tests/                        Testes reais de geração, render, validação, fila, componentes, provedores, regressão visual (tests/visual-refs)
```

### Banco de dados

Namespace derivado pelo host: `plugin_squadia_creative_55108a1ae6` (slug `squadia_creative` + sha256 do plugin key). Tabelas:

- `creative_brand_kits`, `creative_templates`
- `creative_jobs`, `creative_job_events` (fila persistente e logs por job)
- `creative_artifacts` (versão, sha256, caminho local, attachmentId, workProductId, reviewState, metadados)
- `creative_components` (componentes instalados, licença, sha256, binários)
- `creative_provider_usage` (chamadas externas e custo estimado por job)

O plugin usa `ctx.db.query/execute` (validador SQL do Paperclip) e `ctx.db.query` em `public.heartbeat_runs` (core read table) para resolver a issue da run atual quando `issueId` não é informado.

### Entrega de artefatos

Toda geração copia o arquivo para `<dataDir>/artifacts/<companyId>/` e registra uma linha em `creative_artifacts` (versão incrementada por `slug` + issue). Quando há issue, chama `ctx.issues.createAttachment` (capability `issue.attachments.write`), que:

1. valida empresa/issue, tipo permitido, tamanho e sanitização de SVG;
2. grava no storage do Paperclip (`issues/<issueId>`);
3. cria o anexo e, quando `createdByRunId` é uma run registrada, o **work product `artifact`** no Artifact Manager.

O evento também é registrado em `activity_log` (`issue.attachment.created`).

### Fila persistente

Jobs longos (render, vídeo, download de componentes, TTS/STT) passam pela fila em `creative_jobs`:

- **Concorrência** configurável (padrão 2).
- **Progresso** (`progress`, `progressLabel`) + eventos (`creative_job_events`).
- **Timeout** por job (padrão 10 min; máximo 30 min) com abort de FFmpeg/Piper.
- **Cancelamento** (`creative_job_cancel`) encerra o processo e marca `canceled`.
- **Recuperação após reinício**: jobs `running` órfãos voltam para `queued` se ainda há tentativas, ou falham com `interrupted_by_restart`.
- Ferramentas retornam `jobId` se o job não terminou em ~20s; use `creative_job_wait` para aguardar.

### Componentes e licenças

O binário do plugin não inclui FFmpeg GPL. Os componentes são baixados de builds **LGPL** com SHA-256 fixado no catálogo (`src/components.ts`):

| Componente | Licença | Plataformas | Observação |
|---|---|---|---|
| `ffmpeg` (FFmpeg + FFprobe) | LGPL-2.1-or-later | Linux x64/arm64, Windows x64/arm64 (BtbN LGPL, tag fixa `autobuild-2026-12-28-13-27`); macOS arm64/x64 (mt-mograph `ffmpeg-lgpl` 8.1.2, somente FFmpeg) | Essencial, instala automaticamente quando necessário. No macOS o probe usa fallback `ffmpeg -i` (sem ffprobe). |
| `piper` | MIT | Linux x64/arm64, macOS x64/arm64, Windows x64 | Requer autorização (`authorize=true`). |
| `piper-voice-*` (pt-BR Faber, en-US Lessac, es-ES Davefx) | MIT | Todas | ~63 MB cada; requer autorização. |
| `whisper` (whisper.cpp CLI) | MIT | Linux x64/arm64, Windows x64/arm64 | macOS usa provedor STT externo ou `SQUADIA_WHISPER_PATH`. |
| `whisper-model-tiny` / `whisper-model-base` | MIT | Todas | ~74 MB / ~141 MB; requer autorização. |

`sharp` (Apache-2.0; libvips LGPL-2.1-or-later), `@resvg/resvg-js` (MPL-2.0), `pdf-lib` (MIT), `docx` (MIT), `pptxgenjs` (MIT) e `fflate` (MIT) são dependências npm embutidas no runtime do lado Paperclip (binários nativos por plataforma). Chromium/Chrome não é redistribuído: `creative_render` para HTML usa Chromium do sistema ou `SQUADIA_CHROMIUM_PATH`, com `--disable-javascript`, bloqueio de DNS externo, perfil temporário e isolamento; SVG/PDF/DOCX/PPTX/HTML→PDF via `creative_create_document` não dependem de Chromium. Detalhes em `THIRD_PARTY_NOTICES.md`.

### Provedores externos (opcionais)

Configuração por empresa (`instanceConfigSchema`):

- `externalProvidersEnabled: true` (obrigatório para qualquer provedor externo)
- `openaiBaseUrl`, `openaiApiKey` (`secret_ref`), `openaiImageModel`, `openaiTtsModel`, `openaiTtsVoice`, `openaiSttModel`, `openaiVisionModel`
- `comfyuiUrl`, `comfyuiApiKey` (`secret_ref`), `comfyuiWorkflow` (workflow com placeholders `{{prompt}}`, `{{width}}`, `{{height}}`, `{{seed}}`, `{{input_image}}`, `{{mask_image}}`), `comfyuiCheckpoint`
- `providers[]`: `{ id, kind: image|video|tts|stt|vision, type: openai|comfyui, baseUrl, secretRef, model, voice, workflow, checkpoint, costPerCallCents, timeoutMs }`
- `kind: "vision"` (`/chat/completions` com `image_url` data URI) é usado apenas pela revisão multimodal/OCR; sem provedor configurado a revisão declara `methods.multimodal = "unavailable"` e `methods.ocr = "unavailable"`. Edições com máscara usam `/images/edits` (OpenAI-compatível) ou workflow ComfyUI com `{{input_image}}`/`{{mask_image}}`.
- `allowPaidProviders`, `maxExternalCallsPerJob`, `maxCostCentsPerJob`

Segredos nunca são gravados em log/config/artefato: são resolvidos em tempo de chamada via `ctx.secrets.resolve`. Provedores pagos exigem `allowPaidProviders`, teto de custo e `authorizeSpend: true` na chamada; cada chamada é registrada em `creative_provider_usage`. O catálogo de provedores é extensível (novos adaptadores podem ser adicionados em `src/providers.ts`).

### Diretório de dados e segurança

- Padrão: app data do SquadIA (`~/.local/share/com.squadia.desktop/creative-engine` no Linux; `~/Library/Application Support/com.squadia.desktop/creative-engine` no macOS; `%LOCALAPPDATA%\com.squadia.desktop\creative-engine` no Windows). Pode ser sobrescrito por `dataDir` (absoluto) ou `SQUADIA_CREATIVE_DATA_DIR`.
- Entradas `filePath` só são aceitas dentro do diretório de dados do Creative Engine ou de `SQUADIA_CREATIVE_ALLOWED_ROOTS` (separados por `path.delimiter`); prefira `attachmentId`/`artifactId`.
- Processos externos são executados com `spawn` sem shell, ambiente mínimo (sem segredos), allowlist de binários do catálogo, timeout/abort e captura limitada de saída.
- Nenhum download ocorre sem HTTPS; componentes têm tamanho e SHA-256 verificados; arquivos `.zip/.tar.gz` têm proteção contra path traversal e limites de entradas/tamanho. `.tar.xz` usa o `tar` do sistema para extração.

## Build, testes e desenvolvimento

```bash
pnpm --dir paperclip --filter @paperclipai/plugin-squadia-creative-engine build
pnpm --dir paperclip --filter @paperclipai/plugin-squadia-creative-engine typecheck
pnpm --dir paperclip --filter @paperclipai/plugin-squadia-creative-engine test
```

Requisitos para o build: compilar antes `@paperclipai/plugin-sdk` (inclui `issues.createAttachment` e capability `issue.attachments.write`). O build copia `assets/fonts/` (fontes OFL + licenças) para `dist/fonts/` para que o worker empacotado resolva as mesmas fontes em Linux/Windows/macOS. Os testes cobrem geração real de imagens/PDF/DOCX/PPTX/vídeo/áudio/GIF, render SVG/HTML, validação, análise de fila, instalação de componentes via HTTP local com SHA-256, provedores externos com servidor HTTP local (OpenAI-compatível/ComfyUI, edição com máscara, visão multimodal, gasto/limites/segredos), Art Direction Engine (segmentos distintos), Scene Graph (layout/auditoria/adaptação/versionamento), Media Assets (procedural local, recorte/fundo/upscale/extensão), Visual Quality Engine (rubrica 85, falhas críticas, OCR/multimodal), timeline de vídeo com áudio/legendas, regressão visual contra imagens de referência em `tests/visual-refs/` (atualize com `UPDATE_VISUAL_REFS=1`), fontes/licenças multiplataforma, validação SQL contra os validadores do Paperclip e o schema do manifesto. Total atual: **86 testes**.

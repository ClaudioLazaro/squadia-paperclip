# Third-party notices — SquadIA Creative Engine

Este plugin distribui ou baixa os componentes abaixo. Nenhum binário GPL do FFmpeg é embutido ou baixado pelo catálogo padrão.

## Bibliotecas npm (embutidas no runtime do plugin)

| Pacote | Versão | Licença | Projeto |
|---|---|---|---|
| `sharp` | 0.35.6 | Apache-2.0 (binários libvips: LGPL-2.1-or-later) | https://sharp.pixelplumbing.com/ · https://www.libvips.org/ |
| `@resvg/resvg-js` | 2.6.2 | MPL-2.0 | https://github.com/thx/resvg-js |
| `pdf-lib` | 1.17.1 | MIT | https://pdf-lib.js.org/ |
| `docx` | 9.22.0 | MIT | https://docx.js.org/ |
| `pptxgenjs` | 4.0.1 | MIT | https://gitbrent.github.io/PptxGenJS/ |
| `fflate` | 0.8.4 | MIT | https://github.com/101arrowz/fflate |
| `opentype.js` | 1.3.4 | MIT | https://opentype.js.org/ |
| `@napi-rs/canvas` | 0.1.80 | MIT (bindings nativos Skia; binários `@napi-rs/canvas-*` por SO/arch) | https://github.com/Brooooooklyn/canvas |
| `three` | 0.188.0 | MIT | https://threejs.org/ · https://github.com/mrdoob/three.js |

### UI (não empacotada no worker do plugin)

| Pacote | Versão | Licença | Projeto |
|---|---|---|---|
| `konva` | 10.x | MIT | https://konvajs.org/ |
| `react-konva` | 19.x | MIT | https://github.com/konvajs/react-konva |

## Fontes licenciadas embarcadas (`assets/fonts/`, copiadas para `dist/fonts/`)

| Família | Pesos | Licença | Origem |
|---|---|---|---|
| **Inter** | 400, 600, 700, 800 | SIL Open Font License 1.1 (`OFL-Inter.txt`) | rsms/inter v4.1 (`extras/ttf`) |
| **Poppins** | 400, 600, 700 | SIL Open Font License 1.1 (`OFL-Poppins.txt`) | Google Fonts / Indian Type Foundry |
| **DM Serif Display** | 400 | SIL Open Font License 1.1 (`OFL-DMSerifDisplay.txt`) | Google Fonts |
| **Bebas Neue** | 400 | SIL Open Font License 1.1 (`OFL-BebasNeue.txt`) | Google Fonts |

As fontes são distribuídas junto com o plugin para garantir tipografia consistente e métricas reais (avanços/kerning) em Linux, Windows e macOS sem depender de fontes do sistema. `sharp`/Resvg externos continuam opcionais como fallback para fontes customizadas do cliente.

Os binários nativos por plataforma do `sharp` (`@img/sharp-*`, `@img/sharp-libvips-*`) e do `resvg` (`@resvg/resvg-js-*`) são instalados pelo gerenciador de pacotes conforme a plataforma do build.

## Componentes baixados sob demanda (gerenciador de componentes)

| Componente | Versão/origem | Licença | Tamanho aprox. | Observações |
|---|---|---|---|---|
| FFmpeg + FFprobe (Linux x64/arm64, Windows x64/arm64) | Builds LGPL do BtbN/FFmpeg-Builds, tag fixa `autobuild-2026-12-28-13-27` (`ffmpeg-n9.1-68-g08fe207199-*-lgpl-9.1`) | LGPL-2.1-or-later (build configurado sem componentes GPL) | 51–179 MB | SHA-256 fixado no catálogo. |
| FFmpeg (macOS arm64/x64) | `mt-mograph/ffmpeg-lgpl` 8.1.2 (`--disable-gpl --disable-nonfree --disable-version3`) | LGPL-2.1-or-later | 10–11 MB | Sem FFprobe; o plugin usa fallback de probe via `ffmpeg -i`. |
| Piper TTS | rhasspy/piper `2023.11.14-2` | MIT | 19–26 MB | Requer autorização explícita. |
| Vozes Piper (pt-BR Faber medium, en-US Lessac medium, es-ES Davefx medium) | rhasspy/piper-voices (Hugging Face) | MIT | ~63 MB cada | Requer autorização explícita. |
| whisper.cpp (`whisper-cli`) | ggml-org/whisper.cpp `b5907` | MIT | 4–10 MB | Linux/Windows; requer autorização. |
| Modelos Whisper `ggml-tiny` / `ggml-base` | ggerganov/whisper.cpp (Hugging Face) | MIT | ~74 MB / ~141 MB | Requer autorização explícita. |
| **Blender 4.2.9 LTS** (Linux x64 tar.xz, Windows x64 zip, macOS arm64/x64 dmg) | Builds oficiais `download.blender.org/release/Blender4.2` | GPL-3.0-or-later (o material gerado não é derivado da GPL) | 308–387 MB | SHA-256/tamanho fixados no catálogo; requer autorização explícita; execução headless isolada. |
| **ComfyUI** (commit `b4856d12a93d5521c5722d80b903a47550947e9a`) | GitHub codeload (commit fixo) | GPL-3.0-only | ~14 MB (código) | SHA-256 fixado; runtime gerenciado com Python 3.12 + dependências instaladas via `uv` (o download efetivo de torch/dependências é feito pelo gerenciador de pacotes, centenas de MB a GB). |
| **uv** 0.14.0 | GitHub `astral-sh/uv` (Linux x64/arm64, Windows x64/arm64, macOS x64/arm64) | Apache-2.0 / MIT | 15–18 MB | Usado apenas pelo instalador do runtime ComfyUI; SHA-256/tamanho fixados por plataforma. |

| **HyperFrames** (Node.js 22.19.0 + pacotes 0.10.82 + GSAP 3.15.0 + Chromium headless-shell 158.0.8127.107 + Registry curado) | ver seção abaixo | Apache-2.0 (HyperFrames); Node.js MIT; Chromium BSD-style; GSAP 3.15.0 Standard no-charge; dependências npm próprias | ~650 MB | Componente opcional gerenciado; requer autorização explícita; linux-x64/arm64, darwin-x64/arm64, win32-x64 (**sem win32-arm64**). |

URLs, SHA-256 e tamanhos exatos ficam em `src/components.ts` (`COMPONENT_CATALOG`).

### Componente ReaVideo e runtime Python/pesos (`reavideo`)

O componente `reavideo` baixa, sob autorização explícita (~720 MB), `uv` 0.14.0 (Apache-2.0/MIT — mesma origem/versões do ComfyUI), o código-fonte do **ReaVideo** no commit fixo `fc2879f92e7392311aa312bbba2fe5c1a7c30362` (Apache-2.0, `https://github.com/JuneYaooo/rea-video`, zip SHA-256 `f7dceb1dbf1457b9c14530a9cbcf814123dade9ca587b4c5c6687aa6912e6214`), Python 3.12 gerenciado e as dependências Python pinadas via `uv pip install` (`numpy==2.6.0` BSD-3-Clause, `opencv-python-headless==4.14.0.94` Apache-2.0, `pillow==13.0.0` MIT-CMU, `pyyaml==6.0.5` MIT, `videomd==1.2.0` Apache-2.0, `onnxruntime==1.32.0` (Linux/Windows) ou `onnxruntime==1.23.2` (macOS; última versão com wheel Python 3.12 para macOS x64/arm64 macOS 13+) MIT, `rapidocr-onnxruntime==1.4.4` Apache-2.0; transitivas conforme metadados PyPI). O instalador remove `opencv-python` (GUI) e força `opencv-python-headless` para uso headless. FFmpeg/FFprobe são reaproveitados do componente existente (LGPL).

Pesos ONNX fixados (tamanho e SHA-256 em `src/components.ts`), baixados em tempo de instalação com verificação de integridade:

| Modelo | Origem | Licença | Uso |
|---|---|---|---|
| `UVR-MDX-NET-Inst_HQ_3.onnx` | UVR/MDX-Net (download público fixado no código do ReaVideo) | Licença do projeto UVR/MDX-Net (verificar termos antes de redistribuição comercial) | Separação de stems de áudio |
| `bandit-v2-multi.onnx` | BandIt (fixado no código do ReaVideo) | **CC BY-SA 4.0** | Separação de áudio/música/voz |
| `face_detection_yunet_2023mar.onnx` | OpenCV Zoo | Apache-2.0 (verificar aviso do modelo) | Detecção de rostos |
| `face_landmarker.task` | Google MediaPipe | Apache-2.0 | Landmarks faciais |
| `en_PP-OCRv4_rec_mobile.onnx` | PaddleOCR/RapidOCR | Apache-2.0 | OCR de legendas/texto em tela |

Os arquivos `VIDEO.md`/`breakdown.json` gerados são dados do usuário; o ReaVideo é executado como processo isolado com launcher por plataforma e ambiente mínimo. O plugin não redistribui os pesos no pacote npm — apenas os baixa do código fixo do projeto sob autorização.

### Runtime ComfyUI (dependências Python e modelos)

O componente `comfyui` baixa apenas `uv` e o código do ComfyUI em commit fixo (verificados por SHA-256). As dependências Python (torch, torchvision, transformers, etc.) são resolvidas e baixadas pelo `uv` a partir do PyPI e do índice CPU oficial do PyTorch (`https://download.pytorch.org/whl/cpu`), com verificação de integridade do próprio gerenciador. Modelos/checkpoints (ex.: Stable Diffusion, Flux) **não** são baixados automaticamente: o usuário/operador deve baixá-los respeitando as licenças de cada modelo. O Blender não é redistribuído pelo plugin; é baixado do site oficial com SHA-256 fixado no catálogo e licença GPL-3.0-or-later.

### Componente HyperFrames (`hyperframes`)

O componente `hyperframes` baixa, sob autorização explícita (~650 MB), artefatos fixos e verificados por SHA-256/tamanho: **Node.js 22.19.0** (arquivos oficiais `nodejs.org/dist/v22.19.0`, licença MIT; arquivos `.tar.gz`/`.zip` para linux-x64, linux-arm64, win32-x64, darwin-x64, darwin-arm64), pacotes npm **0.10.82** `hyperframes`, `@hyperframes/sdk`, `@hyperframes/player`, `@hyperframes/producer` e `@hyperframes/engine` (instalados com `npm install --no-audit --no-fund --ignore-scripts`, `PUPPETEER_SKIP_DOWNLOAD=true`; o repositório `heygen-com/hyperframes` é Apache-2.0 e os pacotes npm principais não declaram campo `license` próprio — a licença do repositório é usada como referência), **GSAP 3.15.0** (pacote npm `gsap`, licença “Standard no charge” da Webflow/GSAP, https://gsap.com/standard-license — não é licença OSI; o usuário aceita explicitamente ao autorizar o componente e o aviso é incluído no ZIP exportado), **Chromium headless-shell 158.0.8127.107** (Chrome for Testing, licenças BSD-style e componentes de terceiros do navegador; baixado via `@puppeteer/browsers` com SHA-256/versão verificados) e itens do **Registry curado** do HyperFrames no commit fixo `16ada556f04b074bfe166c5b5516cbee3a7e42ef` (`blocks/bar-chart-race`, `blocks/cinematic-zoom`, `blocks/lt-clean-bar`, `blocks/whip-pan`, `components/grain-overlay`; HTML sanitizado para remover CDNs/origens remotas antes do uso offline). Dependências npm transitivas mantêm suas próprias licenças (Apache-2.0/MIT/BSD/ISC etc.) conforme os respectivos `package.json`/`LICENSE` instalados no diretório do componente.

Limitação de plataforma: o Chrome for Testing não publica `chrome-headless-shell` para Windows ARM64 na versão fixada; por isso `win32-arm64` não é ofertado no catálogo HyperFrames (os arquivos Node oficiais existem para essa plataforma, mas não há navegador oficial correspondente). O FFmpeg/FFprobe existente é reutilizado (LGPL). O runtime é executado com rede restrita por padrão, telemetria/update check/skills/auto-install desabilitados e sem credenciais no ambiente. O ZIP exportado inclui `THIRD_PARTY_NOTICES.md` com os avisos aplicáveis.

### Modelos generativos opcionais

O Provider Gateway não distribui modelos. Quando o operador configura um provedor local (ex.: `llama.cpp` com Qwen2.5-0.5B-Instruct, modelo Apache-2.0 em `~/LocalAI/models-test`), o modelo permanece sob a licença de origem e é executado localmente em loopback; nenhum peso é embarcado no plugin.

## Ferramentas do sistema (não redistribuídas)

- **Chromium/Chrome** (opcional, renderização HTML): não é distribuído pelo plugin. É usado apenas se já estiver instalado ou configurado em `SQUADIA_CHROMIUM_PATH`, com JavaScript desativado e resolução DNS externa bloqueada.
- **tar** (Linux/macOS): usado para extrair arquivos `.tar.xz`/`.tar.gz` verificados por SHA-256 (Blender, Node.js do componente HyperFrames).

## Texto de licença LGPL (FFmpeg)

FFmpeg é software livre licenciado sob LGPL-2.1-or-later (https://ffmpeg.org/legal.html). As builds usadas são configuradas sem componentes GPL (`--enable-gpl` ausente). O código-fonte do FFmpeg está disponível em https://ffmpeg.org/download.html e o script de build das builds LGPL em https://github.com/BtbN/FFmpeg-Builds e https://github.com/mt-mograph/ffmpeg-lgpl.


### Three.js (`three@0.188.0`) — runtime 3D local

O plugin depende de `three@0.188.0` (MIT) e empacota um único bundle IIFE local (`dist/three/squadia-three-runtime.min.js`, ~1 MB) consumido pelo HyperFrames e pelo viewport do Creative Studio — **sem CDN ou requisições de rede**. Addons oficiais incluídos: `GLTFLoader`, `GLTFExporter`, `DRACOLoader`, `KTX2Loader`, `HDRLoader` (alias compatível `RGBELoader`), `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `BokehPass`, `ShaderPass`, `OutputPass`, `OrbitControls`, `RoomEnvironment`, `RoundedBoxGeometry`.

Decoders locais opcionais em `dist/three/draco` e `dist/three/basis` (copiados de `three/examples/jsm/libs`): `draco_decoder.js`/`draco_decoder.wasm`/`draco_wasm_wrapper.js` (Apache-2.0, Google Draco) e `basis_transcoder.js`/`basis_transcoder.wasm` (Apache-2.0, Binomial KTX2/Basis Universal). O caminho padrão local-first usa GLB não comprimido e texturas PNG/JPEG/WebP; Draco/KTX2 exigem esses decoders locais e política de CSP compatível com WASM/workers (o preview embarcado com CSP estrita pode bloquear WASM).

Licença MIT resumida de Three.js: Copyright © 2010-2026 three.js authors; permissão concedida, livre de royalties, para usar, copiar, modificar, mesclar, publicar, distribuir, sublicenciar e/ou vender cópias do Software, sujeito à inclusão do aviso de copyright e permissão em todas as cópias ou partes substanciais do Software; THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.

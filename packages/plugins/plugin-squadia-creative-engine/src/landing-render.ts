import {
  LANDING_SCHEMA,
  LANDING_ANTI_SLOP_RULES,
  LANDING_ARCHETYPES,
  landingRec as rec,
  landingArr as arr,
  landingStr as str,
  landingFirstStr as firstStr,
  landingNum as num,
  landingStringList as stringList,
  escapeLandingHtml as esc,
  escapeLandingAttr as attr,
  safeExternalUrl,
  normalizeLandingDocument,
  type LandingDocument,
  type LandingSection,
  type LandingForm,
  type LandingFormStep,
  type LandingField,
  type LandingAssetRef,
  type LandingAbTest,
} from "./landing.js";

// ---------------------------------------------------------------------------
// Static site renderer: semantic HTML + art-directed CSS + dependency-free JS
// ---------------------------------------------------------------------------

export interface LandingRenderOptions {
  preview?: boolean;
  /** placeholder inlines a JSON placeholder for server-side asset injection; external writes assets-data.js; actual embeds the provided JSON. */
  assetsDataMode?: "placeholder" | "external" | "actual";
  assetsDataJson?: string;
  /** Maps an asset path to the final href/src (used by single-file export to inline data URIs). */
  assetHref?: (path: string) => string;
  inlineCss?: boolean;
  inlineJs?: boolean;
  inlineFonts?: boolean;
  /** Runtime endpoints baked into config (local publish / exported with configured endpoint). */
  leadEndpoint?: string;
  eventsEndpoint?: string;
  publicSiteId?: string;
  inlineThreeRuntime?: boolean;
  threeRuntimeCode?: string;
}

export interface LandingRenderedSite {
  html: string;
  css: string;
  js: string;
}

export function landingUiStrings(language: string): Record<string, string> {
  const lang = String(language || "pt-BR").toLowerCase();
  if (lang.startsWith("en")) {
    return {
      skip: "Skip to content",
      openMenu: "Open menu",
      closeMenu: "Close menu",
      menu: "Menu",
      back: "Back",
      next: "Continue",
      submitting: "Sending...",
      required: "Required field",
      invalidEmail: "Enter a valid email address",
      invalidPhone: "Enter a valid phone number",
      consentRequired: "Please accept the privacy notice to continue.",
      formError: "Could not send right now. Please check your connection and try again.",
      previewNotice: "Preview mode — no data was sent.",
      stepOf: "Step {a} of {b}",
      before: "Before",
      after: "After",
      privacyTitle: "Privacy",
      privacyText: "We use the submitted data only to respond to your request and organize service. We do not sell data. You can request deletion at any time.",
      noEndpoint: "This form is not connected yet. Please contact us on WhatsApp or email.",
      benefitsIncluded: "Included",
      calculatorDisclaimer: "Illustrative estimate; not a guarantee of results.",
      dragHint: "Drag to rotate • scroll to zoom",
      loading3d: "Loading 3D...",
    };
  }
  if (lang.startsWith("es")) {
    return {
      skip: "Saltar al contenido",
      openMenu: "Abrir menú",
      closeMenu: "Cerrar menú",
      menu: "Menú",
      back: "Volver",
      next: "Continuar",
      submitting: "Enviando...",
      required: "Campo obligatorio",
      invalidEmail: "Ingresa un correo válido",
      invalidPhone: "Ingresa un teléfono válido",
      consentRequired: "Acepta el aviso de privacidad para continuar.",
      formError: "No se pudo enviar ahora. Revisa la conexión e inténtalo de nuevo.",
      previewNotice: "Modo de vista previa: no se enviaron datos.",
      stepOf: "Paso {a} de {b}",
      before: "Antes",
      after: "Después",
      privacyTitle: "Privacidad",
      privacyText: "Usamos los datos enviados solo para responder a tu solicitud y organizar la atención. No vendemos datos. Puedes solicitar su eliminación en cualquier momento.",
      noEndpoint: "Este formulario aún no está conectado. Contáctanos por WhatsApp o correo.",
      benefitsIncluded: "Incluye",
      calculatorDisclaimer: "Estimación ilustrativa; no representa garantía de resultados.",
      dragHint: "Arrastra para girar • rueda para acercar",
      loading3d: "Cargando 3D...",
    };
  }
  return {
    skip: "Pular para o conteúdo",
    openMenu: "Abrir menu",
    closeMenu: "Fechar menu",
    menu: "Menu",
    back: "Voltar",
    next: "Continuar",
    submitting: "Enviando...",
    required: "Campo obrigatório",
    invalidEmail: "Informe um e-mail válido",
    invalidPhone: "Informe um telefone válido",
    consentRequired: "Aceite o aviso de privacidade para continuar.",
    formError: "Não foi possível enviar agora. Verifique a conexão e tente novamente.",
    previewNotice: "Modo de prévia — nenhum dado foi enviado.",
    stepOf: "Etapa {a} de {b}",
    before: "Antes",
    after: "Depois",
    privacyTitle: "Privacidade",
    privacyText: "Usamos os dados enviados somente para responder a este contato e organizar o atendimento. Não vendemos dados e você pode solicitar a exclusão a qualquer momento.",
    noEndpoint: "Este formulário ainda não está conectado. Fale com o time pelo WhatsApp ou e-mail.",
    benefitsIncluded: "Incluído",
    calculatorDisclaimer: "Estimativa ilustrativa; não representa promessa de resultado.",
    dragHint: "Arraste para girar • role para aproximar",
    loading3d: "Carregando 3D...",
  };
}

function safeHref(value: unknown): string {
  const raw = str(value);
  if (!raw) return "#";
  if (/^#[\w-]+$/.test(raw)) return raw;
  const external = safeExternalUrl(raw);
  return external ?? "#";
}

function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

function nl2br(value: string): string {
  return esc(value).replace(/\r?\n/g, "<br>");
}

function imageAttributes(doc: LandingDocument, path: string): string {
  const ref = doc.assets.find((a) => a.path === path);
  let out = "";
  if (ref?.width) out += ` width="${ref.width}"`;
  if (ref?.height) out += ` height="${ref.height}"`;
  return out;
}

function renderImg(doc: LandingDocument, options: LandingRenderOptions, input: {
  path?: string;
  alt: string;
  className?: string;
  eager?: boolean;
  decorative?: boolean;
  parallax?: boolean;
}): string {
  const path = str(input.path);
  if (!path) return "";
  const href = options.assetHref ? options.assetHref(path) : path;
  const attrs = imageAttributes(doc, path);
  const alt = input.decorative ? "" : input.alt;
  const loading = input.eager ? ` fetchpriority="high"` : ` loading="lazy" decoding="async"`;
  return `<img src="${attr(href)}" alt="${attr(alt)}"${attrs}${input.className ? ` class="${attr(input.className)}"` : ""}${loading}${input.decorative ? ` role="presentation"` : ""}${input.parallax ? ` data-parallax="0.08"` : ""}>`;
}

function sectionAttrs(section: LandingSection, extraClass = ""): string {
  const id = section.anchor || section.id;
  const cls = [
    "lp-section",
    `lp-${section.type}`,
    `lp-${section.type}--${section.variant}`,
    section.variant,
    extraClass,
  ].filter(Boolean).join(" ");
  return `id="${attr(id)}" class="${attr(cls)}" data-section-id="${attr(section.id)}" data-section-type="${attr(section.type)}" data-section-variant="${attr(section.variant)}"`;
}

function eyebrow(text: string, className = "lp-eyebrow"): string {
  return text ? `<p class="${className}">${esc(text)}</p>` : "";
}

function renderCtas(primary: { text: string; href: string; className?: string } | null, secondary: { text: string; href: string; className?: string } | null, opts: { onDark?: boolean } = {}): string {
  const out: string[] = [];
  if (primary?.text) {
    const href = safeHref(primary.href);
    out.push(`<a class="lp-btn lp-btn--primary ${primary.className ?? ""}" href="${attr(href)}" data-lp-cta="primary"${isExternalHref(href) ? ' target="_blank" rel="noopener noreferrer"' : ""}${/wa\.me/.test(href) ? ' data-whatsapp="1"' : ""}><span data-lp-cta-label>${esc(primary.text)}</span><span class="lp-btn-arrow" aria-hidden="true">→</span></a>`);
  }
  if (secondary?.text) {
    const href = safeHref(secondary.href);
    out.push(`<a class="lp-btn lp-btn--ghost ${opts.onDark ? "lp-btn--on-dark" : ""} ${secondary.className ?? ""}" href="${attr(href)}" data-lp-cta="secondary"${isExternalHref(href) ? ' target="_blank" rel="noopener noreferrer"' : ""}${/wa\.me/.test(href) ? ' data-whatsapp="1"' : ""}>${esc(secondary.text)}</a>`);
  }
  return out.length > 0 ? `<div class="lp-actions">${out.join("")}</div>` : "";
}

function renderMockPanel(mode: string, mock: Record<string, unknown>, appName: string): string {
  const title = mode === "rotas" ? "Mapa de entregas" : mode === "caixa" ? "Fechamento de caixa" : mode === "estoque" ? "Estoque mínimo" : "Visão do turno";
  const subtitle = mode === "rotas" ? "Agrupamento por bairro • 3 entregadores" : mode === "caixa" ? "Hoje • pagamentos vinculados aos pedidos" : "Atualizado em tempo real";
  const rows = arr(mock.rows).length > 0 ? arr(mock.rows).map(rec) : [
    { code: "#4821", customer: "Marina L.", status: "Em rota", meta: "12 min" },
    { code: "#4820", customer: "Rafael T.", status: "Em preparo", meta: "4 itens" },
    { code: "#4819", customer: "Banca Aurora", status: "Entregue", meta: "pago" },
  ];
  const kpis = arr(mock.kpis).length > 0 ? arr(mock.kpis).map(rec) : [
    { label: "Pedidos em preparo", value: "18", note: "3 prontos para rota" },
    { label: "Entregas no prazo", value: "94%", note: "janela de hoje" },
    { label: "Caixa conciliado", value: "R$ 6.480", note: "sem lançamento manual" },
  ];
  if (mode === "rotas") {
    return `<div class="lp-mock lp-mock--panel" aria-label="Demonstração visual de rotas">
      <div class="lp-mock-head"><div><span class="lp-mock-app">${esc(appName)}</span><strong>${esc(title)}</strong></div><span class="lp-mock-live"><i></i> ao vivo</span></div>
      <p class="lp-mock-sub">${esc(subtitle)}</p>
      <div class="lp-mock-map">
        <svg viewBox="0 0 520 260" role="img" aria-label="Mapa esquemático com três rotas de entrega agrupadas por bairro">
          <rect width="520" height="260" fill="#eef2ec"/>
          <path d="M0 70 H520 M0 150 H520 M140 0 V260 M330 0 V260" stroke="#d7ded6" stroke-width="10"/>
          <path d="M0 110 C120 105 210 168 330 150 S460 120 520 130" stroke="#0F5C46" stroke-width="5" fill="none" stroke-linecap="round"/>
          <path d="M30 220 C130 195 230 205 330 150" stroke="#7c9e8d" stroke-width="4" fill="none" stroke-dasharray="8 7" stroke-linecap="round"/>
          <circle cx="28" cy="222" r="9" fill="#0F5C46"/><circle cx="330" cy="150" r="9" fill="#D8FF5F" stroke="#0F5C46" stroke-width="3"/><circle cx="470" cy="122" r="8" fill="#0F5C46"/>
          <circle cx="120" cy="106" r="7" fill="#0F5C46"/><circle cx="250" cy="163" r="7" fill="#D8FF5F" stroke="#0F5C46" stroke-width="3"/>
        </svg>
      </div>
      <div class="lp-mock-list">
        <div class="lp-mock-row"><span><strong>Rota 1</strong> Centro → Jardins</span><span class="lp-mock-pill lp-mock-pill--ok">4 paradas</span></div>
        <div class="lp-mock-row"><span><strong>Rota 2</strong> Vila Madalena</span><span class="lp-mock-pill">3 paradas</span></div>
        <div class="lp-mock-row"><span><strong>Rota 3</strong> Pinheiros</span><span class="lp-mock-pill">2 paradas</span></div>
      </div>
    </div>`;
  }
  if (mode === "caixa") {
    return `<div class="lp-mock lp-mock--panel" aria-label="Demonstração visual de fechamento de caixa">
      <div class="lp-mock-head"><div><span class="lp-mock-app">${esc(appName)}</span><strong>${esc(title)}</strong></div><span class="lp-mock-live"><i></i> conciliado</span></div>
      <p class="lp-mock-sub">${esc(subtitle)}</p>
      <div class="lp-mock-totals">
        <div><span>Pix</span><strong>R$ 3.240</strong></div>
        <div><span>Cartão</span><strong>R$ 2.690</strong></div>
        <div><span>Dinheiro</span><strong>R$ 550</strong></div>
      </div>
      <div class="lp-mock-list">
        <div class="lp-mock-row"><span>Taxas de entrega</span><span class="lp-mock-pill">R$ 186</span></div>
        <div class="lp-mock-row"><span>Descontos aplicados</span><span class="lp-mock-pill">R$ 74</span></div>
        <div class="lp-mock-row"><span>Diferença de caixa</span><span class="lp-mock-pill lp-mock-pill--ok">R$ 0,00</span></div>
      </div>
    </div>`;
  }
  return `<div class="lp-mock" aria-label="Demonstração visual da interface do produto">
    <div class="lp-mock-bar"><span class="lp-mock-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="lp-mock-app">${esc(firstStr(mock.appName, appName))}</span><span class="lp-mock-workspace">${esc(firstStr(mock.workspace, "Unidade Centro • hoje"))}</span></div>
    <div class="lp-mock-body">
      <aside class="lp-mock-side" aria-hidden="true">
        <span class="is-active">Pedidos</span><span>Rotas</span><span>Cardápio</span><span>Caixa</span><span>Estoque</span>
      </aside>
      <div class="lp-mock-main">
        <div class="lp-mock-head"><strong>${esc(title)}</strong><span class="lp-mock-live"><i></i> ao vivo</span></div>
        <div class="lp-mock-kpis">${kpis.slice(0, 3).map((k) => `<div><span>${esc(firstStr(k.label))}</span><strong>${esc(firstStr(k.value))}</strong><em>${esc(firstStr(k.note))}</em></div>`).join("")}</div>
        <div class="lp-mock-list">${rows.slice(0, 4).map((r) => `<div class="lp-mock-row"><span class="lp-mock-code">${esc(firstStr(r.code))}</span><span class="lp-mock-customer">${esc(firstStr(r.customer))}</span><span class="lp-mock-pill${/entreg|pago|pronto/i.test(firstStr(r.status)) ? " lp-mock-pill--ok" : ""}">${esc(firstStr(r.status))}</span><span class="lp-mock-meta">${esc(firstStr(r.meta))}</span></div>`).join("")}</div>
      </div>
    </div>
  </div>`;
}

function renderHero(doc: LandingDocument, section: LandingSection, options: LandingRenderOptions, ctx: RenderCtx): string {
  const p = section.props;
  const variant = section.variant;
  const eyebrowText = firstStr(p.eyebrow);
  const headline = firstStr(p.headline);
  const sub = firstStr(p.subheadline);
  const primary = { text: firstStr(p.primaryCta), href: firstStr(p.primaryHref, "#contato") };
  const secondary = { text: firstStr(p.secondaryCta), href: firstStr(p.secondaryHref, "#conteudo") };
  const points = arr(p.points).map((x) => typeof x === "string" ? x : firstStr(rec(x).title, rec(x).label));
  const note = firstStr(p.note);
  const actions = renderCtas(primary.text ? primary : null, secondary.text ? secondary : null);
  const titleBlock = `<h1 class="lp-h1" data-lp-field="headline">${nl2br(headline)}</h1>`;
  const subBlock = sub ? `<p class="lp-lead" data-lp-field="subheadline">${esc(sub)}</p>` : "";
  const pointsBlock = points.length > 0 ? `<ul class="lp-hero-points">${points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
  if (variant === "split-product") {
    const mock = rec(p.mock);
    const mesh = doc.assets.find((a) => a.role === "background");
    return `<div class="lp-wrap lp-hero-grid">
      <div class="lp-hero-copy">
        ${eyebrow(eyebrowText)}
        ${titleBlock}
        ${subBlock}
        ${actions}
        ${pointsBlock}
      </div>
      <div class="lp-hero-visual">
        ${mesh ? renderImg(doc, options, { path: mesh.path, alt: mesh.alt, className: "lp-hero-mesh", decorative: true, eager: true }) : ""}
        ${renderMockPanel("pedidos", mock, firstStr(mock.appName, doc.brandName))}
      </div>
    </div>`;
  }
  if (variant === "editorial-bleed") {
    const img = renderImg(doc, options, { path: firstStr(p.imagePath), alt: firstStr(p.imageAlt), className: "lp-hero-bg", eager: true });
    const seal = firstStr(p.seal);
    return `${img}
    <div class="lp-hero-bleed-overlay" aria-hidden="true"></div>
    <div class="lp-wrap lp-hero-bleed-content">
      <div class="lp-hero-bleed-main">
        ${eyebrow(eyebrowText)}
        ${titleBlock}
        ${subBlock}
        ${actions}
        ${note ? `<p class="lp-hero-note">${esc(note)}</p>` : ""}
      </div>
      ${seal ? `<div class="lp-seal" aria-hidden="true"><span>${esc(seal)}</span></div>` : ""}
    </div>`;
  }
  if (variant === "cinema-launch") {
    const img = renderImg(doc, options, { path: firstStr(p.imagePath), alt: firstStr(p.imageAlt), className: "lp-hero-bg lp-hero-bg--cinema", eager: true });
    const meta = arr(p.meta).map(rec);
    return `${img}
    <div class="lp-hero-cinema-vignette" aria-hidden="true"></div>
    <div class="lp-wrap lp-hero-cinema-content">
      <div class="lp-hero-cinema-copy">
        ${eyebrow(eyebrowText)}
        ${titleBlock}
        ${subBlock}
        ${actions}
      </div>
      ${meta.length > 0 ? `<dl class="lp-hero-meta">${meta.map((m) => `<div><dt>${esc(firstStr(m.label))}</dt><dd>${esc(firstStr(m.value))}</dd></div>`).join("")}</dl>` : ""}
    </div>`;
  }
  if (variant === "booking-split") {
    const form = doc.forms.find((f) => f.id === firstStr(p.formId)) ?? doc.forms[0];
    const img = firstStr(p.imagePath);
    return `<div class="lp-wrap lp-hero-booking-grid">
      <div class="lp-hero-copy">
        ${eyebrow(eyebrowText)}
        ${titleBlock}
        ${subBlock}
        ${actions}
        ${pointsBlock}
        ${img ? renderImg(doc, options, { path: img, alt: firstStr(p.imageAlt), className: "lp-hero-art", eager: true }) : ""}
      </div>
      <div class="lp-hero-form-card" id="agendamento">
        ${form ? (() => { ctx.renderedFormIds.add(form.id); return renderForm(doc, form, options, ctx, { compactHeader: true }); })() : ""}
      </div>
    </div>`;
  }
  if (variant === "brutal-masthead") {
    const img = renderImg(doc, options, { path: firstStr(p.imagePath), alt: firstStr(p.imageAlt), className: "lp-hero-poster", eager: true });
    const meta = arr(p.meta).map(rec);
    return `<div class="lp-wrap lp-hero-brutal-grid">
      <div class="lp-hero-brutal-copy">
        ${eyebrow(eyebrowText)}
        ${titleBlock}
        <div class="lp-hero-brutal-bottom">
          ${subBlock}
          ${actions}
        </div>
      </div>
      <div class="lp-hero-brutal-visual">
        ${img}
        ${firstStr(p.badge) ? `<span class="lp-badge-stamp">${esc(firstStr(p.badge))}</span>` : ""}
        ${meta.length > 0 ? `<dl class="lp-brutal-meta">${meta.map((m) => `<div><dt>${esc(firstStr(m.label))}</dt><dd>${esc(firstStr(m.value))}</dd></div>`).join("")}</dl>` : ""}
      </div>
    </div>`;
  }
  if (variant === "sales-letter") {
    const meta = arr(p.meta).map(rec);
    return `<div class="lp-wrap lp-hero-letter-grid">
      <div class="lp-hero-copy">
        ${eyebrow(eyebrowText)}
        ${titleBlock}
        ${subBlock}
        ${meta.length > 0 ? `<dl class="lp-letter-meta">${meta.map((m) => `<div><dt>${esc(firstStr(m.label))}</dt><dd>${esc(firstStr(m.value))}</dd></div>`).join("")}</dl>` : ""}
        <div class="lp-letter-buy">
          ${actions}
          ${firstStr(p.priceLabel) ? `<p class="lp-letter-price"><strong>${esc(firstStr(p.priceLabel))}</strong> <span>${esc(firstStr(p.priceNote))}</span></p>` : ""}
        </div>
      </div>
      <div class="lp-hero-letter-visual">
        ${renderImg(doc, options, { path: firstStr(p.imagePath), alt: firstStr(p.imageAlt), className: "lp-book-cover", eager: true })}
      </div>
    </div>`;
  }
  if (variant === "stage-3d") {
    const stage = rec(p.stage);
    const finishes = arr(stage.finishes).map(rec);
    const fallback = renderImg(doc, options, { path: firstStr(stage.fallbackPath), alt: firstStr(stage.fallbackAlt), className: "lp-three-fallback", eager: true });
    return `<div class="lp-wrap lp-hero-three-grid">
      <div class="lp-hero-copy">
        ${eyebrow(eyebrowText)}
        ${titleBlock}
        ${subBlock}
        ${pointsBlock}
        <div class="lp-finishes" role="group" aria-label="Acabamentos disponíveis">
          ${finishes.map((f, i) => `<button type="button" class="lp-finish${i === 0 ? " is-active" : ""}" data-finish="${attr(firstStr(f.id))}" data-color="${attr(firstStr(f.color))}" data-metalness="${attr(f.metalness ?? 0.4)}" data-roughness="${attr(f.roughness ?? 0.45)}" data-material="${attr(firstStr(f.materialId, "productbody"))}" aria-pressed="${i === 0 ? "true" : "false"}"><span class="lp-finish-dot" style="background:${attr(firstStr(f.color, "#888"))}"></span>${esc(firstStr(f.name, f.id))}</button>`).join("")}
        </div>
        ${actions}
        ${firstStr(p.priceLabel) ? `<p class="lp-three-price"><strong>${esc(firstStr(p.priceLabel))}</strong> <span>${esc(firstStr(p.priceNote))}</span></p>` : ""}
      </div>
      <div class="lp-hero-three-stage-wrap">
        <div class="lp-three-stage" id="lp-3d-stage" data-landing-three aria-label="Visualização 3D interativa do produto">
          ${fallback}
          <div class="lp-three-loading" data-three-loading>${esc(ctx.ui.loading3d)}</div>
        </div>
        <div class="lp-three-caption">
          <span>${esc(firstStr(stage.hint, ctx.ui.dragHint))}</span>
          <span>${esc(firstStr(stage.controlsHint, ""))}</span>
        </div>
      </div>
    </div>`;
  }
  return `<div class="lp-wrap lp-hero-default">
    ${eyebrow(eyebrowText)}
    ${titleBlock}
    ${subBlock}
    ${actions}
    ${pointsBlock}
  </div>`;
}

function renderForm(doc: LandingDocument, form: LandingForm, options: LandingRenderOptions, ctx: RenderCtx, opts: { compactHeader?: boolean; embedded?: boolean } = {}): string {
  const multi = form.steps.length > 1;
  const privacyUrl = form.privacyUrl ? safeHref(form.privacyUrl) : "";
  const stepsHtml = form.steps.map((step, idx) => {
    const fields = step.fields.map((field) => renderField(form, step, field, idx)).join("");
    return `<fieldset class="lp-form-step" data-form-step="${idx}"${idx > 0 ? " hidden" : ""}>
      <legend class="lp-step-legend">${multi ? `<span class="lp-step-count">${esc(ctx.ui.stepOf.replace("{a}", String(idx + 1)).replace("{b}", String(form.steps.length)))}</span>` : ""}${step.title ? `<span class="lp-step-title">${esc(step.title)}</span>` : ""}</legend>
      ${step.description ? `<p class="lp-step-desc">${esc(step.description)}</p>` : ""}
      ${fields}
    </fieldset>`;
  }).join("");
  const title = !opts.compactHeader && form.title ? `<h3 class="lp-form-title">${esc(form.title)}</h3>` : "";
  const desc = !opts.compactHeader && form.description ? `<p class="lp-form-desc">${esc(form.description)}</p>` : "";
  const progress = multi ? `<div class="lp-form-progress" aria-hidden="true"><span data-form-progress style="width:${Math.round(100 / form.steps.length)}%"></span></div>` : "";
  const buttons = `
    <div class="lp-form-actions">
      ${multi ? `<button type="button" class="lp-btn lp-btn--ghost lp-form-back" data-form-back hidden>${esc(form.backLabel || ctx.ui.back)}</button>` : ""}
      ${multi ? `<button type="button" class="lp-btn lp-btn--primary lp-form-next" data-form-next>${esc(ctx.ui.next)}<span class="lp-btn-arrow" aria-hidden="true">→</span></button>` : ""}
      <button type="submit" class="lp-btn lp-btn--primary lp-form-submit" data-form-submit${multi ? " hidden" : ""}>${esc(form.submitLabel)}<span class="lp-btn-arrow" aria-hidden="true">→</span></button>
    </div>`;
  const waFallback = form.whatsappNumber ? `<a class="lp-form-wa" href="${attr(`https://wa.me/${form.whatsappNumber.replace(/\D/g, "")}?text=${encodeURIComponent(form.whatsappMessage || "Olá! Vim pela página e quero falar com o time.")}`)}" target="_blank" rel="noopener noreferrer" data-whatsapp="1" hidden>${esc(form.whatsappMessage || "WhatsApp")} →</a>` : "";
  return `<form class="lp-form-el" id="form-${attr(form.id)}" data-landing-form="${attr(form.id)}" data-mode="${attr(form.mode)}" data-form-name="${attr(form.name)}" data-source="${attr(form.source || "landing")}" novalidate>
    ${title}${desc}
    ${progress}
    <div class="lp-form-steps">${stepsHtml}</div>
    <div class="lp-honeypot" aria-hidden="true"><label for="hp-${attr(form.id)}">Não preencha</label><input id="hp-${attr(form.id)}" name="_gotcha" type="text" tabindex="-1" autocomplete="off"></div>
    <div class="lp-consent">
      <input type="checkbox" id="consent-${attr(form.id)}" name="consent" required>
      <label for="consent-${attr(form.id)}">${esc(form.consentLabel)}</label>
    </div>
    <p class="lp-privacy">${esc(form.privacyText)}${privacyUrl ? ` <a href="${attr(privacyUrl)}" target="_blank" rel="noopener noreferrer">${esc(ctx.ui.privacyTitle)}</a>` : ""}</p>
    <div class="lp-form-error" data-form-error role="alert" hidden></div>
    ${buttons}
    <div class="lp-form-success" data-form-success role="status" aria-live="polite" hidden tabindex="-1">
      <strong class="lp-success-title">${esc(form.successTitle)}</strong>
      <p>${esc(form.successMessage)}</p>
      ${options.preview ? `<p class="lp-preview-note">${esc(ctx.ui.previewNotice)}</p>` : ""}
      ${waFallback}
    </div>
    <script type="application/json" data-form-config>${safeJsonForScript({
      id: form.id,
      mode: form.mode,
      endpoint: options.leadEndpoint || form.webhookUrl || doc.integrations.leadEndpoint || "",
      eventsEndpoint: options.eventsEndpoint || doc.integrations.eventsEndpoint || "",
      whatsappNumber: form.whatsappNumber || doc.integrations.whatsappNumber || "",
      whatsappMessage: form.whatsappMessage || "",
      redirectUrl: form.redirectUrl || "",
      assignSdr: form.assignSdr !== false,
      steps: form.steps.length,
    })}</script>
  </form>`;
}

function renderField(form: LandingForm, step: LandingFormStep, field: LandingField, stepIdx: number): string {
  const id = `f-${form.id}-${stepIdx}-${field.name}`;
  const requiredAttr = field.required ? " required" : "";
  const reqMark = field.required ? `<span class="lp-req" aria-hidden="true">*</span>` : "";
  const describedBy = `${id}-err${field.help ? ` ${id}-help` : ""}`;
  const base = `id="${attr(id)}" name="${attr(field.name)}"${requiredAttr} aria-describedby="${attr(describedBy)}"`;
  if (field.type === "hidden") return `<input type="hidden" name="${attr(field.name)}" value="${attr(field.placeholder ?? "")}">`;
  const errorEl = `<span class="lp-field-error" id="${id}-err" data-field-error role="alert"></span>`;
  const helpEl = field.help ? `<span class="lp-field-help" id="${id}-help">${esc(field.help)}</span>` : "";
  if (field.type === "radio") {
    const opts = (field.options ?? []).map((opt, i) => `<label class="lp-radio" for="${attr(id)}-${i}"><input type="radio" id="${attr(id)}-${i}" name="${attr(field.name)}" value="${attr(opt.value)}"${field.required ? " required" : ""}><span>${esc(opt.label)}</span></label>`).join("");
    return `<fieldset class="lp-field lp-field--radio" aria-describedby="${attr(describedBy)}"><legend>${esc(field.label)}${reqMark}</legend><div class="lp-radio-grid">${opts}</div>${helpEl}${errorEl}</fieldset>`;
  }
  if (field.type === "select") {
    const opts = [`<option value="">${esc(field.placeholder || "Selecione")}</option>`, ...(field.options ?? []).map((opt) => `<option value="${attr(opt.value)}">${esc(opt.label)}</option>`)].join("");
    return `<div class="lp-field"><label for="${attr(id)}">${esc(field.label)}${reqMark}</label><select ${base}${field.autocomplete ? ` autocomplete="${attr(field.autocomplete)}"` : ""}>${opts}</select>${helpEl}${errorEl}</div>`;
  }
  if (field.type === "textarea") {
    return `<div class="lp-field"><label for="${attr(id)}">${esc(field.label)}${reqMark}</label><textarea ${base} rows="3"${field.placeholder ? ` placeholder="${attr(field.placeholder)}"` : ""}${field.maxLength ? ` maxlength="${field.maxLength}"` : ""}></textarea>${helpEl}${errorEl}</div>`;
  }
  if (field.type === "checkbox") {
    return `<div class="lp-field lp-field--check"><label class="lp-check" for="${attr(id)}"><input type="checkbox" ${base}><span>${esc(field.label)}${reqMark}</span></label>${helpEl}${errorEl}</div>`;
  }
  const inputType = field.type === "email" ? "email" : field.type === "tel" ? "tel" : "text";
  return `<div class="lp-field"><label for="${attr(id)}">${esc(field.label)}${reqMark}</label><input type="${inputType}" ${base}${field.placeholder ? ` placeholder="${attr(field.placeholder)}"` : ""}${field.autocomplete ? ` autocomplete="${attr(field.autocomplete)}"` : ""}${field.maxLength ? ` maxlength="${field.maxLength}"` : ""}${field.type === "tel" ? ' inputmode="tel"' : ""}>${helpEl}${errorEl}</div>`;
}

function renderSection(doc: LandingDocument, section: LandingSection, options: LandingRenderOptions, ctx: RenderCtx): string {
  const p = section.props;
  const variant = section.variant;
  switch (section.type) {
    case "hero":
      return `<section ${sectionAttrs(section, "lp-hero")}>${renderHero(doc, section, options, ctx)}</section>`;
    case "value-strip": {
      const items = arr(p.items).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><ul class="lp-value-strip-list">${items.map((item, i) => `<li><span class="lp-strip-num" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span><div><strong>${esc(firstStr(item.title))}</strong><p>${esc(firstStr(item.body))}</p></div></li>`).join("")}</ul></div></section>`;
    }
    case "marquee": {
      const items = arr(p.items).map(String).filter(Boolean);
      const row = items.map((item) => `<span>${esc(item)}<i aria-hidden="true">✦</i></span>`).join("");
      return `<section ${sectionAttrs(section)} aria-label="${attr(section.label)}"><div class="lp-marquee" aria-hidden="true"><div class="lp-marquee-track">${row}${row}</div></div></section>`;
    }
    case "statement":
      return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-statement-wrap">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-statement-text lp-display">${nl2br(firstStr(p.text))}</h2>${firstStr(p.body) ? `<p class="lp-statement-body">${esc(firstStr(p.body))}</p>` : ""}</div></section>`;
    case "problem": {
      const items = arr(p.items).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header><ol class="lp-problem-list">${items.map((item, i) => `<li><span class="lp-problem-index" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span><div><h3>${esc(firstStr(item.title))}</h3><p>${esc(firstStr(item.body))}</p></div></li>`).join("")}</ol></div></section>`;
    }
    case "product-demo": {
      const tabs = arr(p.tabs).map((t, i) => ({ ...rec(t), id: firstStr(rec(t).id, `tab-${i + 1}`) } as Record<string, unknown>));
      const mock = rec(rec(doc.sections.find((s) => s.type === "hero")?.props).mock);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${esc(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
        <div class="lp-demo" data-tabs>
          <div class="lp-tablist" role="tablist" aria-label="${attr(section.label)}">${tabs.map((t, i) => `<button type="button" role="tab" id="tab-${attr(t.id)}" aria-controls="panel-${attr(t.id)}" aria-selected="${i === 0 ? "true" : "false"}" class="lp-tab${i === 0 ? " is-active" : ""}" data-tab-button>${esc(firstStr(t.label, t.id))}</button>`).join("")}</div>
          ${tabs.map((t, i) => `<div class="lp-tabpanel" role="tabpanel" id="panel-${attr(t.id)}" aria-labelledby="tab-${attr(t.id)}" data-tab-panel${i > 0 ? " hidden" : ""}>
            <div class="lp-tab-copy"><h3>${esc(firstStr(t.title))}</h3><p>${esc(firstStr(t.body))}</p>${arr(t.bullets).length > 0 ? `<ul class="lp-check-list">${arr(t.bullets).map((b) => `<li>${esc(String(b))}</li>`).join("")}</ul>` : ""}</div>
            <div class="lp-tab-visual">${renderMockPanel(firstStr(t.id), { ...mock, workspace: firstStr(t.label) }, doc.brandName)}</div>
          </div>`).join("")}
        </div></div></section>`;
    }
    case "features": {
      const items = arr(p.items).map(rec);
      const variantClass = `lp-features--${variant}`;
      if (variant === "index-rows") {
        return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
          <ol class="lp-index-rows">${items.map((item, i) => `<li><span class="lp-index-num" aria-hidden="true">${esc(firstStr(item.num, String(i + 1).padStart(2, "0")))}</span><div class="lp-index-main"><h3>${esc(firstStr(item.title))}</h3><p>${esc(firstStr(item.body))}</p></div>${firstStr(item.tag) ? `<span class="lp-index-tag">${esc(firstStr(item.tag))}</span>` : ""}</li>`).join("")}</ol></div></section>`;
      }
      return `<section ${sectionAttrs(section, variantClass)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
        <div class="lp-feature-grid">${items.map((item, i) => `<article class="lp-feature${item.span === "wide" ? " lp-feature--wide" : ""}"><div class="lp-feature-meta">${firstStr(item.tag) ? `<span class="lp-feature-tag">${esc(firstStr(item.tag))}</span>` : ""}<span class="lp-feature-num" aria-hidden="true">${String(i + 1).padStart(2, "0")}</span></div><h3>${esc(firstStr(item.title))}</h3><p>${esc(firstStr(item.body))}</p></article>`).join("")}</div></div></section>`;
    }
    case "menu": {
      const cats = arr(p.categories).map((c, i) => ({ ...rec(c), id: firstStr(rec(c).id, `cat-${i + 1}`), items: arr(rec(c).items).map(rec) } as Record<string, unknown> & { items: Record<string, unknown>[] }));
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
        <div class="lp-menu" data-menu>
          <div class="lp-menu-tabs" role="tablist" aria-label="Categorias do cardápio">${cats.map((c, i) => `<button type="button" role="tab" aria-selected="${i === 0 ? "true" : "false"}" class="lp-menu-tab${i === 0 ? " is-active" : ""}" data-menu-button="${attr(c.id)}">${esc(firstStr(c.name, c.id))}</button>`).join("")}</div>
          ${cats.map((c, i) => `<div class="lp-menu-panel" role="tabpanel" data-menu-panel="${attr(c.id)}"${i > 0 ? " hidden" : ""}>${c.items.map((item) => `<article class="lp-menu-item${item.signature === true ? " is-signature" : ""}"><div class="lp-menu-line"><h3>${esc(firstStr(item.name))}</h3><span class="lp-menu-dots" aria-hidden="true"></span><strong class="lp-menu-price">${esc(firstStr(item.price))}</strong></div><p>${esc(firstStr(item.description))}</p>${arr(item.tags).length > 0 || item.signature === true ? `<div class="lp-menu-tags">${item.signature === true ? `<span class="lp-tag lp-tag--star">Assinatura da casa</span>` : ""}${arr(item.tags).map((t) => `<span class="lp-tag">${esc(String(t))}</span>`).join("")}</div>` : ""}</article>`).join("")}</div>`).join("")}
        </div>
        ${firstStr(p.footnote) ? `<p class="lp-menu-footnote">${esc(firstStr(p.footnote))}</p>` : ""}
      </div></section>`;
    }
    case "showcase": {
      const items = arr(p.items).map(rec);
      if (variant === "work-grid") {
        return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
          <div class="lp-work-grid">${items.map((item, i) => `<article class="lp-work${i === 0 ? " lp-work--lead" : ""}"><div class="lp-work-media">${renderImg(doc, options, { path: firstStr(item.imagePath), alt: firstStr(item.alt), eager: i === 0 })}</div><div class="lp-work-copy">${firstStr(item.tag) ? `<span class="lp-work-tag">${esc(firstStr(item.tag))}</span>` : ""}<h3>${esc(firstStr(item.title))}</h3><p>${esc(firstStr(item.body))}</p></div></article>`).join("")}</div></div></section>`;
      }
      const points = arr(p.points).map((x) => typeof x === "string" ? { title: x, body: "" } : { title: firstStr(rec(x).title), body: firstStr(rec(x).body) }).filter((x) => x.title);
      const listItems = arr(p.items).map((entry) => {
        if (typeof entry === "string") return entry;
        const item = rec(entry);
        const label = firstStr(item.label, item.title);
        const value = firstStr(item.value, item.body);
        return label && value ? `${label}: ${value}` : (label || value);
      }).filter(Boolean);
      const media = firstStr(p.imagePath) ? `<div class="lp-showcase-media">${renderImg(doc, options, { path: firstStr(p.imagePath), alt: firstStr(p.imageAlt) })}${firstStr(p.quote) ? `<blockquote class="lp-quote"><p>${esc(firstStr(p.quote))}</p>${firstStr(p.quoteBy) ? `<cite>${esc(firstStr(p.quoteBy))}</cite>` : ""}</blockquote>` : ""}</div>` : "";
      const copy = `<div class="lp-showcase-copy">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.body) ? `<p class="lp-body">${esc(firstStr(p.body))}</p>` : ""}
        ${points.length > 0 ? `<dl class="lp-points">${points.map((pt) => `<div><dt>${esc(pt.title)}</dt>${pt.body ? `<dd>${esc(pt.body)}</dd>` : ""}</div>`).join("")}</dl>` : ""}
        ${listItems.length > 0 ? `<ul class="lp-check-list lp-check-list--large">${listItems.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>` : ""}
        ${firstStr(p.highlightValue) ? `<div class="lp-highlight"><span>${esc(firstStr(p.highlightLabel))}</span><strong>${esc(firstStr(p.highlightValue))}</strong></div>` : ""}
        ${firstStr(p.note) ? `<p class="lp-note-line">${esc(firstStr(p.note))}</p>` : ""}
        ${firstStr(p.ctaText) ? `<a class="lp-btn lp-btn--primary" href="${attr(safeHref(firstStr(p.ctaHref, "#contato")))}" data-lp-cta="secondary">${esc(firstStr(p.ctaText))}<span class="lp-btn-arrow" aria-hidden="true">→</span></a>` : ""}
      </div>`;
      return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-showcase-grid">${variant === "included-list" || variant === "offer-editorial" ? copy + media : media + copy}</div></section>`;
    }
    case "visual-break": {
      const href = firstStr(p.ctaHref, "#cardapio");
      return `<section ${sectionAttrs(section)}>
        ${renderImg(doc, options, { path: firstStr(p.imagePath), alt: firstStr(p.imageAlt), className: "lp-break-bg", parallax: doc.settings.parallax })}
        <div class="lp-break-overlay" aria-hidden="true"></div>
        <div class="lp-wrap lp-break-content">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-break-title lp-display">${nl2br(firstStr(p.title))}</h2>${firstStr(p.body) ? `<p class="lp-break-body">${esc(firstStr(p.body))}</p>` : ""}${firstStr(p.ctaText) ? `<a class="lp-btn lp-btn--primary" href="${attr(safeHref(href))}" data-lp-cta="secondary">${esc(firstStr(p.ctaText))}<span class="lp-btn-arrow" aria-hidden="true">→</span></a>` : ""}</div>
      </section>`;
    }
    case "specs": {
      const items = arr(p.items).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2></header>
        <dl class="lp-specs-table">${items.map((item) => `<div><dt>${esc(firstStr(item.label))}</dt><dd>${esc(firstStr(item.value))}</dd></div>`).join("")}</dl>
        ${firstStr(p.footnote) ? `<p class="lp-note-line">${esc(firstStr(p.footnote))}</p>` : ""}</div></section>`;
    }
    case "curriculum": {
      const modules = arr(p.modules).map((m, i) => ({ ...rec(m), id: firstStr(rec(m).id, `m-${i + 1}`), lessons: arr(rec(m).lessons).map(String) } as Record<string, unknown> & { lessons: string[] }));
      return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-curriculum-grid">
        <div class="lp-curriculum-main"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
          <div class="lp-modules">${modules.map((m, i) => `<details class="lp-module"${i === 0 ? " open" : ""}><summary><span class="lp-module-num" aria-hidden="true">${esc(firstStr(m.num, String(i + 1).padStart(2, "0")))}</span><span class="lp-module-name">${esc(firstStr(m.title))}</span><span class="lp-module-summary">${esc(firstStr(m.summary))}</span></summary><div class="lp-module-body">${m.lessons.length > 0 ? `<ul class="lp-check-list">${m.lessons.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}</div></details>`).join("")}</div>
        </div>
        ${firstStr(p.previewImagePath) ? `<div class="lp-curriculum-visual">${renderImg(doc, options, { path: firstStr(p.previewImagePath), alt: firstStr(p.previewImageAlt) })}</div>` : ""}
      </div></section>`;
    }
    case "comparison": {
      const rows = arr(p.rows).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
        <div class="lp-compare" role="table" aria-label="${attr(section.label)}">
          <div class="lp-compare-row lp-compare-head" role="row"><span role="columnheader">${esc(firstStr(p.beforeLabel, firstStr(rec(p.labels).before, ctx.ui.before)))}</span><span role="columnheader">${esc(firstStr(p.afterLabel, firstStr(rec(p.labels).after, ctx.ui.after)))}</span></div>
          ${rows.map((r) => `<div class="lp-compare-row" role="row"><span role="cell">${esc(firstStr(r.before))}</span><span role="cell">${esc(firstStr(r.after))}</span></div>`).join("")}
        </div></div></section>`;
    }
    case "pricing": {
      if (variant === "single-offer") {
        const plan = rec(p.plan);
        return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
          <div class="lp-offer-card"><div class="lp-offer-head"><h3>${esc(firstStr(plan.name))}</h3><p class="lp-offer-price"><strong>${esc(firstStr(plan.price))}</strong><span>${esc(firstStr(plan.priceNote))}</span></p></div>
            <ul class="lp-check-list lp-check-list--large">${arr(plan.features).map((f) => `<li>${esc(String(f))}</li>`).join("")}</ul>
            ${firstStr(plan.note) ? `<p class="lp-guarantee">${esc(firstStr(plan.note))}</p>` : ""}
            <a class="lp-btn lp-btn--primary lp-btn--wide" href="${attr(safeHref(firstStr(plan.href, "#oferta")))}" data-lp-cta="primary"><span data-lp-cta-label>${esc(firstStr(plan.cta, "Quero acessar"))}</span><span class="lp-btn-arrow" aria-hidden="true">→</span></a>
          </div>${firstStr(p.footnote) ? `<p class="lp-note-line">${esc(firstStr(p.footnote))}</p>` : ""}</div></section>`;
      }
      const plans = arr(p.plans).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
        <div class="lp-billing-toggle" role="group" aria-label="Periodicidade"><button type="button" class="is-active" data-billing-button="monthly" aria-pressed="true">${esc(firstStr(p.monthlyLabel, "Mensal"))}</button><button type="button" data-billing-button="annual" aria-pressed="false">${esc(firstStr(p.annualLabel, "Anual"))}</button></div>
        <div class="lp-plans">${plans.map((plan) => `<article class="lp-plan${plan.featured === true ? " is-featured" : ""}"><div class="lp-plan-head"><h3>${esc(firstStr(plan.name))}</h3>${plan.featured === true ? `<span class="lp-plan-flag">Recomendado</span>` : ""}</div><p class="lp-plan-summary">${esc(firstStr(plan.summary))}</p>
          <p class="lp-plan-price"><strong data-price-monthly="${attr(String(num(plan.priceMonthly) ?? 0))}" data-price-annual="${attr(String(num(plan.priceAnnual) ?? num(plan.priceMonthly) ?? 0))}">R$ ${esc(String(num(plan.priceMonthly) ?? 0))}</strong><span data-price-period>${esc(firstStr(p.monthlyLabel, "Mensal"))}</span></p>
          <ul class="lp-check-list">${arr(plan.features).map((f) => `<li>${esc(String(f))}</li>`).join("")}</ul>
          <a class="lp-btn ${plan.featured === true ? "lp-btn--primary" : "lp-btn--outline"} lp-btn--wide" href="${attr(safeHref(firstStr(plan.href, "#contato")))}" data-lp-cta="plan">${esc(firstStr(plan.cta, "Começar"))}</a></article>`).join("")}</div>
        ${firstStr(p.footnote) ? `<p class="lp-note-line">${esc(firstStr(p.footnote))}</p>` : ""}</div></section>`;
    }
    case "calculator": {
      const inputs = arr(p.inputs).map(rec);
      const outputs = arr(p.outputs).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.intro) ? `<p class="lp-section-intro">${esc(firstStr(p.intro))}</p>` : ""}</header>
        <div class="lp-calculator-card" data-calculator data-formula="${attr(firstStr(p.formula, "ordersPerDay * daysPerMonth * minutesPerOrder / 60"))}" data-money-formula="${attr(firstStr(p.moneyFormula, "ordersPerDay * daysPerMonth * minutesPerOrder / 60 * hourlyCost"))}">
          <div class="lp-calc-inputs">${inputs.map((inp) => `<label class="lp-calc-field"><span>${esc(firstStr(inp.label))}</span><div class="lp-calc-control">${firstStr(inp.prefix) ? `<em>${esc(firstStr(inp.prefix))}</em>` : ""}<input type="number" data-calc-input="${attr(firstStr(inp.id))}" min="${attr(num(inp.min) ?? 0)}" max="${attr(num(inp.max) ?? 100000)}" step="${attr(num(inp.step) ?? 1)}" value="${attr(num(inp.default) ?? 0)}">${firstStr(inp.suffix) ? `<em>${esc(firstStr(inp.suffix))}</em>` : ""}</div></label>`).join("")}</div>
          <div class="lp-calc-outputs">${outputs.map((o) => `<div class="lp-calc-result"><span>${esc(firstStr(o.label))}</span><strong data-calc-output="${attr(firstStr(o.id))}">—</strong></div>`).join("")}<p class="lp-calc-disclaimer">${esc(firstStr(p.disclaimer, ctx.ui.calculatorDisclaimer))}</p></div>
        </div></div></section>`;
    }
    case "process": {
      const steps = arr(p.steps).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2></header>
        <ol class="lp-steps">${steps.map((s, i) => `<li><span class="lp-step-meta">${esc(firstStr(s.meta, String(i + 1).padStart(2, "0")))}</span><div><h3>${esc(firstStr(s.title))}</h3><p>${esc(firstStr(s.body))}</p></div></li>`).join("")}</ol>
        ${firstStr(p.note) ? `<p class="lp-note-line">${esc(firstStr(p.note))}</p>` : ""}</div></section>`;
    }
    case "who-for": {
      const forItems = stringList(p.forItems, 10);
      const notFor = stringList(p.notForItems, 10);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap"><header class="lp-section-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2></header>
        <div class="lp-who-grid"><div class="lp-who-col lp-who-col--for"><h3>Faz sentido para</h3><ul class="lp-check-list">${forItems.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div><div class="lp-who-col lp-who-col--not"><h3>Não faz sentido para</h3><ul class="lp-x-list">${notFor.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div></div></section>`;
    }
    case "faq": {
      const items = arr(p.items).map(rec);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-faq-grid"><header class="lp-section-head lp-faq-head">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2></header>
        <div class="lp-faq-list">${items.map((item, i) => `<details class="lp-faq-item"${i === 0 ? " open" : ""}><summary>${esc(firstStr(item.question))}</summary><div class="lp-faq-answer"><p>${esc(firstStr(item.answer))}</p></div></details>`).join("")}</div></div></section>`;
    }
    case "form": {
      const formId = firstStr(p.formId);
      if (ctx.renderedFormIds.has(formId)) return "";
      const form = doc.forms.find((f) => f.id === formId) ?? doc.forms[0];
      if (!form) return "";
      ctx.renderedFormIds.add(form.id);
      return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-form-section-grid">
        <div class="lp-form-section-copy">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.body) ? `<p class="lp-body">${esc(firstStr(p.body))}</p>` : ""}${arr(p.notes).length > 0 ? `<ul class="lp-check-list">${arr(p.notes).map((n) => `<li>${esc(String(n))}</li>`).join("")}</ul>` : ""}${firstStr(p.assurance) ? `<p class="lp-note-line">${esc(firstStr(p.assurance))}</p>` : ""}</div>
        <div class="lp-form-card">${renderForm(doc, form, options, ctx)}</div>
      </div></section>`;
    }
    case "cta": {
      if (variant === "with-form") {
        const formId = firstStr(p.formId);
        const form = doc.forms.find((f) => f.id === formId) ?? doc.forms[0];
        if (form) ctx.renderedFormIds.add(form.id);
        return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-cta-form-grid"><div class="lp-cta-copy">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.body) ? `<p class="lp-body">${esc(firstStr(p.body))}</p>` : ""}${firstStr(p.secondaryCta) ? `<a class="lp-btn lp-btn--ghost" href="${attr(safeHref(firstStr(p.secondaryHref, "#demonstracao")))}" data-whatsapp="${/wa\.me/.test(firstStr(p.secondaryHref)) ? "1" : ""}"${isExternalHref(safeHref(firstStr(p.secondaryHref))) ? ' target="_blank" rel="noopener noreferrer"' : ""}>${esc(firstStr(p.secondaryCta))}</a>` : ""}</div><div class="lp-form-card">${form ? renderForm(doc, form, options, ctx) : ""}</div></div></section>`;
      }
      return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-cta-band">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>${firstStr(p.body) ? `<p class="lp-body">${esc(firstStr(p.body))}</p>` : ""}${renderCtas({ text: firstStr(p.primaryCta), href: firstStr(p.primaryHref, "#contato") }, { text: firstStr(p.secondaryCta), href: firstStr(p.secondaryHref, "#contato") })}</div></section>`;
    }
    case "contact": {
      const hours = arr(p.hours).map(rec);
      const address = firstStr(p.address);
      const whatsapp = firstStr(p.whatsapp).replace(/[^\d+]/g, "");
      const form = doc.forms.find((f) => f.id === firstStr(p.formId, variant === "restaurant" ? "reserva" : "")) ?? (variant === "restaurant" ? doc.forms[0] : null);
      const details = `<div class="lp-contact-copy">${eyebrow(firstStr(p.eyebrow))}<h2 class="lp-h2">${nl2br(firstStr(p.title))}</h2>
        <dl class="lp-contact-list">${address ? `<div><dt>Endereço</dt><dd>${esc(address)}${firstStr(p.mapUrl) ? "" : ""}</dd></div>` : ""}${hours.length > 0 ? `<div><dt>Horários</dt><dd>${hours.map((h) => `${esc(firstStr(h.days))}: ${esc(firstStr(h.time))}`).join("<br>")}</dd></div>` : ""}${whatsapp ? `<div><dt>WhatsApp</dt><dd><a href="${attr(`https://wa.me/${whatsapp}`)}" target="_blank" rel="noopener noreferrer" data-whatsapp="1">${esc(`+${whatsapp}`)}</a></dd></div>` : ""}${firstStr(p.phone) ? `<div><dt>Telefone</dt><dd><a href="${attr(`tel:${firstStr(p.phone).replace(/[^\d+]/g, "")}`)}">${esc(firstStr(p.phone))}</a></dd></div>` : ""}${firstStr(p.email) ? `<div><dt>E-mail</dt><dd><a href="${attr(`mailto:${firstStr(p.email)}`)}">${esc(firstStr(p.email))}</a></dd></div>` : ""}${firstStr(p.deliveryNote) ? `<div><dt>Entrega</dt><dd>${esc(firstStr(p.deliveryNote))}</dd></div>` : ""}${firstStr(p.reservations) ? `<div><dt>Reservas</dt><dd>${esc(firstStr(p.reservations))}</dd></div>` : ""}${firstStr(p.note) ? `<div><dt>Observação</dt><dd>${esc(firstStr(p.note))}</dd></div>` : ""}</dl>
        ${address ? `<a class="lp-btn lp-btn--outline" href="${attr(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`)}" target="_blank" rel="noopener noreferrer">Ver rota no mapa</a>` : ""}
      </div>`;
      const media = firstStr(p.imagePath) ? `<div class="lp-contact-media">${renderImg(doc, options, { path: firstStr(p.imagePath), alt: firstStr(p.imageAlt) })}</div>` : "";
      const formBlock = form ? `<div class="lp-contact-form">${form ? (() => { ctx.renderedFormIds.add(form.id); return renderForm(doc, form, options, ctx, { compactHeader: true }); })() : ""}</div>` : "";
      return `<section ${sectionAttrs(section)}><div class="lp-wrap lp-contact-grid">${details}${variant === "restaurant" ? formBlock : media}</div></section>`;
    }
    default:
      return `<section ${sectionAttrs(section)}><div class="lp-wrap">${eyebrow("Seção")}<h2 class="lp-h2">${esc(section.label)}</h2></div></section>`;
  }
}

interface RenderCtx {
  ui: Record<string, string>;
  renderedFormIds: Set<string>;
}

function navLinks(doc: LandingDocument, ui: Record<string, string>): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  const add = (id: string, label: string) => { if (id && !out.some((o) => o.id === id)) out.push({ id, label }); };
  const anchors = new Map(doc.sections.map((s) => [s.id, s.anchor || s.id]));
  const labels: Record<string, string> = {
    restaurant: "Cardápio", saas: "Produto", launch: "Produto", "lead-capture": "Como funciona",
    agency: "Serviços", "digital-product": "Conteúdo", "three-d": "Especificações", custom: "Conteúdo",
  };
  const byType = (type: string) => doc.sections.find((s) => s.type === type);
  const firstAnchor = (type: string) => { const s = byType(type); return s ? (s.anchor || s.id) : ""; };
  if (doc.archetype === "restaurant") {
    add(firstAnchor("menu"), "Cardápio");
    add(anchors.get("historia") ?? "", "A casa");
    add(anchors.get("como-pedir") ?? "", "Como funciona");
    add(anchors.get("casa") ?? "", "Contato");
  } else if (doc.archetype === "saas") {
    add(anchors.get("produto") ?? firstAnchor("product-demo"), "Produto");
    add(anchors.get("recursos") ?? firstAnchor("features"), "Recursos");
    add(anchors.get("simulador") ?? "", "Simulador");
    add(anchors.get("planos") ?? firstAnchor("pricing"), "Planos");
  } else if (doc.archetype === "launch") {
    add(anchors.get("produto") ?? firstAnchor("showcase"), "Produto");
    add(anchors.get("especificacoes") ?? firstAnchor("specs"), "Especificações");
    add(anchors.get("lista") ?? firstAnchor("form"), "Lista de espera");
  } else if (doc.archetype === "lead-capture") {
    add(anchors.get("como-funciona") ?? firstAnchor("process"), "Como funciona");
    add(anchors.get("tratamentos") ?? firstAnchor("features"), "Tratamentos");
    add(anchors.get("contato") ?? firstAnchor("contact"), "Contato");
  } else if (doc.archetype === "agency") {
    add(anchors.get("estudos") ?? "", "Estudos");
    add(anchors.get("servicos") ?? firstAnchor("features"), "Serviços");
    add(anchors.get("processo") ?? firstAnchor("process"), "Processo");
    add(anchors.get("contato") ?? firstAnchor("form"), "Contato");
  } else if (doc.archetype === "digital-product") {
    add(anchors.get("conteudo") ?? firstAnchor("curriculum"), "Conteúdo");
    add(anchors.get("para-quem") ?? firstAnchor("who-for"), "Para quem é");
    add(anchors.get("oferta") ?? firstAnchor("pricing"), "Oferta");
  } else if (doc.archetype === "three-d") {
    add(anchors.get("design") ?? firstAnchor("showcase"), "Design");
    add(anchors.get("especificacoes") ?? firstAnchor("specs"), "Especificações");
    add(anchors.get("reserva") ?? firstAnchor("form"), "Reservar");
  } else {
    add(firstAnchor("features"), "Recursos");
    add(firstAnchor("faq"), "Dúvidas");
  }
  void labels;
  return out.slice(0, 4);
}

function headerCtaHref(doc: LandingDocument): { text: string; href: string } | null {
  const hero = doc.sections.find((s) => s.type === "hero");
  const p = rec(hero?.props);
  const text = firstStr(p.primaryCta, doc.strategy.conversion.primaryAction, "Falar com o time");
  let href = safeHref(firstStr(p.primaryHref, "#contato"));
  const targetId = href.startsWith("#") ? href.slice(1) : "";
  if (targetId) {
    const exists = doc.sections.some((s) => (s.anchor || s.id) === targetId) || doc.sections.some((s) => s.type === "form" && firstStr(rec(s.props).formId) === targetId) || (targetId === "agendamento" && doc.forms.some((f) => f.id === "agendamento"));
    if (!exists) {
      const form = doc.sections.find((s) => s.type === "form");
      const contact = doc.sections.find((s) => s.type === "contact");
      href = form ? `#${form.anchor || form.id}` : contact ? `#${contact.anchor || contact.id}` : "#contato";
    }
  }
  return { text, href };
}

function renderHeader(doc: LandingDocument, ui: Record<string, string>, options: LandingRenderOptions): string {
  const logo = doc.assets.find((a) => a.role === "logo");
  const links = navLinks(doc, ui);
  const cta = headerCtaHref(doc);
  const logoBlock = logo
    ? `<a class="lp-brand" href="#inicio" aria-label="${attr(doc.brandName)} — início">${renderImg(doc, options, { path: logo.path, alt: doc.brandName, className: "lp-logo", eager: true })}</a>`
    : `<a class="lp-brand lp-brand--text" href="#inicio">${esc(doc.brandName)}</a>`;
  const nav = links.length > 0 ? `<nav class="lp-nav" id="lp-nav" data-nav aria-label="Navegação principal">${links.map((l) => `<a href="#${attr(l.id)}">${esc(l.label)}</a>`).join("")}${cta ? `<a class="lp-btn lp-btn--primary lp-nav-cta" href="${attr(cta.href)}" data-lp-cta="header">${esc(cta.text)}</a>` : ""}</nav>` : "";
  const mobileButton = links.length > 0 ? `<button type="button" class="lp-nav-toggle" data-nav-toggle aria-expanded="false" aria-controls="lp-nav" aria-label="${attr(ui.openMenu)}"><span></span><span></span><span></span></button>` : "";
  return `<header class="lp-header" data-landing-header>${`<div class="lp-wrap lp-header-inner">${logoBlock}${nav}${mobileButton}</div>`}</header>`;
}

function renderFooter(doc: LandingDocument, ui: Record<string, string>, options: LandingRenderOptions): string {
  const logo = doc.assets.find((a) => a.role === "logo");
  const contact = rec(doc.contact);
  const whatsapp = firstStr(doc.integrations.whatsappNumber, contact.whatsapp, contact.phone).replace(/[^\d+]/g, "");
  const year = new Date().getFullYear();
  const privacy = doc.forms[0]?.privacyText || ui.privacyText;
  const links = navLinks(doc, ui);
  return `<footer class="lp-footer">
    <div class="lp-wrap lp-footer-grid">
      <div class="lp-footer-brand">${logo ? renderImg(doc, options, { path: logo.path, alt: doc.brandName, className: "lp-logo lp-logo--footer" }) : `<strong class="lp-footer-name">${esc(doc.brandName)}</strong>`}<p>${esc(doc.strategy.positioning || doc.strategy.valueProposition || "")}</p></div>
      <div class="lp-footer-col">${links.length > 0 ? `<nav aria-label="Rodapé"><ul>${links.map((l) => `<li><a href="#${attr(l.id)}">${esc(l.label)}</a></li>`).join("")}</ul></nav>` : ""}</div>
      <div class="lp-footer-col lp-footer-contact">
        ${firstStr(contact.address) ? `<p>${esc(firstStr(contact.address))}</p>` : ""}
        ${whatsapp ? `<p><a href="${attr(`https://wa.me/${whatsapp}`)}" target="_blank" rel="noopener noreferrer" data-whatsapp="1">WhatsApp</a></p>` : ""}
        ${firstStr(contact.email) ? `<p><a href="${attr(`mailto:${firstStr(contact.email)}`)}">${esc(firstStr(contact.email))}</a></p>` : ""}
      </div>
    </div>
    <div class="lp-wrap lp-footer-legal" id="privacidade">
      <details class="lp-privacy-block"><summary>${esc(ui.privacyTitle)}</summary><p>${esc(privacy)}</p></details>
      <p>© ${year} ${esc(doc.brandName)}. ${doc.language === "en" ? "All rights reserved." : doc.language === "es" ? "Todos los derechos reservados." : "Todos os direitos reservados."}</p>
    </div>
  </footer>`;
}

function renderStickyCta(doc: LandingDocument): string {
  if (!doc.settings.stickyCta) return "";
  const cta = headerCtaHref(doc);
  const wa = firstStr(doc.integrations.whatsappNumber).replace(/[^\d+]/g, "");
  const secondaryText = doc.archetype === "restaurant" ? "WhatsApp" : "WhatsApp";
  return `<div class="lp-sticky-cta" data-sticky-cta aria-hidden="true">
    <span class="lp-sticky-brand">${esc(doc.brandName)}</span>
    ${wa ? `<a class="lp-sticky-wa" href="${attr(`https://wa.me/${wa}`)}" target="_blank" rel="noopener noreferrer" data-whatsapp="1">${esc(secondaryText)}</a>` : ""}
    ${cta ? `<a class="lp-btn lp-btn--primary" href="${attr(cta.href)}" data-lp-cta="sticky">${esc(cta.text)}</a>` : ""}
  </div>`;
}

export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function renderLandingFontCss(doc: LandingDocument, options: LandingRenderOptions = {}): string {
  const used = new Set([doc.theme.fonts.display, doc.theme.fonts.heading, doc.theme.fonts.body, doc.theme.fonts.accent].filter(Boolean) as string[]);
  const faces: Array<{ family: string; weight: number; file: string }> = [];
  if (used.has("Inter")) {
    faces.push({ family: "Inter", weight: 400, file: "Inter-Regular.ttf" }, { family: "Inter", weight: 600, file: "Inter-SemiBold.ttf" }, { family: "Inter", weight: 700, file: "Inter-Bold.ttf" }, { family: "Inter", weight: 800, file: "Inter-ExtraBold.ttf" });
  }
  if (used.has("Poppins")) {
    faces.push({ family: "Poppins", weight: 400, file: "Poppins-Regular.ttf" }, { family: "Poppins", weight: 600, file: "Poppins-SemiBold.ttf" }, { family: "Poppins", weight: 700, file: "Poppins-Bold.ttf" });
  }
  if (used.has("DM Serif Display")) faces.push({ family: "DM Serif Display", weight: 400, file: "DMSerifDisplay-Regular.ttf" });
  if (used.has("Bebas Neue")) faces.push({ family: "Bebas Neue", weight: 400, file: "BebasNeue-Regular.ttf" });
  void options;
  return faces.map((face) => {
    const href = options.assetHref ? options.assetHref(`assets/fonts/${face.file}`) : `assets/fonts/${face.file}`;
    return `@font-face{font-family:'${face.family}';src:url('${href}') format('truetype');font-weight:${face.weight};font-style:normal;font-display:swap;}`;
  }).join("\n");
}

export function landingUsedFontFiles(doc: LandingDocument): string[] {
  const used = new Set([doc.theme.fonts.display, doc.theme.fonts.heading, doc.theme.fonts.body, doc.theme.fonts.accent].filter(Boolean) as string[]);
  const files: string[] = [];
  if (used.has("Inter")) files.push("Inter-Regular.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf", "Inter-ExtraBold.ttf");
  if (used.has("Poppins")) files.push("Poppins-Regular.ttf", "Poppins-SemiBold.ttf", "Poppins-Bold.ttf");
  if (used.has("DM Serif Display")) files.push("DMSerifDisplay-Regular.ttf");
  if (used.has("Bebas Neue")) files.push("BebasNeue-Regular.ttf");
  return files;
}

export function renderLandingCss(docInput: LandingDocument, options: LandingRenderOptions = {}): string {
  const doc = normalizeLandingDocument(docInput, docInput);
  const t = doc.theme;
  const p = t.palette;
  const fontStack = (name: string, fallback: string) => `'${name.replace(/'/g, "")}', ${fallback}`;
  const display = fontStack(t.fonts.display, "Georgia, serif");
  const heading = fontStack(t.fonts.heading, "'Inter', 'DejaVu Sans', sans-serif");
  const body = fontStack(t.fonts.body, "'Inter', 'DejaVu Sans', sans-serif");
  const accentFont = fontStack(t.fonts.accent || t.fonts.heading, "'Inter', sans-serif");
  const padX = "clamp(20px, 4vw, 56px)";
  const sectionY = t.density === "airy" ? "clamp(76px, 10vw, 140px)" : t.density === "compact" ? "clamp(48px, 6vw, 84px)" : "clamp(64px, 8vw, 108px)";
  const onPrimary = p.onPrimary || (t.dark ? "#14100A" : "#FFFFFF");
  const fontCss = renderLandingFontCss(doc, options);
  const textureCss = t.texture === "grain"
    ? `.lp-archetype-restaurant body::before{content:"";position:fixed;inset:0;pointer-events:none;z-index:9999;opacity:.05;background-image:repeating-radial-gradient(circle at 30% 20%,#fff 0 1px,transparent 1px 4px);mix-blend-mode:overlay}`
    : t.texture === "paper"
      ? `.lp-archetype-lead-capture, .lp-archetype-digital-product{background-image:radial-gradient(rgba(0,0,0,.035) 1px, transparent 0);background-size:4px 4px}`
      : t.texture === "grid"
        ? `.lp-archetype-saas .lp-hero:after, .lp-archetype-three-d .lp-hero:after{content:"";position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(to right, ${p.border}55 1px, transparent 1px), linear-gradient(to bottom, ${p.border}44 1px, transparent 1px);background-size:64px 64px;mask-image:radial-gradient(ellipse at 60% 40%, #000 0%, transparent 72%);opacity:.6}`
        : "";
  const base = `
${fontCss}
:root{
  --lp-bg:${p.background}; --lp-surface:${p.surface}; --lp-surface-alt:${p.surfaceAlt}; --lp-ink:${p.ink}; --lp-muted:${p.muted};
  --lp-primary:${p.primary}; --lp-accent:${p.accent}; --lp-border:${p.border}; --lp-on-primary:${onPrimary};
  --lp-display:${display}; --lp-heading:${heading}; --lp-body:${body}; --lp-accent-font:${accentFont};
  --lp-r-card:${t.radii.card}px; --lp-r-btn:${t.radii.button}px; --lp-r-input:${t.radii.input}px; --lp-r-img:${t.radii.image}px;
  --lp-maxw:${t.maxWidth}px; --lp-pad:${padX}; --lp-sec-y:${sectionY}; --lp-header-h:74px;
}
*,*::before,*::after{box-sizing:border-box}
html{scroll-behavior:smooth;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--lp-bg);color:var(--lp-ink);font-family:var(--lp-body);font-size:16px;line-height:1.58;font-weight:400;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;overflow-x:hidden}
img,svg,video,canvas{max-width:100%;display:block}
img{height:auto}
a{color:inherit;text-decoration-thickness:1px;text-underline-offset:3px}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer;background:none;border:0;padding:0}
h1,h2,h3,h4,p,ul,ol,dl,dd,blockquote,figure{margin:0}
ul,ol{padding:0;list-style:none}
::selection{background:var(--lp-accent);color:${t.dark ? p.background : "#111"}}
:focus-visible{outline:3px solid var(--lp-accent);outline-offset:3px;border-radius:2px}
.lp-skip{position:absolute;left:-999px;top:12px;z-index:10001;background:var(--lp-ink);color:var(--lp-bg);padding:10px 16px;border-radius:6px;font-weight:600}
.lp-skip:focus{left:12px}
.lp-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.lp-wrap{width:100%;max-width:var(--lp-maxw);margin-inline:auto;padding-inline:var(--lp-pad);position:relative;z-index:2}
main{display:block}
.lp-section{position:relative;padding-block:var(--lp-sec-y)}
.lp-eyebrow{display:inline-flex;align-items:center;gap:10px;font-family:var(--lp-body);font-size:12px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:var(--lp-muted);margin-bottom:18px}
.lp-eyebrow::before{content:"";width:18px;height:2px;background:currentColor;display:inline-block;opacity:.85}
.lp-display{font-family:var(--lp-display);font-weight:400;line-height:.94;letter-spacing:-.015em}
.lp-h1{font-family:var(--lp-display);font-weight:${doc.archetype === "agency" || doc.archetype === "three-d" || doc.archetype === "saas" ? 800 : 400};font-size:clamp(2.8rem, 6.4vw, 5.6rem);line-height:.98;letter-spacing:-.035em;text-wrap:balance}
.lp-h2{font-family:var(--lp-heading);font-weight:${doc.archetype === "restaurant" || doc.archetype === "digital-product" || doc.archetype === "lead-capture" ? 400 : 800};font-size:clamp(2rem, 4.2vw, 3.6rem);line-height:1.03;letter-spacing:-.025em;text-wrap:balance}
.lp-section-head{max-width:820px;margin-bottom:clamp(36px, 5vw, 64px)}
.lp-section-intro{font-size:clamp(1.02rem, 1.4vw, 1.2rem);line-height:1.6;color:var(--lp-muted);max-width:640px;margin-top:18px}
.lp-lead{font-size:clamp(1.08rem, 1.55vw, 1.3rem);line-height:1.55;color:var(--lp-muted);max-width:620px;margin-top:24px}
.lp-body{font-size:1.06rem;line-height:1.72;color:var(--lp-muted);max-width:620px;margin-top:22px}
.lp-actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:32px;align-items:center}
.lp-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:13px 24px;border-radius:var(--lp-r-btn);font-weight:700;font-size:.95rem;line-height:1.1;letter-spacing:-.01em;text-decoration:none;border:1px solid transparent;transition:transform .18s ease, background-color .18s ease, color .18s ease, border-color .18s ease;white-space:nowrap}
.lp-btn:hover{transform:translateY(-2px)}
.lp-btn-arrow{display:inline-block;transition:transform .18s ease}
.lp-btn:hover .lp-btn-arrow{transform:translateX(4px)}
.lp-btn--primary{background:var(--lp-primary);color:var(--lp-on-primary);border-color:var(--lp-primary)}
.lp-btn--primary:hover{filter:brightness(1.06)}
.lp-btn--ghost{background:transparent;color:var(--lp-ink);border-color:var(--lp-border)}
.lp-btn--ghost:hover{border-color:var(--lp-ink)}
.lp-btn--outline{background:transparent;color:var(--lp-ink);border-color:var(--lp-ink)}
.lp-btn--wide{width:100%}
.lp-btn--on-dark{color:var(--lp-ink);border-color:color-mix(in srgb, var(--lp-ink) 32%, transparent)}
.lp-btn--on-dark:hover{border-color:var(--lp-ink)}
.lp-check-list{display:grid;gap:12px;margin-top:22px;font-size:.98rem;color:var(--lp-ink)}
.lp-check-list li{position:relative;padding-left:26px;line-height:1.5}
.lp-check-list li::before{content:"";position:absolute;left:0;top:.44em;width:12px;height:7px;border-left:2px solid var(--lp-primary);border-bottom:2px solid var(--lp-primary);transform:rotate(-45deg)}
.lp-check-list--large{font-size:1.05rem;gap:14px}
.lp-x-list{display:grid;gap:12px;margin-top:22px;font-size:.98rem}
.lp-x-list li{position:relative;padding-left:26px;line-height:1.5;color:var(--lp-muted)}
.lp-x-list li::before{content:"×";position:absolute;left:2px;top:-1px;font-weight:700;color:var(--lp-accent)}
.lp-note-line{margin-top:22px;font-size:.86rem;color:var(--lp-muted);max-width:640px;line-height:1.55}
.lp-reveal{opacity:1;transform:none}
html.lp-anim .lp-reveal{opacity:0;transform:translateY(20px);transition:opacity .7s cubic-bezier(.2,.65,.25,1), transform .7s cubic-bezier(.2,.65,.25,1)}
html.lp-anim .lp-reveal.is-visible{opacity:1;transform:none}

/* header */
.lp-header{position:sticky;top:0;z-index:900;background:color-mix(in srgb, var(--lp-bg) 86%, transparent);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid color-mix(in srgb, var(--lp-border) 65%, transparent);transition:background-color .25s ease, box-shadow .25s ease}
.lp-header.is-scrolled{background:color-mix(in srgb, var(--lp-bg) 97%, transparent);border-bottom-color:color-mix(in srgb, var(--lp-border) 90%, var(--lp-ink) 10%)}
.lp-header-inner{display:flex;align-items:center;justify-content:space-between;gap:24px;min-height:var(--lp-header-h)}
.lp-brand{display:inline-flex;align-items:center;text-decoration:none;flex-shrink:0}
.lp-brand--text{font-family:var(--lp-heading);font-weight:800;font-size:1.15rem;letter-spacing:-.02em}
.lp-logo{height:42px;width:auto;max-width:190px}
.lp-logo--footer{height:38px;margin-bottom:18px}
.lp-nav{display:flex;align-items:center;gap:28px}
.lp-nav > a:not(.lp-btn){font-size:.86rem;font-weight:600;text-decoration:none;letter-spacing:.01em;position:relative;padding:6px 0;color:var(--lp-ink)}
.lp-nav > a:not(.lp-btn)::after{content:"";position:absolute;left:0;right:0;bottom:0;height:1px;background:var(--lp-ink);transform:scaleX(0);transform-origin:left;transition:transform .22s ease}
.lp-nav > a:not(.lp-btn):hover::after{transform:scaleX(1)}
.lp-nav-cta{min-height:42px;padding:10px 18px;font-size:.86rem}
.lp-nav-toggle{display:none;width:44px;height:44px;border:1px solid var(--lp-border);border-radius:6px;align-items:center;justify-content:center;flex-direction:column;gap:5px}
.lp-nav-toggle span{display:block;width:20px;height:2px;background:var(--lp-ink);transition:transform .2s ease, opacity .2s ease}
.lp-nav-toggle[aria-expanded="true"] span:nth-child(1){transform:translateY(7px) rotate(45deg)}
.lp-nav-toggle[aria-expanded="true"] span:nth-child(2){opacity:0}
.lp-nav-toggle[aria-expanded="true"] span:nth-child(3){transform:translateY(-7px) rotate(-45deg)}

/* footer */
.lp-footer{border-top:1px solid var(--lp-border);padding-block:clamp(48px, 6vw, 80px) 28px;background:var(--lp-surface);color:var(--lp-ink)}
.lp-footer-grid{display:grid;grid-template-columns:1.4fr .8fr .9fr;gap:40px;padding-bottom:42px}
.lp-footer-brand p{color:var(--lp-muted);font-size:.94rem;max-width:360px;line-height:1.6}
.lp-footer-name{font-family:var(--lp-heading);font-size:1.4rem;font-weight:800;display:block;margin-bottom:16px}
.lp-footer-col ul{display:grid;gap:10px}
.lp-footer-col a{font-size:.9rem;color:var(--lp-muted);text-decoration:none}
.lp-footer-col a:hover{color:var(--lp-ink);text-decoration:underline}
.lp-footer-contact p{font-size:.9rem;color:var(--lp-muted);margin-bottom:10px}
.lp-footer-legal{border-top:1px solid var(--lp-border);padding-top:22px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:14px 30px;font-size:.78rem;color:var(--lp-muted)}
.lp-privacy-block{max-width:640px}
.lp-privacy-block summary{cursor:pointer;font-weight:600;color:var(--lp-ink);min-height:28px;padding:4px 0;line-height:20px}
.lp-privacy-block p{margin-top:10px;line-height:1.6}

/* forms */
.lp-form-el{display:grid;gap:16px}
.lp-form-title{font-family:var(--lp-heading);font-size:1.5rem;line-height:1.15;font-weight:700;letter-spacing:-.02em}
.lp-form-desc{font-size:.94rem;color:var(--lp-muted);line-height:1.55}
.lp-form-progress{height:4px;background:color-mix(in srgb, var(--lp-border) 70%, transparent);border-radius:99px;overflow:hidden}
.lp-form-progress span{display:block;height:100%;background:var(--lp-primary);transition:width .3s ease}
.lp-form-step{border:0;padding:0;margin:0;display:grid;gap:14px;min-width:0}
.lp-form-step[hidden]{display:none}
.lp-step-legend{display:flex;flex-direction:column;gap:4px;padding:0;margin-bottom:2px}
.lp-step-count{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--lp-muted)}
.lp-step-title{font-family:var(--lp-heading);font-size:1.12rem;font-weight:700;line-height:1.25}
.lp-step-desc{font-size:.88rem;color:var(--lp-muted)}
.lp-field{display:grid;gap:6px;min-width:0}
.lp-field label,.lp-field legend,.lp-field--radio legend{font-size:.82rem;font-weight:600;color:var(--lp-ink);display:flex;gap:4px;padding:0}
.lp-req{color:var(--lp-accent)}
.lp-field input:not([type=checkbox]):not([type=radio]),.lp-field select,.lp-field textarea{width:100%;min-height:48px;border:1px solid color-mix(in srgb, var(--lp-border) 90%, var(--lp-ink) 10%);border-radius:var(--lp-r-input);background:var(--lp-bg);color:var(--lp-ink);padding:12px 14px;font-size:.94rem;transition:border-color .18s ease, box-shadow .18s ease}
.lp-field textarea{min-height:96px;resize:vertical}
.lp-field input:focus,.lp-field select:focus,.lp-field textarea:focus{border-color:var(--lp-primary);outline:3px solid color-mix(in srgb, var(--lp-primary) 28%, transparent);outline-offset:1px}
.lp-field input[aria-invalid="true"],.lp-field select[aria-invalid="true"],.lp-field textarea[aria-invalid="true"]{border-color:#C0392B}
.lp-field-help{font-size:.76rem;color:var(--lp-muted)}
.lp-field-error{font-size:.78rem;color:#B42318;min-height:0}
.lp-radio-grid{display:grid;gap:8px}
.lp-radio{display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border:1px solid var(--lp-border);border-radius:var(--lp-r-input);cursor:pointer;font-size:.9rem;line-height:1.4;background:var(--lp-surface);transition:border-color .15s ease, background-color .15s ease}
.lp-radio:has(input:checked){border-color:var(--lp-primary);background:color-mix(in srgb, var(--lp-primary) 8%, var(--lp-bg))}
.lp-radio input{margin-top:0;accent-color:var(--lp-primary);width:24px;height:24px;min-width:24px;flex-shrink:0}
.lp-honeypot{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
.lp-consent{display:flex;align-items:flex-start;gap:10px;font-size:.8rem;line-height:1.5;color:var(--lp-muted)}
.lp-consent input{margin-top:2px;width:24px;height:24px;min-width:24px;accent-color:var(--lp-primary);flex-shrink:0}
.lp-consent label{cursor:pointer}
.lp-privacy{font-size:.75rem;line-height:1.55;color:var(--lp-muted)}
.lp-privacy a{color:var(--lp-ink)}
.lp-form-actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:4px}
.lp-form-actions .lp-btn{flex:1 1 auto}
.lp-form-error{background:#FDECEA;color:#8A1C12;border:1px solid #F3C1BC;padding:10px 12px;border-radius:var(--lp-r-input);font-size:.84rem}
.lp-form-success{border:1px solid color-mix(in srgb, var(--lp-primary) 40%, var(--lp-border));background:color-mix(in srgb, var(--lp-primary) 8%, var(--lp-surface));border-radius:var(--lp-r-card);padding:22px;display:grid;gap:8px}
.lp-form-success[hidden]{display:none}
.lp-success-title{font-family:var(--lp-heading);font-size:1.1rem}
.lp-form-success p{font-size:.9rem;color:var(--lp-muted);line-height:1.55}
.lp-preview-note{font-size:.78rem !important;color:var(--lp-primary) !important;font-weight:600}
.lp-form-wa{font-size:.85rem;font-weight:700;color:var(--lp-primary)}

/* shared mock */
.lp-mock{background:var(--lp-surface);border:1px solid var(--lp-border);border-radius:var(--lp-r-card);overflow:hidden;box-shadow:0 24px 50px -42px rgba(15,40,30,.28);width:100%}
.lp-mock-bar{display:flex;align-items:center;gap:12px;padding:12px 16px;border-bottom:1px solid var(--lp-border);background:var(--lp-surface-alt);font-size:.74rem}
.lp-mock-dots{display:inline-flex;gap:5px}
.lp-mock-dots i{width:8px;height:8px;border-radius:50%;background:var(--lp-border);display:block}
.lp-mock-app{font-weight:800;letter-spacing:-.01em}
.lp-mock-workspace{margin-left:auto;color:var(--lp-muted)}
.lp-mock-body{display:grid;grid-template-columns:150px 1fr;min-height:380px}
.lp-mock-side{display:flex;flex-direction:column;gap:4px;padding:16px 10px;border-right:1px solid var(--lp-border);font-size:.78rem;font-weight:600;color:var(--lp-muted)}
.lp-mock-side span{padding:8px 10px;border-radius:6px}
.lp-mock-side .is-active{background:var(--lp-primary);color:var(--lp-on-primary)}
.lp-mock-main{padding:18px;display:grid;gap:16px;align-content:start;min-width:0}
.lp-mock-head{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:.92rem}
.lp-mock-head strong{font-family:var(--lp-heading);font-weight:700}
.lp-mock-live{display:inline-flex;align-items:center;gap:6px;font-size:.68rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--lp-primary)}
.lp-mock-live i{width:7px;height:7px;border-radius:50%;background:var(--lp-primary);display:inline-block}
.lp-mock-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.lp-mock-kpis div{border:1px solid var(--lp-border);border-radius:8px;padding:12px;background:var(--lp-bg);display:grid;gap:3px}
.lp-mock-kpis span{font-size:.66rem;text-transform:uppercase;letter-spacing:.06em;color:var(--lp-muted);font-weight:700}
.lp-mock-kpis strong{font-size:1.2rem;letter-spacing:-.02em}
.lp-mock-kpis em{font-style:normal;font-size:.66rem;color:var(--lp-muted)}
.lp-mock-list{display:grid;gap:8px}
.lp-mock-row{display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--lp-border);padding:9px 0;font-size:.8rem}
.lp-mock-code{font-family:ui-monospace,monospace;color:var(--lp-muted);font-size:.72rem}
.lp-mock-customer{font-weight:600;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lp-mock-pill{font-size:.66rem;font-weight:700;padding:3px 8px;border-radius:99px;background:var(--lp-surface-alt);white-space:nowrap}
.lp-mock-pill--ok{background:color-mix(in srgb, var(--lp-primary) 14%, transparent);color:var(--lp-primary)}
.lp-mock-meta{font-size:.68rem;color:var(--lp-muted);min-width:44px;text-align:right}
.lp-mock-sub{font-size:.78rem;color:var(--lp-muted);padding:0 1px}
.lp-mock-map{border:1px solid var(--lp-border);border-radius:8px;overflow:hidden}
.lp-mock-totals{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.lp-mock-totals div{border:1px solid var(--lp-border);border-radius:8px;padding:10px;display:grid;gap:2px;font-size:.72rem;color:var(--lp-muted)}
.lp-mock-totals strong{font-size:.98rem;color:var(--lp-ink)}
.lp-mock--panel{padding:18px;display:grid;gap:12px}

/* sticky mobile cta */
.lp-sticky-cta{display:none}

/* inline value strip + process + faq + compare defaults */
.lp-value-strip-list{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--lp-border);border-bottom:1px solid var(--lp-border)}
.lp-value-strip-list li{padding:26px 22px;border-right:1px solid var(--lp-border);display:flex;gap:12px}
.lp-value-strip-list li:last-child{border-right:0}
.lp-strip-num{font-size:.68rem;font-weight:700;letter-spacing:.08em;color:var(--lp-muted);padding-top:3px}
.lp-value-strip-list strong{display:block;font-family:var(--lp-heading);font-size:.98rem;letter-spacing:-.01em;margin-bottom:6px}
.lp-value-strip-list p{font-size:.84rem;line-height:1.5;color:var(--lp-muted)}
.lp-marquee{overflow:hidden;border-top:1px solid var(--lp-border);border-bottom:1px solid var(--lp-border);padding:16px 0}
.lp-marquee-track{display:flex;gap:34px;width:max-content;animation:lp-marquee 32s linear infinite}
.lp-marquee-track span{display:inline-flex;align-items:center;gap:34px;font-family:var(--lp-accent-font);font-size:clamp(1.2rem, 2.4vw, 2rem);letter-spacing:.06em;text-transform:uppercase;white-space:nowrap}
.lp-marquee-track i{font-style:normal;color:var(--lp-primary)}
@keyframes lp-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
.lp-statement-wrap{max-width:1000px}
.lp-statement-text{font-size:clamp(2.2rem, 5.4vw, 4.8rem);line-height:1.02;text-wrap:balance}
.lp-statement-body{margin-top:28px;font-size:1.1rem;line-height:1.7;color:var(--lp-muted);max-width:640px}
.lp-section--centered{text-align:center}
.lp-problem-list{display:grid;gap:0;border-top:1px solid var(--lp-border)}
.lp-problem-list li{display:grid;grid-template-columns:70px 1fr;gap:18px;padding:28px 0;border-bottom:1px solid var(--lp-border);align-items:start}
.lp-problem-index{font-family:var(--lp-accent-font);font-size:1.3rem;letter-spacing:.04em;color:var(--lp-muted)}
.lp-problem-list h3{font-family:var(--lp-heading);font-size:1.2rem;line-height:1.25;margin-bottom:8px;letter-spacing:-.015em}
.lp-problem-list p{color:var(--lp-muted);font-size:.97rem;line-height:1.65;max-width:620px}
.lp-faq-grid{display:grid;grid-template-columns:.75fr 1.25fr;gap:clamp(32px,6vw,84px);align-items:start}
.lp-faq-head{margin-bottom:0;position:sticky;top:calc(var(--lp-header-h) + 28px)}
.lp-faq-list{border-top:1px solid var(--lp-border)}
.lp-faq-item{border-bottom:1px solid var(--lp-border)}
.lp-faq-item summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:20px;padding:22px 0;font-family:var(--lp-heading);font-size:1.06rem;font-weight:600;cursor:pointer;line-height:1.35}
.lp-faq-item summary::-webkit-details-marker{display:none}
.lp-faq-item summary::after{content:"+";font-size:1.4rem;font-weight:300;line-height:1;flex-shrink:0;transition:transform .2s ease}
.lp-faq-item[open] summary::after{transform:rotate(45deg)}
.lp-faq-answer{padding:0 0 24px;color:var(--lp-muted);font-size:.96rem;line-height:1.68;max-width:640px}
.lp-process .lp-steps{display:grid;gap:0;border-top:1px solid var(--lp-border)}
.lp-process .lp-steps li{display:grid;grid-template-columns:150px 1fr;gap:24px;padding:28px 0;border-bottom:1px solid var(--lp-border);align-items:start}
.lp-step-meta{font-family:var(--lp-accent-font);font-size:1rem;letter-spacing:.08em;text-transform:uppercase;color:var(--lp-muted);padding-top:4px}
.lp-process .lp-steps h3{font-family:var(--lp-heading);font-size:1.22rem;letter-spacing:-.015em;margin-bottom:8px}
.lp-process .lp-steps p{color:var(--lp-muted);font-size:.96rem;line-height:1.65;max-width:600px}
.lp-compare{display:grid;border-top:1px solid var(--lp-border)}
.lp-compare-row{display:grid;grid-template-columns:1fr 1fr;gap:0;border-bottom:1px solid var(--lp-border)}
.lp-compare-row span{padding:22px 24px;font-size:1rem;line-height:1.5}
.lp-compare-row span:first-child{border-right:1px solid var(--lp-border);color:var(--lp-muted)}
.lp-compare-head span{font-size:.72rem;text-transform:uppercase;letter-spacing:.12em;font-weight:700;padding-top:14px;padding-bottom:14px}
.lp-compare-row span:last-child{font-weight:600}
.lp-who-grid{display:grid;grid-template-columns:1fr 1fr;gap:clamp(28px,5vw,64px)}
.lp-who-col h3{font-family:var(--lp-heading);font-size:1.2rem;margin-bottom:6px}
.lp-who-col--for{border-top:2px solid var(--lp-primary);padding-top:22px}
.lp-who-col--not{border-top:2px solid var(--lp-border);padding-top:22px}
.lp-contact-grid{display:grid;grid-template-columns:1.05fr .95fr;gap:clamp(32px,6vw,80px);align-items:start}
.lp-contact-list{margin-top:26px;display:grid;gap:16px}
.lp-contact-list div{border-top:1px solid var(--lp-border);padding-top:14px}
.lp-contact-list dt{font-size:.7rem;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:var(--lp-muted);margin-bottom:4px}
.lp-contact-list dd{font-size:.98rem;line-height:1.55}
.lp-contact-media img{width:100%;border-radius:var(--lp-r-img)}
.lp-cta-band{text-align:left;max-width:1000px}
.lp-cta-band .lp-h2{max-width:860px}
.lp-cta-form-grid{display:grid;grid-template-columns:1fr .9fr;gap:clamp(32px,6vw,84px);align-items:center}
.lp-form-section-grid{display:grid;grid-template-columns:.9fr 1.1fr;gap:clamp(32px,6vw,84px);align-items:start}
.lp-form-card{background:var(--lp-surface);border:1px solid var(--lp-border);border-radius:var(--lp-r-card);padding:clamp(22px,3vw,34px)}
.lp-specs-table{display:grid;grid-template-columns:repeat(4,1fr);border-top:1px solid var(--lp-border)}
.lp-specs-table > div{padding:22px 20px 24px 0;border-bottom:1px solid var(--lp-border)}
.lp-specs-table dt{font-size:.68rem;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:var(--lp-muted);margin-bottom:8px}
.lp-specs-table dd{font-family:var(--lp-heading);font-size:1.12rem;line-height:1.3;letter-spacing:-.015em;font-weight:600}
.lp-calculator-card{display:grid;grid-template-columns:1.1fr .9fr;border:1px solid var(--lp-border);border-radius:var(--lp-r-card);overflow:hidden;background:var(--lp-surface)}
.lp-calc-inputs{padding:clamp(22px,3vw,36px);display:grid;gap:20px}
.lp-calc-field{display:grid;gap:8px}
.lp-calc-field > span{font-size:.82rem;font-weight:600}
.lp-calc-control{display:flex;align-items:center;gap:8px;border:1px solid var(--lp-border);border-radius:var(--lp-r-input);padding:0 12px;background:var(--lp-bg)}
.lp-calc-control em{font-style:normal;font-size:.76rem;color:var(--lp-muted);font-weight:600}
.lp-calc-control input{border:0;background:transparent;padding:11px 4px;width:100%;font-weight:700;font-size:1rem;min-width:0}
.lp-calc-control input:focus{outline:none}
.lp-calc-outputs{padding:clamp(22px,3vw,36px);background:var(--lp-surface-alt);display:grid;gap:18px;align-content:center}
.lp-calc-result{display:flex;align-items:baseline;justify-content:space-between;gap:16px;border-bottom:1px solid color-mix(in srgb, var(--lp-border) 70%, transparent);padding-bottom:14px}
.lp-calc-result span{font-size:.82rem;font-weight:600}
.lp-calc-result strong{font-family:var(--lp-heading);font-size:clamp(1.6rem,2.4vw,2.2rem);letter-spacing:-.03em;white-space:nowrap}
.lp-calc-disclaimer{font-size:.74rem;color:var(--lp-muted);line-height:1.5}

/* reveal only when motion enabled */
@media (prefers-reduced-motion: reduce){
  html{scroll-behavior:auto}
  *,*::before,*::after{animation-duration:.001ms !important;animation-iteration-count:1 !important;transition-duration:.001ms !important}
  html.lp-anim .lp-reveal{opacity:1 !important;transform:none !important}
  .lp-marquee-track{animation:none}
}
`;

  const saas = doc.archetype === "saas" ? `
.lp-archetype-saas .lp-header{border-bottom-color:var(--lp-border)}
.lp-archetype-saas .lp-hero{padding-top:clamp(48px, 7vw, 96px);overflow:hidden}
.lp-archetype-saas .lp-hero-grid{display:grid;grid-template-columns:1.02fr .98fr;gap:clamp(32px, 5vw, 72px);align-items:center}
.lp-archetype-saas .lp-hero .lp-h1{font-size:clamp(2.7rem,5.6vw,5rem);letter-spacing:-.05em}
.lp-archetype-saas .lp-hero-points{display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:28px;font-size:.82rem;color:var(--lp-muted)}
.lp-archetype-saas .lp-hero-points li{display:flex;align-items:center;gap:8px}
.lp-archetype-saas .lp-hero-points li::before{content:"";width:6px;height:6px;background:var(--lp-primary);display:inline-block}
.lp-archetype-saas .lp-hero-visual{position:relative;min-width:0}
.lp-archetype-saas .lp-hero-mesh{position:absolute;inset:-12% -10% auto auto;width:112%;max-width:none;opacity:.7;z-index:0;pointer-events:none}
.lp-archetype-saas .lp-hero-visual .lp-mock{position:relative;z-index:1;transform:rotate(.6deg)}
.lp-archetype-saas .lp-value-strip-list{margin-top:clamp(52px,7vw,90px)}
.lp-archetype-saas .lp-value-strip-list li{flex-direction:column;gap:8px;padding:28px 24px 28px 0}
.lp-archetype-saas .lp-value-strip-list li + li{padding-left:24px}
.lp-archetype-saas .lp-strip-num{font-family:ui-monospace,monospace;color:var(--lp-primary)}
.lp-archetype-saas .lp-problem{background:var(--lp-surface)}
.lp-archetype-saas .lp-problem-list li{grid-template-columns:88px 1fr;padding:34px 0}
.lp-archetype-saas .lp-problem-index{font-family:ui-monospace,monospace;font-size:.78rem;color:var(--lp-primary);padding-top:5px}
.lp-archetype-saas .lp-product-demo{background:var(--lp-surface-alt)}
.lp-archetype-saas .lp-tablist{display:flex;gap:8px;border-bottom:1px solid var(--lp-border);margin-bottom:28px;overflow-x:auto;padding-bottom:0}
.lp-archetype-saas .lp-tab{padding:12px 18px;font-size:.88rem;font-weight:700;color:var(--lp-muted);border-bottom:2px solid transparent;white-space:nowrap}
.lp-archetype-saas .lp-tab.is-active{color:var(--lp-ink);border-bottom-color:var(--lp-primary)}
.lp-archetype-saas .lp-tabpanel{display:grid;grid-template-columns:.8fr 1.2fr;gap:clamp(24px,4vw,56px);align-items:start}
.lp-archetype-saas .lp-tabpanel[hidden]{display:none}
.lp-archetype-saas .lp-tab-copy h3{font-family:var(--lp-heading);font-size:1.55rem;letter-spacing:-.025em;line-height:1.15;margin-bottom:14px}
.lp-archetype-saas .lp-tab-copy p{color:var(--lp-muted);font-size:.98rem;line-height:1.65}
.lp-archetype-saas .lp-features .lp-section-head{max-width:760px}
.lp-archetype-saas .lp-feature-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:0;border-top:1px solid var(--lp-border);border-left:1px solid var(--lp-border)}
.lp-archetype-saas .lp-feature{grid-column:span 2;border-right:1px solid var(--lp-border);border-bottom:1px solid var(--lp-border);padding:28px 26px 30px;display:flex;flex-direction:column;min-height:230px;background:var(--lp-bg);transition:background-color .2s ease}
.lp-archetype-saas .lp-feature:hover{background:var(--lp-surface)}
.lp-archetype-saas .lp-feature--wide{grid-column:span 3}
.lp-archetype-saas .lp-feature-grid .lp-feature:nth-child(1), .lp-archetype-saas .lp-feature-grid .lp-feature:nth-child(4){grid-column:span 3}
.lp-archetype-saas .lp-feature-meta{display:flex;justify-content:space-between;align-items:center;margin-bottom:26px;font-size:.68rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--lp-muted)}
.lp-archetype-saas .lp-feature-tag{color:var(--lp-primary)}
.lp-archetype-saas .lp-feature-num{font-family:ui-monospace,monospace}
.lp-archetype-saas .lp-feature h3{font-family:var(--lp-heading);font-size:1.25rem;letter-spacing:-.02em;margin-bottom:10px;line-height:1.2}
.lp-archetype-saas .lp-feature p{color:var(--lp-muted);font-size:.92rem;line-height:1.6;max-width:420px}
.lp-archetype-saas .lp-calculator-card{background:var(--lp-surface)}
.lp-archetype-saas .lp-calc-outputs{background:var(--lp-primary);color:var(--lp-on-primary)}
.lp-archetype-saas .lp-calc-outputs .lp-calc-result{border-bottom-color:color-mix(in srgb, var(--lp-on-primary) 22%, transparent)}
.lp-archetype-saas .lp-calc-outputs .lp-calc-disclaimer{color:color-mix(in srgb, var(--lp-on-primary) 75%, transparent)}
.lp-archetype-saas .lp-process .lp-steps li{grid-template-columns:110px 1fr}
.lp-archetype-saas .lp-billing-toggle{display:inline-flex;border:1px solid var(--lp-border);border-radius:8px;padding:4px;gap:4px;margin-bottom:32px;background:var(--lp-surface)}
.lp-archetype-saas .lp-billing-toggle button{padding:9px 16px;border-radius:5px;font-size:.82rem;font-weight:700;color:var(--lp-muted)}
.lp-archetype-saas .lp-billing-toggle button.is-active{background:var(--lp-ink);color:var(--lp-bg)}
.lp-archetype-saas .lp-plans{display:grid;grid-template-columns:repeat(3,1fr);gap:18px;align-items:stretch}
.lp-archetype-saas .lp-plan{border:1px solid var(--lp-border);border-radius:var(--lp-r-card);padding:28px 26px;display:flex;flex-direction:column;background:var(--lp-surface)}
.lp-archetype-saas .lp-plan.is-featured{border-color:var(--lp-ink);border-top:4px solid var(--lp-primary);background:var(--lp-bg)}
.lp-archetype-saas .lp-plan-head{display:flex;justify-content:space-between;align-items:center;gap:10px}
.lp-archetype-saas .lp-plan-head h3{font-family:var(--lp-heading);font-size:1.15rem}
.lp-archetype-saas .lp-plan-flag{font-size:.62rem;font-weight:700;text-transform:uppercase;letter-spacing:.08em;background:var(--lp-primary);color:var(--lp-on-primary);padding:4px 8px;border-radius:99px}
.lp-archetype-saas .lp-plan-summary{color:var(--lp-muted);font-size:.88rem;line-height:1.55;margin-top:8px;min-height:44px}
.lp-archetype-saas .lp-plan-price{display:flex;align-items:baseline;gap:6px;margin-top:18px;padding-bottom:18px;border-bottom:1px solid var(--lp-border)}
.lp-archetype-saas .lp-plan-price strong{font-family:var(--lp-heading);font-size:2.2rem;letter-spacing:-.04em;line-height:1}
.lp-archetype-saas .lp-plan-price span{font-size:.78rem;color:var(--lp-muted)}
.lp-archetype-saas .lp-plan .lp-check-list{flex:1;margin-bottom:24px;font-size:.88rem}
.lp-archetype-saas .lp-cta--with-form{background:var(--lp-ink);color:var(--lp-bg);border-radius:0}
.lp-archetype-saas .lp-cta--with-form .lp-eyebrow,.lp-archetype-saas .lp-cta--with-form .lp-body{color:color-mix(in srgb, var(--lp-bg) 72%, transparent)}
.lp-archetype-saas .lp-cta--with-form .lp-form-card{background:var(--lp-bg);color:var(--lp-ink)}
.lp-archetype-saas .lp-cta--with-form .lp-btn--ghost{color:var(--lp-bg);border-color:color-mix(in srgb, var(--lp-bg) 34%, transparent)}
.lp-archetype-saas .lp-faq{background:var(--lp-bg)}
.lp-archetype-saas .lp-section-head{position:relative}
` : "";

  const restaurant = doc.archetype === "restaurant" ? `
.lp-archetype-restaurant{background:var(--lp-bg)}
.lp-archetype-restaurant .lp-header{background:color-mix(in srgb, var(--lp-bg) 72%, transparent);border-bottom-color:color-mix(in srgb, var(--lp-ink) 14%, transparent)}
.lp-archetype-restaurant .lp-header.is-scrolled{background:color-mix(in srgb, var(--lp-bg) 96%, transparent)}
.lp-archetype-restaurant .lp-logo{height:38px}
.lp-archetype-restaurant .lp-nav > a:not(.lp-btn){color:var(--lp-ink)}
.lp-archetype-restaurant .lp-hero{min-height:min(94vh, 900px);display:flex;align-items:flex-end;padding-block:clamp(92px, 12vw, 140px) clamp(52px, 7vw, 84px);overflow:hidden}
.lp-archetype-restaurant .lp-hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center;z-index:0}
.lp-archetype-restaurant .lp-hero-bleed-overlay{position:absolute;inset:0;z-index:1;background:linear-gradient(90deg, color-mix(in srgb, var(--lp-bg) 92%, transparent) 0%, color-mix(in srgb, var(--lp-bg) 66%, transparent) 44%, color-mix(in srgb, var(--lp-bg) 18%, transparent) 100%)}
.lp-archetype-restaurant .lp-hero-bleed-content{display:flex;align-items:flex-end;justify-content:space-between;gap:32px}
.lp-archetype-restaurant .lp-hero-bleed-main{max-width:760px}
.lp-archetype-restaurant .lp-hero .lp-eyebrow{color:var(--lp-accent)}
.lp-archetype-restaurant .lp-hero .lp-h1{font-size:clamp(3.6rem, 9vw, 8rem);line-height:.86;letter-spacing:-.025em;color:var(--lp-ink)}
.lp-archetype-restaurant .lp-hero .lp-lead{color:color-mix(in srgb, var(--lp-ink) 86%, transparent);font-size:clamp(1.05rem,1.5vw,1.25rem);max-width:560px}
.lp-archetype-restaurant .lp-hero-points{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:26px;font-size:.82rem;color:var(--lp-muted)}
.lp-archetype-restaurant .lp-hero-note{margin-top:22px;font-size:.74rem;letter-spacing:.12em;text-transform:uppercase;color:var(--lp-accent);font-family:var(--lp-accent-font)}
.lp-archetype-restaurant .lp-seal{width:132px;height:132px;border-radius:50%;border:1px solid var(--lp-accent);display:grid;place-items:center;flex-shrink:0;color:var(--lp-accent);font-family:var(--lp-accent-font);letter-spacing:.12em;text-transform:uppercase;font-size:1rem;text-align:center;padding:18px;transform:rotate(8deg);background:color-mix(in srgb, var(--lp-bg) 65%, transparent)}
.lp-archetype-restaurant .lp-marquee{border-color:color-mix(in srgb, var(--lp-accent) 40%, transparent);background:var(--lp-primary);color:var(--lp-bg);padding:13px 0}
.lp-archetype-restaurant .lp-marquee-track span{font-size:clamp(1rem,2vw,1.5rem);letter-spacing:.1em}
.lp-archetype-restaurant .lp-marquee-track i{color:var(--lp-bg);opacity:.55}
.lp-archetype-restaurant .lp-showcase--editorial-split{background:var(--lp-surface-alt);color:#1A120E}
.lp-archetype-restaurant .lp-showcase--editorial-split .lp-eyebrow{color:#8A4E33}
.lp-archetype-restaurant .lp-showcase--editorial-split .lp-body{color:#4A392E}
.lp-archetype-restaurant .lp-showcase--editorial-split .lp-quote{background:var(--lp-bg);color:var(--lp-ink);padding:26px;margin-top:-46px;position:relative;width:78%;margin-left:auto;border-left:3px solid var(--lp-primary)}
.lp-archetype-restaurant .lp-quote p{font-family:var(--lp-display);font-size:1.35rem;line-height:1.25}
.lp-archetype-restaurant .lp-quote cite{display:block;margin-top:12px;font-style:normal;font-family:var(--lp-accent-font);letter-spacing:.12em;text-transform:uppercase;font-size:.8rem;color:var(--lp-accent)}
.lp-archetype-restaurant .lp-showcase-grid{display:grid;grid-template-columns:1.02fr .98fr;gap:clamp(32px,6vw,84px);align-items:center}
.lp-archetype-restaurant .lp-showcase-media img{width:100%;border-radius:var(--lp-r-img)}
.lp-archetype-restaurant .lp-points{display:grid;gap:0;margin-top:28px;border-top:1px solid rgba(26,18,14,.16)}
.lp-archetype-restaurant .lp-points div{padding:14px 0;border-bottom:1px solid rgba(26,18,14,.16)}
.lp-archetype-restaurant .lp-points dt{font-family:var(--lp-accent-font);font-size:1.02rem;letter-spacing:.05em;text-transform:uppercase}
.lp-archetype-restaurant .lp-points dd{font-size:.88rem;color:#5C4A3F;margin-top:2px}
.lp-archetype-restaurant .lp-menu-tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:36px}
.lp-archetype-restaurant .lp-menu-tab{padding:10px 18px;border:1px solid color-mix(in srgb, var(--lp-accent) 36%, transparent);border-radius:999px;font-family:var(--lp-accent-font);font-size:1.02rem;letter-spacing:.08em;text-transform:uppercase;color:var(--lp-ink);transition:background-color .18s ease, color .18s ease}
.lp-archetype-restaurant .lp-menu-tab:hover,.lp-archetype-restaurant .lp-menu-tab.is-active{background:var(--lp-accent);color:var(--lp-bg);border-color:var(--lp-accent)}
.lp-archetype-restaurant .lp-menu-panel{display:grid;grid-template-columns:1fr 1fr;gap:26px 56px}
.lp-archetype-restaurant .lp-menu-panel[hidden]{display:none}
.lp-archetype-restaurant .lp-menu-item{padding-bottom:22px;border-bottom:1px solid color-mix(in srgb, var(--lp-ink) 14%, transparent)}
.lp-archetype-restaurant .lp-menu-line{display:flex;align-items:baseline;gap:10px}
.lp-archetype-restaurant .lp-menu-line h3{font-family:var(--lp-display);font-size:1.42rem;font-weight:400;line-height:1.15;letter-spacing:-.01em}
.lp-archetype-restaurant .lp-menu-dots{flex:1;border-bottom:1px dotted color-mix(in srgb, var(--lp-muted) 55%, transparent);transform:translateY(-4px)}
.lp-archetype-restaurant .lp-menu-price{font-family:var(--lp-accent-font);font-size:1.15rem;letter-spacing:.05em;color:var(--lp-accent);white-space:nowrap}
.lp-archetype-restaurant .lp-menu-item p{margin-top:8px;color:var(--lp-muted);font-size:.9rem;line-height:1.6;max-width:500px}
.lp-archetype-restaurant .lp-menu-tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px}
.lp-archetype-restaurant .lp-tag{font-size:.62rem;text-transform:uppercase;letter-spacing:.1em;font-weight:700;border:1px solid color-mix(in srgb, var(--lp-muted) 40%, transparent);padding:3px 8px;border-radius:99px;color:var(--lp-muted)}
.lp-archetype-restaurant .lp-tag--star{border-color:var(--lp-accent);color:var(--lp-accent)}
.lp-archetype-restaurant .lp-menu-footnote{margin-top:30px;font-size:.84rem;color:var(--lp-muted);max-width:620px}
.lp-archetype-restaurant .lp-visual-break{min-height:min(76vh, 680px);display:flex;align-items:center;overflow:hidden;padding:0}
.lp-archetype-restaurant .lp-break-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0}
.lp-archetype-restaurant .lp-break-overlay{position:absolute;inset:0;z-index:1;background:linear-gradient(90deg, color-mix(in srgb, var(--lp-bg) 92%, transparent), color-mix(in srgb, var(--lp-bg) 30%, transparent))}
.lp-archetype-restaurant .lp-break-content{padding-block:70px;max-width:720px;position:relative;z-index:2}
.lp-archetype-restaurant .lp-break-title{font-size:clamp(2.4rem,5.4vw,4.6rem);line-height:.98}
.lp-archetype-restaurant .lp-break-body{margin-top:20px;color:var(--lp-muted);max-width:520px;font-size:1.02rem;line-height:1.65}
.lp-archetype-restaurant .lp-process .lp-steps{grid-template-columns:repeat(3,1fr);border-top:0;gap:32px}
.lp-archetype-restaurant .lp-process .lp-steps li{display:block;border-bottom:0;border-top:1px solid var(--lp-border);padding-top:22px;padding-bottom:0}
.lp-archetype-restaurant .lp-step-meta{font-size:1.5rem;color:var(--lp-primary);display:block;margin-bottom:16px}
.lp-archetype-restaurant .lp-process .lp-steps h3{font-family:var(--lp-display);font-size:1.5rem;font-weight:400}
.lp-archetype-restaurant .lp-process .lp-steps p{font-size:.92rem}
.lp-archetype-restaurant .lp-contact{background:var(--lp-surface-alt);color:#1A120E}
.lp-archetype-restaurant .lp-contact .lp-eyebrow{color:#8A4E33}
.lp-archetype-restaurant .lp-contact-list div{border-top-color:rgba(26,18,14,.16)}
.lp-archetype-restaurant .lp-contact-list dt{color:#6A5241}
.lp-archetype-restaurant .lp-contact-media{display:none}
.lp-archetype-restaurant .lp-contact-grid{grid-template-columns:1fr 1fr;align-items:start}
.lp-archetype-restaurant .lp-contact-form{background:var(--lp-bg);color:var(--lp-ink);padding:clamp(22px,3vw,34px);border-radius:var(--lp-r-card);border:1px solid rgba(26,18,14,.14)}
.lp-archetype-restaurant .lp-contact .lp-btn--outline{border-color:#1A120E;color:#1A120E}
.lp-archetype-restaurant .lp-faq-grid{grid-template-columns:1fr}
.lp-archetype-restaurant .lp-faq-head{position:static;max-width:640px;margin-bottom:34px}
.lp-archetype-restaurant .lp-cta--order-band{background:var(--lp-primary);color:var(--lp-on-primary);padding-block:clamp(70px,9vw,110px)}
.lp-archetype-restaurant .lp-cta--order-band .lp-h2{font-family:var(--lp-display);font-weight:400;color:var(--lp-on-primary);font-size:clamp(2.3rem,5vw,4rem)}
.lp-archetype-restaurant .lp-cta--order-band .lp-eyebrow{color:var(--lp-on-primary)}
.lp-archetype-restaurant .lp-cta--order-band .lp-body{color:var(--lp-on-primary)}
.lp-archetype-restaurant .lp-cta--order-band .lp-btn--primary{background:var(--lp-bg);color:var(--lp-ink);border-color:var(--lp-bg)}
.lp-archetype-restaurant .lp-cta--order-band .lp-btn--ghost{color:var(--lp-on-primary);border-color:color-mix(in srgb, var(--lp-on-primary) 50%, transparent)}
.lp-archetype-restaurant .lp-footer{background:var(--lp-bg)}
.lp-archetype-restaurant .lp-hero .lp-btn--ghost{color:var(--lp-ink);border-color:color-mix(in srgb, var(--lp-ink) 35%, transparent)}
` : "";

  const launch = doc.archetype === "launch" ? `
.lp-archetype-launch{background:var(--lp-bg)}
.lp-archetype-launch .lp-header{background:color-mix(in srgb, var(--lp-bg) 70%, transparent);border-bottom-color:color-mix(in srgb, var(--lp-ink) 12%, transparent)}
.lp-archetype-launch .lp-header.is-scrolled{background:color-mix(in srgb, var(--lp-bg) 96%, transparent)}
.lp-archetype-launch .lp-logo{height:36px}
.lp-archetype-launch .lp-hero{min-height:min(96vh, 920px);display:flex;align-items:center;overflow:hidden;padding-block:clamp(90px, 11vw, 140px) 44px}
.lp-archetype-launch .lp-hero-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:70% 42%;z-index:0;opacity:.88}
.lp-archetype-launch .lp-hero-cinema-vignette{position:absolute;inset:0;z-index:1;background:linear-gradient(90deg, var(--lp-bg) 6%, color-mix(in srgb, var(--lp-bg) 78%, transparent) 42%, transparent 82%), linear-gradient(0deg, var(--lp-bg) 2%, transparent 36%)}
.lp-archetype-launch .lp-hero-cinema-content{display:grid;gap:clamp(44px,7vw,84px);position:relative;z-index:2}
.lp-archetype-launch .lp-hero-cinema-copy{max-width:860px}
.lp-archetype-launch .lp-hero .lp-eyebrow{color:var(--lp-accent)}
.lp-archetype-launch .lp-hero .lp-h1{font-family:var(--lp-display);font-weight:400;font-size:clamp(4.2rem, 13vw, 11.5rem);line-height:.82;letter-spacing:.005em;text-transform:uppercase;text-wrap:initial}
.lp-archetype-launch .lp-hero .lp-lead{color:color-mix(in srgb, var(--lp-ink) 82%, transparent);font-size:clamp(1.05rem,1.45vw,1.24rem);max-width:580px}
.lp-archetype-launch .lp-hero-meta{display:grid;grid-template-columns:repeat(3,1fr);border-top:1px solid color-mix(in srgb, var(--lp-ink) 20%, transparent);max-width:820px}
.lp-archetype-launch .lp-hero-meta div{padding:18px 24px 0 0}
.lp-archetype-launch .lp-hero-meta dt{font-size:.66rem;font-weight:700;text-transform:uppercase;letter-spacing:.16em;color:var(--lp-muted);margin-bottom:6px}
.lp-archetype-launch .lp-hero-meta dd{font-family:var(--lp-accent-font);font-size:1.5rem;letter-spacing:.05em;text-transform:uppercase;color:var(--lp-ink)}
.lp-archetype-launch .lp-statement{background:var(--lp-surface)}
.lp-archetype-launch .lp-statement-text{font-family:var(--lp-accent-font);font-weight:400;text-transform:uppercase;font-size:clamp(2.6rem, 6vw, 5.4rem);letter-spacing:.015em;line-height:.95}
.lp-archetype-launch .lp-statement-wrap{max-width:1080px}
.lp-archetype-launch .lp-showcase-grid{display:grid;grid-template-columns:1.02fr .98fr;gap:clamp(32px,6vw,84px);align-items:center}
.lp-archetype-launch .lp-showcase--cinema-split .lp-showcase-media{order:2}
.lp-archetype-launch .lp-showcase-media img{width:100%;border-radius:var(--lp-r-img)}
.lp-archetype-launch .lp-points{display:grid;gap:0;margin-top:28px;border-top:1px solid var(--lp-border)}
.lp-archetype-launch .lp-points div{padding:18px 0;border-bottom:1px solid var(--lp-border);display:grid;grid-template-columns:160px 1fr;gap:20px}
.lp-archetype-launch .lp-points dt{font-weight:700;font-size:.92rem}
.lp-archetype-launch .lp-points dd{font-size:.88rem;color:var(--lp-muted);line-height:1.55}
.lp-archetype-launch .lp-specs-table{grid-template-columns:repeat(4,1fr)}
.lp-archetype-launch .lp-specs-table > div{padding:24px 18px 24px 0}
.lp-archetype-launch .lp-specs-table dd{font-family:var(--lp-heading);font-size:1.15rem;font-weight:700;letter-spacing:-.02em}
.lp-archetype-launch .lp-showcase--offer-editorial{background:var(--lp-surface)}
.lp-archetype-launch .lp-highlight{border-top:1px solid var(--lp-border);border-bottom:1px solid var(--lp-border);padding:20px 0;margin-top:26px;display:flex;justify-content:space-between;align-items:baseline;gap:20px}
.lp-archetype-launch .lp-highlight span{font-size:.72rem;text-transform:uppercase;letter-spacing:.12em;color:var(--lp-muted);font-weight:700}
.lp-archetype-launch .lp-highlight strong{font-family:var(--lp-accent-font);font-size:2.1rem;letter-spacing:.04em;color:var(--lp-primary)}
.lp-archetype-launch .lp-form-section-grid{grid-template-columns:1fr 1fr;align-items:center}
.lp-archetype-launch .lp-form-section-grid .lp-form-card{background:var(--lp-surface);border-color:var(--lp-border)}
.lp-archetype-launch .lp-form-el .lp-btn--primary{background:var(--lp-primary);color:var(--lp-on-primary)}
.lp-archetype-launch .lp-process .lp-steps{grid-template-columns:repeat(4,1fr);border-top:1px solid var(--lp-border);gap:0}
.lp-archetype-launch .lp-process .lp-steps li{display:flex;flex-direction:column;gap:14px;border-bottom:0;border-right:1px solid var(--lp-border);padding:24px 22px 0 0}
.lp-archetype-launch .lp-process .lp-steps li + li{padding-left:22px}
.lp-archetype-launch .lp-process .lp-steps li:last-child{border-right:0;padding-right:0}
.lp-archetype-launch .lp-step-meta{font-family:var(--lp-accent-font);font-size:1.05rem;letter-spacing:.08em;color:var(--lp-primary)}
.lp-archetype-launch .lp-process .lp-steps h3{font-family:var(--lp-heading);font-size:1.05rem;letter-spacing:-.01em}
.lp-archetype-launch .lp-process .lp-steps p{font-size:.88rem}
.lp-archetype-launch .lp-faq-grid{grid-template-columns:1fr}
.lp-archetype-launch .lp-faq-head{position:static;max-width:640px;margin-bottom:34px}
.lp-archetype-launch .lp-cta--cinema-band{background:var(--lp-surface);border-top:1px solid var(--lp-border);padding-block:clamp(76px,10vw,130px)}
.lp-archetype-launch .lp-cta--cinema-band .lp-h2{font-family:var(--lp-accent-font);font-weight:400;text-transform:uppercase;font-size:clamp(2.5rem,6vw,5rem);line-height:.95;letter-spacing:.01em;max-width:960px}
.lp-archetype-launch .lp-cta--cinema-band .lp-actions{margin-top:36px}
.lp-archetype-launch .lp-logo--footer{height:34px}
` : "";

  const lead = doc.archetype === "lead-capture" ? `
.lp-archetype-lead-capture .lp-header{background:color-mix(in srgb, var(--lp-bg) 90%, transparent)}
.lp-archetype-lead-capture .lp-logo{height:40px}
.lp-archetype-lead-capture .lp-hero{padding-block:clamp(48px,6vw,88px) clamp(44px,6vw,80px);background:linear-gradient(180deg, var(--lp-bg) 0%, var(--lp-surface-alt) 100%)}
.lp-archetype-lead-capture .lp-hero-booking-grid{display:grid;grid-template-columns:1.04fr .96fr;gap:clamp(32px,5vw,72px);align-items:center}
.lp-archetype-lead-capture .lp-hero .lp-h1{font-size:clamp(2.6rem,5vw,4.4rem);line-height:1.02;letter-spacing:-.015em}
.lp-archetype-lead-capture .lp-hero .lp-lead{max-width:540px}
.lp-archetype-lead-capture .lp-hero-points{display:grid;gap:8px;margin-top:26px;font-size:.88rem;color:var(--lp-ink)}
.lp-archetype-lead-capture .lp-hero-points li{display:flex;gap:8px;align-items:flex-start}
.lp-archetype-lead-capture .lp-hero-points li::before{content:"";width:14px;height:8px;border-left:2px solid var(--lp-primary);border-bottom:2px solid var(--lp-primary);transform:rotate(-45deg);margin-top:5px;flex-shrink:0}
.lp-archetype-lead-capture .lp-hero-art{width:100%;max-width:480px;margin-top:34px;border-radius:var(--lp-r-img)}
.lp-archetype-lead-capture .lp-hero-form-card{background:var(--lp-surface);border:1px solid var(--lp-border);border-radius:var(--lp-r-card);padding:clamp(24px,3.2vw,38px);position:relative}
.lp-archetype-lead-capture .lp-hero-form-card::before{content:"";position:absolute;left:0;right:0;top:0;height:4px;background:var(--lp-primary);border-radius:var(--lp-r-card) var(--lp-r-card) 0 0}
.lp-archetype-lead-capture .lp-problem{background:var(--lp-surface)}
.lp-archetype-lead-capture .lp-problem-list{border-top:0;display:grid;gap:26px}
.lp-archetype-lead-capture .lp-problem-list li{display:block;border:0;padding:0;max-width:760px}
.lp-archetype-lead-capture .lp-problem-index{display:none}
.lp-archetype-lead-capture .lp-problem-list h3{font-family:var(--lp-display);font-weight:400;font-size:1.55rem;letter-spacing:-.01em;margin-bottom:10px;color:var(--lp-primary)}
.lp-archetype-lead-capture .lp-problem-list p{font-size:1rem;line-height:1.7;color:var(--lp-muted);max-width:680px}
.lp-archetype-lead-capture .lp-process{background:var(--lp-bg)}
.lp-archetype-lead-capture .lp-process .lp-steps{display:grid;gap:0;border-top:1px solid var(--lp-border);grid-template-columns:1fr 1fr;column-gap:clamp(32px,5vw,72px)}
.lp-archetype-lead-capture .lp-process .lp-steps li{display:grid;grid-template-columns:56px 1fr;gap:16px;padding:28px 0;border-bottom:1px solid var(--lp-border)}
.lp-archetype-lead-capture .lp-step-meta{width:44px;height:44px;border-radius:50%;background:var(--lp-surface-alt);color:var(--lp-primary);display:grid;place-items:center;font-size:.8rem;font-weight:700;letter-spacing:.02em;padding:0}
.lp-archetype-lead-capture .lp-process .lp-steps h3{font-family:var(--lp-heading);font-size:1.08rem;margin-bottom:6px}
.lp-archetype-lead-capture .lp-process .lp-steps p{font-size:.92rem}
.lp-archetype-lead-capture .lp-feature-grid{display:grid;grid-template-columns:1fr 1fr;gap:0;border-top:1px solid var(--lp-border)}
.lp-archetype-lead-capture .lp-feature{padding:28px 28px 30px 0;border-bottom:1px solid var(--lp-border);display:grid;grid-template-columns:1fr;gap:7px}
.lp-archetype-lead-capture .lp-feature:nth-child(even){padding-left:28px;border-left:1px solid var(--lp-border);padding-right:0}
.lp-archetype-lead-capture .lp-feature--wide{grid-column:auto}
.lp-archetype-lead-capture .lp-feature-meta{margin-bottom:6px;display:flex;justify-content:space-between;align-items:center}
.lp-archetype-lead-capture .lp-feature-tag{font-size:.66rem;font-weight:700;text-transform:uppercase;letter-spacing:.12em;color:var(--lp-primary);background:var(--lp-surface-alt);padding:4px 10px;border-radius:999px}
.lp-archetype-lead-capture .lp-feature-num{display:none}
.lp-archetype-lead-capture .lp-feature h3{font-family:var(--lp-heading);font-size:1.22rem;letter-spacing:-.015em}
.lp-archetype-lead-capture .lp-feature p{font-size:.92rem;line-height:1.62}
.lp-archetype-lead-capture .lp-showcase--included-list{background:var(--lp-surface-alt)}
.lp-archetype-lead-capture .lp-showcase-grid{display:grid;grid-template-columns:.9fr 1.1fr;gap:clamp(32px,6vw,80px);align-items:center}
.lp-archetype-lead-capture .lp-showcase-media img{width:100%;border-radius:var(--lp-r-img)}
.lp-archetype-lead-capture .lp-showcase--included-list .lp-showcase-copy{order:2}
.lp-archetype-lead-capture .lp-highlight{margin-top:26px;padding:18px 20px;background:var(--lp-surface);border-radius:var(--lp-r-input);display:flex;justify-content:space-between;gap:16px;align-items:baseline}
.lp-archetype-lead-capture .lp-highlight span{font-size:.78rem;color:var(--lp-muted);font-weight:600}
.lp-archetype-lead-capture .lp-highlight strong{font-family:var(--lp-heading);font-size:1rem;color:var(--lp-primary)}
.lp-archetype-lead-capture .lp-faq-grid{grid-template-columns:1fr}
.lp-archetype-lead-capture .lp-faq-head{position:static;max-width:660px;margin-bottom:34px}
.lp-archetype-lead-capture .lp-faq-item summary{font-family:var(--lp-heading);font-size:1rem;font-weight:600}
.lp-archetype-lead-capture .lp-contact{background:var(--lp-surface-alt)}
.lp-archetype-lead-capture .lp-contact-grid{grid-template-columns:1.05fr .95fr;align-items:center}
.lp-archetype-lead-capture .lp-contact-media img{width:100%;border-radius:var(--lp-r-img)}
.lp-archetype-lead-capture .lp-form--soft-card .lp-form-card,.lp-archetype-lead-capture .lp-form-section-grid{grid-template-columns:.9fr 1.1fr}
.lp-archetype-lead-capture .lp-form-section-grid{background:var(--lp-bg)}
.lp-archetype-lead-capture .lp-cta--soft-band{background:var(--lp-primary);color:#FFF;padding-block:clamp(64px,8vw,100px)}
.lp-archetype-lead-capture .lp-cta--soft-band .lp-eyebrow{color:rgba(255,255,255,.75)}
.lp-archetype-lead-capture .lp-cta--soft-band .lp-h2{color:#FFF;font-family:var(--lp-display);font-weight:400;max-width:820px}
.lp-archetype-lead-capture .lp-cta--soft-band .lp-btn--primary{background:var(--lp-accent);color:#123029;border-color:var(--lp-accent)}
.lp-archetype-lead-capture .lp-cta--soft-band .lp-btn--ghost{color:#FFF;border-color:rgba(255,255,255,.4)}
.lp-archetype-lead-capture .lp-contact-form{display:none}
.lp-archetype-lead-capture .lp-hero .lp-btn--ghost{background:var(--lp-surface)}
.lp-archetype-lead-capture .lp-form-section-grid .lp-form-card{border-color:var(--lp-border)}
.lp-archetype-lead-capture .lp-logo--footer{height:36px}
` : "";

  const agency = doc.archetype === "agency" ? `
.lp-archetype-agency{background:var(--lp-bg);color:var(--lp-ink)}
.lp-archetype-agency .lp-header{background:color-mix(in srgb, var(--lp-bg) 94%, transparent);border-bottom:2px solid var(--lp-ink)}
.lp-archetype-agency .lp-logo{height:38px}
.lp-archetype-agency .lp-nav > a:not(.lp-btn){text-transform:uppercase;font-size:.74rem;letter-spacing:.1em}
.lp-archetype-agency .lp-btn{border-radius:0;text-transform:uppercase;letter-spacing:.06em;font-size:.78rem;font-weight:800}
.lp-archetype-agency .lp-btn--primary{background:var(--lp-ink);color:var(--lp-accent);border-color:var(--lp-ink)}
.lp-archetype-agency .lp-btn--primary:hover{background:var(--lp-accent);color:var(--lp-ink);border-color:var(--lp-ink)}
.lp-archetype-agency .lp-btn--outline{border-width:2px;border-color:var(--lp-ink)}
.lp-archetype-agency .lp-hero{padding-block:clamp(48px,6vw,80px) clamp(44px,5vw,64px);overflow:hidden}
.lp-archetype-agency .lp-hero-brutal-grid{display:grid;grid-template-columns:1.25fr .75fr;gap:clamp(24px,4vw,56px);align-items:end}
.lp-archetype-agency .lp-hero .lp-eyebrow{font-family:ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;border-top:2px solid var(--lp-ink);padding-top:12px;width:100%;margin-bottom:20px}
.lp-archetype-agency .lp-hero .lp-h1{font-family:var(--lp-display);font-weight:400;font-size:clamp(4.2rem, 12vw, 10.8rem);line-height:.8;letter-spacing:.005em;text-transform:uppercase;text-wrap:initial}
.lp-archetype-agency .lp-hero-brutal-bottom{display:grid;grid-template-columns:1.1fr .9fr;gap:28px;align-items:end;margin-top:30px;border-top:2px solid var(--lp-ink);padding-top:24px}
.lp-archetype-agency .lp-hero .lp-lead{margin-top:0;color:var(--lp-ink);font-size:1rem;max-width:480px}
.lp-archetype-agency .lp-hero .lp-actions{margin-top:20px}
.lp-archetype-agency .lp-hero-brutal-visual{position:relative}
.lp-archetype-agency .lp-hero-poster{width:100%;border:2px solid var(--lp-ink);filter:contrast(1.02)}
.lp-archetype-agency .lp-badge-stamp{position:absolute;top:-14px;right:-12px;background:var(--lp-accent);color:var(--lp-ink);border:2px solid var(--lp-ink);padding:8px 12px;font-size:.68rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em;transform:rotate(3deg)}
.lp-archetype-agency .lp-brutal-meta{display:grid;margin-top:18px;border-top:2px solid var(--lp-ink)}
.lp-archetype-agency .lp-brutal-meta div{display:flex;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px solid color-mix(in srgb, var(--lp-ink) 24%, transparent);font-size:.78rem}
.lp-archetype-agency .lp-brutal-meta dt{text-transform:uppercase;letter-spacing:.08em;color:var(--lp-muted)}
.lp-archetype-agency .lp-brutal-meta dd{font-weight:700;text-align:right}
.lp-archetype-agency .lp-marquee{background:var(--lp-ink);color:var(--lp-accent);border:0;padding:14px 0}
.lp-archetype-agency .lp-marquee-track span{font-family:var(--lp-display);font-size:clamp(1.4rem,2.6vw,2.2rem);letter-spacing:.05em}
.lp-archetype-agency .lp-marquee-track i{color:var(--lp-accent);opacity:.5}
.lp-archetype-agency .lp-statement{padding-block:clamp(70px,9vw,120px)}
.lp-archetype-agency .lp-statement-text{font-family:var(--lp-display);font-weight:400;text-transform:uppercase;font-size:clamp(2.8rem,7vw,6.4rem);line-height:.86;letter-spacing:.005em;max-width:1200px}
.lp-archetype-agency .lp-statement-body{margin-top:34px;color:var(--lp-ink);font-size:1.05rem;max-width:620px;border-left:3px solid var(--lp-accent);padding-left:22px}
.lp-archetype-agency .lp-showcase--work-grid{padding-top:0}
.lp-archetype-agency .lp-work-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:clamp(20px,3vw,36px)}
.lp-archetype-agency .lp-work{border-top:2px solid var(--lp-ink);padding-top:14px}
.lp-archetype-agency .lp-work--lead{grid-row:span 2}
.lp-archetype-agency .lp-work-media{overflow:hidden;border:1px solid var(--lp-ink);background:var(--lp-ink)}
.lp-archetype-agency .lp-work-media img{width:100%;transition:transform .5s cubic-bezier(.2,.7,.2,1)}
.lp-archetype-agency .lp-work:hover .lp-work-media img{transform:scale(1.025)}
.lp-archetype-agency .lp-work-tag{display:inline-block;margin-top:14px;font-size:.68rem;font-weight:800;letter-spacing:.1em;text-transform:uppercase;background:var(--lp-accent);color:var(--lp-ink);padding:4px 8px;border:1px solid var(--lp-ink)}
.lp-archetype-agency .lp-work-copy h3{font-family:var(--lp-display);font-weight:400;text-transform:uppercase;font-size:clamp(1.5rem,2.4vw,2.1rem);letter-spacing:.02em;line-height:.98;margin-top:12px}
.lp-archetype-agency .lp-work-copy p{font-size:.9rem;color:var(--lp-muted);line-height:1.6;margin-top:8px;max-width:460px}
.lp-archetype-agency .lp-features--index-rows .lp-section-head{max-width:760px}
.lp-archetype-agency .lp-index-rows{border-top:2px solid var(--lp-ink)}
.lp-archetype-agency .lp-index-rows li{display:grid;grid-template-columns:80px 1fr auto;gap:22px;align-items:start;padding:24px 0;border-bottom:1px solid var(--lp-ink);transition:background-color .18s ease, padding .18s ease}
.lp-archetype-agency .lp-index-rows li:hover{background:var(--lp-accent);padding-inline:16px}
.lp-archetype-agency .lp-index-num{font-family:var(--lp-display);font-size:2rem;line-height:1;color:var(--lp-ink)}
.lp-archetype-agency .lp-index-main h3{font-family:var(--lp-heading);font-size:clamp(1.2rem,2vw,1.6rem);letter-spacing:-.02em;line-height:1.15}
.lp-archetype-agency .lp-index-main p{font-size:.94rem;color:var(--lp-muted);margin-top:6px;max-width:560px;line-height:1.6}
.lp-archetype-agency .lp-index-tag{font-size:.7rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;border:1px solid var(--lp-ink);padding:6px 10px;white-space:nowrap}
.lp-archetype-agency .lp-process .lp-steps{grid-template-columns:repeat(4,1fr);border-top:2px solid var(--lp-ink);gap:0}
.lp-archetype-agency .lp-process .lp-steps li{display:flex;flex-direction:column;gap:12px;border-bottom:0;border-right:1px solid var(--lp-ink);padding:22px 20px 0 0}
.lp-archetype-agency .lp-process .lp-steps li + li{padding-left:20px}
.lp-archetype-agency .lp-process .lp-steps li:last-child{border-right:0;padding-right:0}
.lp-archetype-agency .lp-step-meta{font-family:var(--lp-display);font-size:1.5rem;letter-spacing:.03em;color:var(--lp-ink)}
.lp-archetype-agency .lp-process .lp-steps h3{font-size:1.02rem;font-weight:800;letter-spacing:-.015em}
.lp-archetype-agency .lp-process .lp-steps p{font-size:.86rem}
.lp-archetype-agency .lp-form-section-grid{background:var(--lp-ink);color:var(--lp-bg);grid-template-columns:.85fr 1.15fr;padding-block:clamp(28px,4vw,52px);border-radius:0;margin-block:clamp(24px,4vw,44px);max-width:calc(var(--lp-maxw) - 2*var(--lp-pad));padding-inline:clamp(22px,3vw,42px)}
.lp-archetype-agency .lp-form-section-grid .lp-eyebrow{color:var(--lp-accent)}
.lp-archetype-agency .lp-form-section-grid .lp-body{color:color-mix(in srgb, var(--lp-bg) 78%, transparent)}
.lp-archetype-agency .lp-form-section-grid .lp-form-card{background:var(--lp-bg);color:var(--lp-ink);border:2px solid var(--lp-ink);border-radius:0}
.lp-archetype-agency .lp-form-card{border-radius:0}
.lp-archetype-agency .lp-field input:not([type=checkbox]):not([type=radio]),.lp-archetype-agency .lp-field select,.lp-archetype-agency .lp-field textarea{border-radius:0;border-color:var(--lp-ink);border-width:1px}
.lp-archetype-agency .lp-cta--brutal-band{background:var(--lp-accent);color:var(--lp-ink);border-top:2px solid var(--lp-ink);border-bottom:2px solid var(--lp-ink);padding-block:clamp(64px,8vw,100px)}
.lp-archetype-agency .lp-cta--brutal-band .lp-h2{font-family:var(--lp-display);font-weight:400;text-transform:uppercase;font-size:clamp(2.6rem,6vw,5rem);line-height:.88;max-width:1000px}
.lp-archetype-agency .lp-cta--brutal-band .lp-btn--primary{background:var(--lp-ink);color:var(--lp-bg);border-color:var(--lp-ink)}
.lp-archetype-agency .lp-cta--brutal-band .lp-btn--ghost{border-color:var(--lp-ink);color:var(--lp-ink)}
.lp-archetype-agency .lp-footer{border-top:2px solid var(--lp-ink);background:var(--lp-bg)}
.lp-archetype-agency .lp-logo--footer{height:36px}
` : "";

  const digital = doc.archetype === "digital-product" ? `
.lp-archetype-digital-product .lp-header{background:color-mix(in srgb, var(--lp-bg) 92%, transparent);border-bottom-color:color-mix(in srgb, var(--lp-border) 80%, transparent)}
.lp-archetype-digital-product .lp-logo{height:40px}
.lp-archetype-digital-product .lp-hero{padding-block:clamp(52px,6vw,90px) clamp(56px,7vw,100px);background:linear-gradient(180deg, var(--lp-bg) 0%, #EFE6D5 100%)}
.lp-archetype-digital-product .lp-hero-letter-grid{display:grid;grid-template-columns:1.12fr .88fr;gap:clamp(32px,5vw,76px);align-items:center}
.lp-archetype-digital-product .lp-hero .lp-h1{font-family:var(--lp-display);font-size:clamp(2.7rem,5.2vw,4.8rem);line-height:1.01;letter-spacing:-.015em}
.lp-archetype-digital-product .lp-hero .lp-lead{color:var(--lp-ink);opacity:.82;max-width:560px}
.lp-archetype-digital-product .lp-letter-meta{display:flex;flex-wrap:wrap;gap:0;margin-top:26px;border-top:1px solid var(--lp-border);border-bottom:1px solid var(--lp-border);padding:12px 0}
.lp-archetype-digital-product .lp-letter-meta div{padding:4px 22px 4px 0;margin-right:22px;border-right:1px solid var(--lp-border)}
.lp-archetype-digital-product .lp-letter-meta div:last-child{border-right:0;margin-right:0;padding-right:0}
.lp-archetype-digital-product .lp-letter-meta dt{font-size:.62rem;letter-spacing:.12em;text-transform:uppercase;font-weight:700;color:var(--lp-muted)}
.lp-archetype-digital-product .lp-letter-meta dd{font-size:.88rem;font-weight:600;margin-top:2px}
.lp-archetype-digital-product .lp-letter-buy{margin-top:28px;display:flex;flex-wrap:wrap;align-items:center;gap:22px}
.lp-archetype-digital-product .lp-letter-buy .lp-actions{margin-top:0}
.lp-archetype-digital-product .lp-letter-price{display:flex;flex-direction:column;line-height:1.2}
.lp-archetype-digital-product .lp-letter-price strong{font-family:var(--lp-heading);font-size:1.6rem;letter-spacing:-.02em;color:var(--lp-primary)}
.lp-archetype-digital-product .lp-letter-price span{font-size:.74rem;color:var(--lp-muted)}
.lp-archetype-digital-product .lp-hero-letter-visual{display:flex;justify-content:center}
.lp-archetype-digital-product .lp-book-cover{width:min(100%, 390px);filter:drop-shadow(0 28px 34px rgba(33,78,59,.24));transform:rotate(1.2deg);border-radius:var(--lp-r-img)}
.lp-archetype-digital-product .lp-problem--letter{background:var(--lp-surface)}
.lp-archetype-digital-product .lp-problem-list{display:grid;gap:24px;border:0;max-width:760px}
.lp-archetype-digital-product .lp-problem-list li{display:block;border:0;padding:0}
.lp-archetype-digital-product .lp-problem-index{display:none}
.lp-archetype-digital-product .lp-problem-list h3{font-family:var(--lp-display);font-weight:400;font-size:1.5rem;letter-spacing:-.01em;margin-bottom:7px;color:var(--lp-primary)}
.lp-archetype-digital-product .lp-problem-list p{font-size:1rem;line-height:1.7;color:var(--lp-muted)}
.lp-archetype-digital-product .lp-section-intro,.lp-archetype-digital-product .lp-body{line-height:1.75}
.lp-archetype-digital-product .lp-comparison{background:var(--lp-surface-alt)}
.lp-archetype-digital-product .lp-compare{max-width:900px}
.lp-archetype-digital-product .lp-compare-row span{padding:18px 22px;font-size:.96rem}
.lp-archetype-digital-product .lp-compare-row span:last-child{font-family:var(--lp-display);font-weight:400;font-size:1.15rem;color:var(--lp-primary)}
.lp-archetype-digital-product .lp-curriculum-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:clamp(32px,5vw,72px);align-items:start}
.lp-archetype-digital-product .lp-modules{border-top:1px solid var(--lp-border)}
.lp-archetype-digital-product .lp-module{border-bottom:1px solid var(--lp-border)}
.lp-archetype-digital-product .lp-module summary{list-style:none;display:grid;grid-template-columns:54px 1fr;gap:6px 16px;padding:20px 0;cursor:pointer;align-items:baseline}
.lp-archetype-digital-product .lp-module summary::-webkit-details-marker{display:none}
.lp-archetype-digital-product .lp-module-num{font-family:var(--lp-display);font-size:1.5rem;color:var(--lp-accent);line-height:1;grid-row:span 2}
.lp-archetype-digital-product .lp-module-name{font-family:var(--lp-heading);font-size:1.12rem;font-weight:700;letter-spacing:-.015em;display:flex;justify-content:space-between;gap:14px;align-items:center}
.lp-archetype-digital-product .lp-module-name::after{content:"+";font-weight:300;font-size:1.3rem;flex-shrink:0;transition:transform .2s ease}
.lp-archetype-digital-product .lp-module[open] .lp-module-name::after{transform:rotate(45deg)}
.lp-archetype-digital-product .lp-module-summary{font-size:.88rem;color:var(--lp-muted);line-height:1.5;grid-column:2}
.lp-archetype-digital-product .lp-module-body{padding:0 0 22px 70px}
.lp-archetype-digital-product .lp-module-body .lp-check-list{margin-top:0;font-size:.9rem;gap:8px}
.lp-archetype-digital-product .lp-curriculum-visual{position:sticky;top:calc(var(--lp-header-h) + 28px)}
.lp-archetype-digital-product .lp-curriculum-visual img{width:100%;border:1px solid var(--lp-border);border-radius:var(--lp-r-img)}
.lp-archetype-digital-product .lp-who-grid{max-width:960px}
.lp-archetype-digital-product .lp-who-col h3{font-family:var(--lp-display);font-weight:400;font-size:1.5rem}
.lp-archetype-digital-product .lp-pricing--single-offer{background:var(--lp-surface-alt)}
.lp-archetype-digital-product .lp-offer-card{max-width:760px;margin-inline:auto;background:var(--lp-surface);border:1px solid var(--lp-ink);border-radius:var(--lp-r-card);padding:clamp(26px,4vw,46px);box-shadow:8px 8px 0 var(--lp-primary)}
.lp-archetype-digital-product .lp-offer-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:18px;align-items:baseline;border-bottom:1px solid var(--lp-border);padding-bottom:22px}
.lp-archetype-digital-product .lp-offer-head h3{font-family:var(--lp-display);font-weight:400;font-size:1.8rem;line-height:1.1}
.lp-archetype-digital-product .lp-offer-price{display:flex;flex-direction:column;text-align:right}
.lp-archetype-digital-product .lp-offer-price strong{font-family:var(--lp-heading);font-size:2.4rem;letter-spacing:-.04em;line-height:1}
.lp-archetype-digital-product .lp-offer-price span{font-size:.74rem;color:var(--lp-muted);margin-top:3px}
.lp-archetype-digital-product .lp-offer-card .lp-check-list{margin-bottom:24px}
.lp-archetype-digital-product .lp-guarantee{font-size:.84rem;color:var(--lp-muted);line-height:1.55;margin-bottom:22px;border-left:3px solid var(--lp-accent);padding-left:14px}
.lp-archetype-digital-product .lp-faq-grid{grid-template-columns:1fr}
.lp-archetype-digital-product .lp-faq-head{position:static;max-width:660px;margin-bottom:34px}
.lp-archetype-digital-product .lp-cta--letter-band{background:var(--lp-primary);color:#FFFDF8;padding-block:clamp(66px,8vw,104px)}
.lp-archetype-digital-product .lp-cta--letter-band .lp-eyebrow{color:rgba(255,253,248,.7)}
.lp-archetype-digital-product .lp-cta--letter-band .lp-h2{font-family:var(--lp-display);font-weight:400;color:#FFFDF8;max-width:860px}
.lp-archetype-digital-product .lp-cta--letter-band .lp-btn--primary{background:var(--lp-accent);color:#FFFDF8;border-color:var(--lp-accent)}
.lp-archetype-digital-product .lp-cta--letter-band .lp-btn--ghost{color:#FFFDF8;border-color:rgba(255,253,248,.45)}
.lp-archetype-digital-product .lp-logo--footer{height:34px}
` : "";

  const threeD = doc.archetype === "three-d" ? `
.lp-archetype-three-d{background:var(--lp-bg);color:var(--lp-ink)}
.lp-archetype-three-d .lp-header{background:color-mix(in srgb, var(--lp-bg) 88%, transparent);border-bottom-color:var(--lp-border)}
.lp-archetype-three-d .lp-logo{height:36px}
.lp-archetype-three-d .lp-btn{border-radius:999px;text-transform:none;letter-spacing:0;font-size:.84rem;font-weight:600}
.lp-archetype-three-d .lp-btn--primary{background:var(--lp-primary);color:var(--lp-on-primary);border-color:var(--lp-primary)}
.lp-archetype-three-d .lp-btn--ghost{color:var(--lp-ink);border-color:color-mix(in srgb, var(--lp-ink) 28%, transparent)}
.lp-archetype-three-d .lp-hero{padding-block:clamp(28px,4vw,48px) clamp(44px,5vw,72px);overflow:hidden}
.lp-archetype-three-d .lp-hero-three-grid{display:grid;grid-template-columns:.94fr 1.06fr;gap:clamp(24px,4vw,56px);align-items:center}
.lp-archetype-three-d .lp-hero .lp-h1{font-family:var(--lp-heading);font-weight:800;font-size:clamp(2.9rem,5.4vw,5.1rem);line-height:.98;letter-spacing:-.045em}
.lp-archetype-three-d .lp-hero-points{display:flex;flex-wrap:wrap;gap:8px 16px;margin-top:26px;font-size:.78rem;color:var(--lp-muted)}
.lp-archetype-three-d .lp-hero-points li{border:1px solid var(--lp-border);padding:6px 12px;border-radius:999px}
.lp-archetype-three-d .lp-finishes{display:flex;flex-wrap:wrap;gap:10px;margin-top:26px}
.lp-archetype-three-d .lp-finish{display:inline-flex;align-items:center;gap:8px;padding:8px 14px 8px 9px;border:1px solid var(--lp-border);border-radius:999px;font-size:.78rem;font-weight:600;color:var(--lp-muted);transition:border-color .18s ease, color .18s ease, background-color .18s ease}
.lp-archetype-three-d .lp-finish:hover{border-color:var(--lp-ink);color:var(--lp-ink)}
.lp-archetype-three-d .lp-finish.is-active{border-color:var(--lp-primary);color:var(--lp-ink);background:color-mix(in srgb, var(--lp-primary) 12%, transparent)}
.lp-archetype-three-d .lp-finish-dot{width:18px;height:18px;border-radius:50%;border:1px solid color-mix(in srgb, var(--lp-ink) 30%, transparent);display:inline-block}
.lp-archetype-three-d .lp-three-price{margin-top:22px;display:flex;flex-direction:column;gap:2px;font-size:.82rem;color:var(--lp-muted)}
.lp-archetype-three-d .lp-three-price strong{font-size:1.1rem;color:var(--lp-ink)}
.lp-archetype-three-d .lp-hero-three-stage-wrap{min-width:0}
.lp-archetype-three-d .lp-three-stage{position:relative;aspect-ratio:1 / 1.02;min-height:380px;max-height:680px;border:1px solid var(--lp-border);background:radial-gradient(circle at 50% 42%, color-mix(in srgb, var(--lp-primary) 16%, var(--lp-surface)) 0%, var(--lp-bg) 68%);overflow:hidden;border-radius:var(--lp-r-img)}
.lp-archetype-three-d .lp-three-stage canvas{position:absolute;inset:0;width:100% !important;height:100% !important;cursor:grab;touch-action:none;z-index:2}
.lp-archetype-three-d .lp-three-stage canvas:active{cursor:grabbing}
.lp-archetype-three-d .lp-three-fallback{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:22px;z-index:1}
.lp-archetype-three-d .lp-three-stage.has-canvas .lp-three-fallback{opacity:0;visibility:hidden}
.lp-archetype-three-d .lp-three-loading{position:absolute;left:16px;bottom:14px;z-index:3;font-size:.68rem;letter-spacing:.1em;text-transform:uppercase;color:var(--lp-muted);font-weight:700}
.lp-archetype-three-d .lp-three-stage.has-canvas .lp-three-loading{display:none}
.lp-archetype-three-d .lp-three-caption{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 20px;margin-top:12px;font-size:.72rem;letter-spacing:.04em;color:var(--lp-muted);text-transform:uppercase}
.lp-archetype-three-d .lp-value-strip-list{grid-template-columns:repeat(3,1fr);margin-top:12px}
.lp-archetype-three-d .lp-value-strip-list li{flex-direction:column;gap:8px;padding:26px 24px 26px 0}
.lp-archetype-three-d .lp-value-strip-list li + li{padding-left:24px}
.lp-archetype-three-d .lp-strip-num{display:none}
.lp-archetype-three-d .lp-value-strip-list strong{font-size:1.08rem;font-weight:700}
.lp-archetype-three-d .lp-value-strip-list p{font-size:.9rem}
.lp-archetype-three-d .lp-showcase-grid{display:grid;grid-template-columns:1.02fr .98fr;gap:clamp(32px,6vw,84px);align-items:center}
.lp-archetype-three-d .lp-showcase-media img{width:100%;border:1px solid var(--lp-border);border-radius:var(--lp-r-img)}
.lp-archetype-three-d .lp-points{display:grid;gap:0;margin-top:26px;border-top:1px solid var(--lp-border)}
.lp-archetype-three-d .lp-points div{padding:17px 0;border-bottom:1px solid var(--lp-border);display:grid;grid-template-columns:180px 1fr;gap:20px}
.lp-archetype-three-d .lp-points dt{font-weight:600;font-size:.92rem}
.lp-archetype-three-d .lp-points dd{font-size:.88rem;color:var(--lp-muted);line-height:1.55}
.lp-archetype-three-d .lp-specs-table{grid-template-columns:repeat(2,1fr);border-top:1px solid var(--lp-border)}
.lp-archetype-three-d .lp-specs-table > div{display:flex;justify-content:space-between;gap:24px;align-items:baseline;padding:18px 0;border-bottom:1px solid var(--lp-border)}
.lp-archetype-three-d .lp-specs-table > div:nth-child(odd){padding-right:32px;border-right:1px solid var(--lp-border)}
.lp-archetype-three-d .lp-specs-table > div:nth-child(even){padding-left:32px}
.lp-archetype-three-d .lp-specs-table dt{margin-bottom:0;font-size:.74rem}
.lp-archetype-three-d .lp-specs-table dd{font-family:var(--lp-heading);font-size:.98rem;font-weight:600;letter-spacing:-.01em;text-align:right}
.lp-archetype-three-d .lp-feature-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:0;border-top:1px solid var(--lp-border)}
.lp-archetype-three-d .lp-feature{padding:26px 24px 28px 0;border-bottom:1px solid var(--lp-border);display:flex;flex-direction:column;min-height:220px}
.lp-archetype-three-d .lp-feature + .lp-feature{padding-left:24px;border-left:1px solid var(--lp-border)}
.lp-archetype-three-d .lp-feature--wide{grid-column:span 2}
.lp-archetype-three-d .lp-feature-meta{margin-bottom:auto;padding-bottom:24px}
.lp-archetype-three-d .lp-feature-tag{font-size:.66rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--lp-primary)}
.lp-archetype-three-d .lp-feature-num{display:none}
.lp-archetype-three-d .lp-feature h3{font-family:var(--lp-heading);font-size:1.08rem;font-weight:700;letter-spacing:-.015em;margin-bottom:8px}
.lp-archetype-three-d .lp-feature p{font-size:.88rem;color:var(--lp-muted);line-height:1.6}
.lp-archetype-three-d .lp-compare-row span:last-child{color:var(--lp-primary)}
.lp-archetype-three-d .lp-form-section-grid{background:var(--lp-surface);border:1px solid var(--lp-border);border-radius:var(--lp-r-img);padding-block:clamp(28px,4vw,54px);padding-inline:clamp(22px,3vw,44px);max-width:calc(var(--lp-maxw) - 2*var(--lp-pad));margin-inline:auto}
.lp-archetype-three-d .lp-form-card{background:var(--lp-bg);border-color:var(--lp-border)}
.lp-archetype-three-d .lp-form-section-grid .lp-body{color:var(--lp-muted)}
.lp-archetype-three-d .lp-faq-grid{grid-template-columns:1fr}
.lp-archetype-three-d .lp-faq-head{position:static;max-width:640px;margin-bottom:34px}
.lp-archetype-three-d .lp-cta--gallery-band{background:var(--lp-surface-alt);color:#0C0D0D;padding-block:clamp(64px,8vw,100px)}
.lp-archetype-three-d .lp-cta--gallery-band .lp-eyebrow{color:#5D5B55}
.lp-archetype-three-d .lp-cta--gallery-band .lp-h2{color:#0C0D0D;font-weight:800;letter-spacing:-.04em;max-width:820px}
.lp-archetype-three-d .lp-cta--gallery-band .lp-btn--primary{background:#0C0D0D;color:var(--lp-primary);border-color:#0C0D0D}
.lp-archetype-three-d .lp-cta--gallery-band .lp-btn--ghost{color:#0C0D0D;border-color:rgba(12,13,13,.35)}
.lp-archetype-three-d .lp-logo--footer{height:34px}
` : "";

  const responsive = `
@media (max-width: 1020px){
  .lp-hero-grid,.lp-hero-booking-grid,.lp-hero-letter-grid,.lp-hero-three-grid,.lp-tabpanel,.lp-showcase-grid,.lp-faq-grid,.lp-contact-grid,.lp-cta-form-grid,.lp-form-section-grid,.lp-curriculum-grid,.lp-calculator-card,.lp-hero-cinema-content{grid-template-columns:1fr !important}
  .lp-hero-brutal-grid{grid-template-columns:1fr !important}
  .lp-hero-brutal-bottom{grid-template-columns:1fr !important}
  .lp-archetype-saas .lp-plans{grid-template-columns:1fr}
  .lp-archetype-launch .lp-process .lp-steps,.lp-archetype-agency .lp-process .lp-steps{grid-template-columns:repeat(2,1fr) !important}
  .lp-archetype-restaurant .lp-menu-panel{grid-template-columns:1fr}
  .lp-archetype-restaurant .lp-process .lp-steps{grid-template-columns:1fr}
  .lp-archetype-three-d .lp-feature-grid{grid-template-columns:repeat(2,1fr) !important}
  .lp-archetype-three-d .lp-specs-table{grid-template-columns:1fr !important}
  .lp-archetype-three-d .lp-specs-table > div:nth-child(odd),.lp-archetype-three-d .lp-specs-table > div:nth-child(even){padding-left:0;padding-right:0;border-right:0}
  .lp-archetype-three-d .lp-specs-table > div{min-width:0}
  .lp-archetype-three-d .lp-specs-table dd{overflow-wrap:anywhere}
  .lp-archetype-lead-capture .lp-process .lp-steps{grid-template-columns:1fr !important}
  .lp-archetype-lead-capture .lp-feature-grid{grid-template-columns:1fr !important}
  .lp-archetype-lead-capture .lp-feature:nth-child(even){padding-left:0;border-left:0}
  .lp-archetype-agency .lp-hero-brutal-visual{max-width:560px}
  .lp-archetype-saas .lp-feature-grid{grid-template-columns:repeat(2,1fr)}
  .lp-archetype-saas .lp-feature--wide,.lp-archetype-saas .lp-feature-grid .lp-feature:nth-child(1),.lp-archetype-saas .lp-feature-grid .lp-feature:nth-child(4){grid-column:span 2}
  .lp-archetype-saas .lp-feature{grid-column:span 1}
  .lp-about-grid,.lp-contact-grid{grid-template-columns:1fr !important}
  .lp-footer-grid{grid-template-columns:1fr 1fr}
  .lp-value-strip-list{grid-template-columns:repeat(2,1fr)}
  .lp-value-strip-list li:nth-child(2){border-right:0}
  .lp-value-strip-list li:nth-child(3),.lp-value-strip-list li:nth-child(4){border-top:1px solid var(--lp-border)}
  .lp-specs-table{grid-template-columns:repeat(2,1fr) !important}
  .lp-archetype-launch .lp-hero-bg{object-position:58% 30%;opacity:.55}
  .lp-archetype-digital-product .lp-curriculum-visual{position:static;order:-1}
}
@media (max-width: 760px){
  :root{--lp-header-h:64px}
  .lp-nav{position:absolute;top:calc(100% + 0px);left:0;right:0;background:var(--lp-bg);border-bottom:1px solid var(--lp-border);flex-direction:column;align-items:stretch;padding:14px var(--lp-pad) 20px;gap:2px;display:none}
  .lp-nav.is-open{display:flex}
  .lp-header-inner{position:relative}
  .lp-nav > a:not(.lp-btn){padding:12px 0;border-bottom:1px solid color-mix(in srgb, var(--lp-border) 60%, transparent);font-size:.95rem}
  .lp-nav-cta{margin-top:10px;width:100%}
  .lp-nav-toggle{display:inline-flex}
  .lp-h1{font-size:clamp(2.3rem, 10vw, 3.4rem) !important}
  .lp-archetype-restaurant .lp-hero .lp-h1{font-size:clamp(3rem, 16vw, 4.6rem) !important}
  .lp-archetype-launch .lp-hero .lp-h1{font-size:clamp(3.4rem, 18vw, 5.8rem) !important}
  .lp-archetype-agency .lp-hero .lp-h1{font-size:clamp(3.4rem, 18vw, 6rem) !important}
  .lp-archetype-agency .lp-statement-text{font-size:clamp(2.4rem, 12vw, 4rem)}
  .lp-h2{font-size:clamp(1.75rem, 8vw, 2.5rem)}
  .lp-mock-body{grid-template-columns:1fr}
  .lp-mock-side{display:none}
  .lp-mock-kpis{grid-template-columns:1fr}
  .lp-value-strip-list{grid-template-columns:1fr !important}
  .lp-value-strip-list li{border-right:0 !important;border-top:1px solid var(--lp-border);padding-left:0 !important}
  .lp-value-strip-list li:first-child{border-top:0}
  .lp-faq-head{position:static !important}
  .lp-contact-grid,.lp-showcase-grid,.lp-who-grid,.lp-cta-form-grid,.lp-form-section-grid,.lp-hero-booking-grid{grid-template-columns:1fr !important}
  .lp-problem-list li{grid-template-columns:44px 1fr;gap:12px;padding:22px 0}
  .lp-process .lp-steps li{grid-template-columns:1fr;gap:8px}
  .lp-archetype-launch .lp-process .lp-steps,.lp-archetype-agency .lp-process .lp-steps{grid-template-columns:1fr !important}
  .lp-archetype-launch .lp-process .lp-steps li,.lp-archetype-agency .lp-process .lp-steps li{border-right:0;padding:18px 0 !important;border-bottom:1px solid var(--lp-border)}
  .lp-archetype-restaurant .lp-seal{display:none}
  .lp-archetype-restaurant .lp-hero-bleed-content{display:block}
  .lp-work-grid{grid-template-columns:1fr !important}
  .lp-work--lead{grid-row:auto !important}
  .lp-compare-row{grid-template-columns:1fr}
  .lp-compare-row span:first-child{border-right:0;border-bottom:1px solid var(--lp-border);padding-bottom:12px}
  .lp-compare-row span{padding:16px 0}
  .lp-compare-head{display:none}
  .lp-specs-table{grid-template-columns:1fr !important}
  .lp-archetype-three-d .lp-specs-table > div:nth-child(odd){border-right:0;padding-right:0}
  .lp-archetype-three-d .lp-specs-table > div:nth-child(even){padding-left:0}
  .lp-archetype-three-d .lp-feature-grid{grid-template-columns:1fr !important}
  .lp-archetype-three-d .lp-feature{padding:22px 0 !important;border-left:0 !important;min-height:0}
  .lp-feature--wide{grid-column:auto !important}
  .lp-archetype-saas .lp-feature-grid{grid-template-columns:1fr !important}
  .lp-archetype-saas .lp-feature,.lp-archetype-saas .lp-feature--wide,.lp-archetype-saas .lp-feature-grid .lp-feature:nth-child(1),.lp-archetype-saas .lp-feature-grid .lp-feature:nth-child(4){grid-column:auto !important}
  .lp-archetype-saas .lp-feature{min-height:0;padding:22px 20px}
  .lp-archetype-saas .lp-tabpanel{grid-template-columns:1fr}
  .lp-archetype-agency .lp-index-rows li{grid-template-columns:44px 1fr;gap:12px}
  .lp-archetype-agency .lp-index-tag{grid-column:2;justify-self:start}
  .lp-archetype-agency .lp-form-section-grid{padding-inline:20px}
  .lp-archetype-lead-capture .lp-process .lp-steps li{grid-template-columns:48px 1fr}
  .lp-footer-grid{grid-template-columns:1fr;gap:28px}
  .lp-hero-meta{grid-template-columns:1fr !important;border-top:1px solid var(--lp-border)}
  .lp-hero-meta div{padding:14px 0;border-bottom:1px solid var(--lp-border)}
  .lp-points div{grid-template-columns:1fr !important;gap:4px}
  .lp-letter-meta div{border-right:0;padding-right:0;margin-right:0}
  .lp-offer-head{flex-direction:column;align-items:flex-start}
  .lp-offer-price{text-align:left}
  .lp-cta-band{text-align:left}
  .lp-btn{min-height:48px;width:100%;white-space:normal;text-align:center}
  .lp-actions{flex-direction:column;align-items:stretch}
  .lp-actions .lp-btn{width:100%}
  .lp-nav-cta{width:100%}
  .lp-sticky-cta{display:flex;position:fixed;left:10px;right:10px;bottom:10px;z-index:950;align-items:center;gap:8px;background:var(--lp-ink);color:var(--lp-bg);padding:8px 8px 8px 14px;border-radius:999px;box-shadow:0 20px 40px -16px rgba(0,0,0,.55);transform:translateY(140%);transition:transform .28s ease}
  .lp-sticky-cta.is-visible{transform:none}
  .lp-sticky-brand{font-size:.76rem;font-weight:700;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .lp-sticky-wa{font-size:.74rem;font-weight:700;text-decoration:none;color:var(--lp-bg);padding:8px 10px;border:1px solid color-mix(in srgb, var(--lp-bg) 35%, transparent);border-radius:999px;white-space:nowrap}
  .lp-sticky-cta .lp-btn{min-height:38px;padding:9px 14px;font-size:.78rem;width:auto;border-radius:999px;background:var(--lp-primary);color:var(--lp-on-primary)}
  .lp-footer{padding-bottom:88px}
  .lp-marquee-track span{font-size:1.1rem}
  .lp-archetype-agency .lp-hero-brutal-bottom{grid-template-columns:1fr}
}
@media (max-width: 420px){
  .lp-wrap{padding-inline:16px}
  .lp-hero .lp-btn{width:100%}
  .lp-form-card{padding:18px}
  .lp-sticky-brand{display:none}
}
`;

  return `${base}\n${textureCss}\n${saas}\n${restaurant}\n${launch}\n${lead}\n${agency}\n${digital}\n${threeD}\n${responsive}`;
}

// ---------------------------------------------------------------------------
// Runtime JS (vanilla, dependency-free, CSP-friendly, progressive enhancement)
// ---------------------------------------------------------------------------

export function renderLandingJs(docInput: LandingDocument, options: LandingRenderOptions = {}): string {
  const doc = normalizeLandingDocument(docInput, docInput);
  const ui = landingUiStrings(doc.language);
  const config = {
    schema: LANDING_SCHEMA,
    archetype: doc.archetype,
    language: doc.language,
    preview: options.preview === true,
    animations: doc.settings.animations !== false,
    parallax: doc.settings.parallax === true,
    siteId: options.publicSiteId ?? "",
    leadEndpoint: options.leadEndpoint ?? doc.integrations.leadEndpoint ?? "",
    eventsEndpoint: options.eventsEndpoint ?? doc.integrations.eventsEndpoint ?? "",
    whatsappNumber: doc.integrations.whatsappNumber ?? "",
    checkoutUrl: doc.integrations.checkoutUrl ?? "",
    analytics: { ga4: doc.integrations.ga4MeasurementId ?? null, metaPixel: doc.integrations.metaPixelId ?? null },
    abTests: doc.abTests.map((t) => ({
      id: t.id,
      metric: t.metric,
      status: t.status,
      variants: t.variants.map((v) => ({ id: v.id, name: v.name, weight: v.weight, changes: v.changes })),
    })),
    scene3d: doc.scene3d ?? null,
    ui,
  };
  const js = `
(function () {
  "use strict";
  var CONFIG = ${safeJsonForScript(config)};
  var UI = CONFIG.ui || {};
  var docEl = document.documentElement;
  var body = document.body;
  var prefersReduced = false;
  try { prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }
  function readStore(key) { try { return window.localStorage.getItem(key); } catch (e) { return null; } }
  function writeStore(key, val) { try { window.localStorage.setItem(key, val); } catch (e) {} }
  function readSession(key) { try { return window.sessionStorage.getItem(key); } catch (e) { return null; } }
  function writeSession(key, val) { try { window.sessionStorage.setItem(key, val); } catch (e) {} }

  // --- UTM & campaign attribution (first + last touch) ---
  var UTM_KEYS = ["utm_source","utm_medium","utm_campaign","utm_term","utm_content","utm_id","gclid","fbclid","msclkid"];
  var params = {};
  try { params = Object.fromEntries(new URLSearchParams(window.location.search).entries()); } catch (e) {}
  var utms = {};
  UTM_KEYS.forEach(function (k) { if (params[k]) utms[k] = String(params[k]).slice(0, 180); });
  var storedTouch = null;
  try { storedTouch = JSON.parse(readStore("squadia_landing_attribution") || "null"); } catch (e) {}
  if (!storedTouch) storedTouch = {};
  if (Object.keys(utms).length > 0) {
    storedTouch.last = { utms: utms, at: new Date().toISOString(), referrer: document.referrer || "" };
    if (!storedTouch.first) storedTouch.first = storedTouch.last;
    writeStore("squadia_landing_attribution", JSON.stringify(storedTouch));
  }
  var firstTouch = (storedTouch && storedTouch.first && storedTouch.first.utms) || {};
  var lastTouch = (storedTouch && storedTouch.last && storedTouch.last.utms) || {};
  function attribution() {
    return {
      utm_source: lastTouch.utm_source || firstTouch.utm_source || "",
      utm_medium: lastTouch.utm_medium || firstTouch.utm_medium || "",
      utm_campaign: lastTouch.utm_campaign || firstTouch.utm_campaign || "",
      utm_term: lastTouch.utm_term || firstTouch.utm_term || "",
      utm_content: lastTouch.utm_content || firstTouch.utm_content || "",
      gclid: lastTouch.gclid || firstTouch.gclid || "",
      fbclid: lastTouch.fbclid || firstTouch.fbclid || "",
      referrer: document.referrer || "",
      landing_path: window.location.pathname,
    };
  }

  // --- A/B test assignment + minimal variant patches ---
  var visitorId = readStore("squadia_landing_visitor") || "";
  if (!visitorId) { visitorId = "v-" + Math.random().toString(36).slice(2) + Date.now().toString(36); writeStore("squadia_landing_visitor", visitorId); }
  var activeTest = null;
  var activeVariant = "a";
  (function assignAb() {
    var tests = (CONFIG.abTests || []).filter(function (t) { return t.status === "running" && t.variants && t.variants.length >= 2; });
    if (tests.length === 0) return;
    activeTest = tests[0];
    var forced = params.variant || params.v;
    if (forced) {
      var match = activeTest.variants.filter(function (v) { return v.id === String(forced).toLowerCase(); })[0];
      if (match) { activeVariant = match.id; }
    }
    if (!forced) {
      var stored = readStore("squadia_landing_ab_" + activeTest.id);
      if (stored && activeTest.variants.some(function (v) { return v.id === stored; })) activeVariant = stored;
      else {
        var total = activeTest.variants.reduce(function (a, v) { return a + (Number(v.weight) || 0); }, 0) || activeTest.variants.length;
        var hash = 0;
        var seed = visitorId + ":" + activeTest.id;
        for (var i = 0; i < seed.length; i++) hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
        var pick = Math.abs(hash) % total;
        var acc = 0;
        for (var j = 0; j < activeTest.variants.length; j++) {
          acc += Number(activeTest.variants[j].weight) || 1;
          if (pick < acc) { activeVariant = activeTest.variants[j].id; break; }
        }
        writeStore("squadia_landing_ab_" + activeTest.id, activeVariant);
      }
    }
    docEl.setAttribute("data-variant", activeVariant);
    docEl.setAttribute("data-ab-test", activeTest.id);
  })();

  function applyVariantChanges() {
    if (!activeTest) return;
    var variant = activeTest.variants.filter(function (v) { return v.id === activeVariant; })[0];
    if (!variant || activeVariant === "a") return;
    (variant.changes || []).forEach(function (entry) {
      var op = entry && entry.op ? entry.op : entry;
      if (!op) return;
      var type = String(op.type || "").toLowerCase();
      if (type === "update_section" || type === "set_section_prop") {
        var sid = op.sectionId || op.id;
        var host = document.querySelector('[data-section-id="' + String(sid).replace(/"/g, "") + '"]');
        if (!host) return;
        var patch = op.patch || {};
        var props = patch.props || {};
        if (type === "set_section_prop" && op.field) { props = {}; props[op.field] = op.value; }
        Object.keys(props).forEach(function (key) {
          var nodes = $$('[data-lp-field="' + key + '"]', host);
          if (nodes.length === 0) {
            var m = host.querySelector('[data-lp-cta-label]');
            if (m && (key === "primaryCta" || key === "cta")) m.textContent = String(props[key]);
            return;
          }
          nodes.forEach(function (node) {
            var text = String(props[key]);
            node.textContent = "";
            String(text).split("\\n").forEach(function (part, idx) {
              if (idx > 0) node.appendChild(document.createElement("br"));
              node.appendChild(document.createTextNode(part));
            });
          });
        });
      } else if (type === "set_cta") {
        var text = op.text || op.primaryCta;
        if (text) $$('[data-lp-cta-label]').forEach(function (n) { n.textContent = String(text); });
      } else if (type === "set_theme") {
        var pal = op.palette || {};
        var map = { primary: "--lp-primary", accent: "--lp-accent", background: "--lp-bg", surface: "--lp-surface", ink: "--lp-ink" };
        Object.keys(pal).forEach(function (k) { if (map[k] && /^#[0-9a-fA-F]{3,8}$/.test(pal[k])) docEl.style.setProperty(map[k], pal[k]); });
      }
    });
  }
  applyVariantChanges();

  // --- analytics events (first-party, no PII) ---
  window.dataLayer = window.dataLayer || [];
  function trackEvent(name, payload) {
    var body = Object.assign({
      event: name,
      site: CONFIG.siteId || "",
      page: window.location.pathname,
      variant: activeTest ? activeTest.id + ":" + activeVariant : null,
      visitor: visitorId,
      timestamp: new Date().toISOString(),
    }, payload || {});
    try { window.dataLayer.push(body); } catch (e) {}
    if (CONFIG.preview) return;
    if (!CONFIG.eventsEndpoint) return;
    try {
      var data = JSON.stringify(body);
      if (navigator.sendBeacon) {
        var blob = new Blob([data], { type: "application/json" });
        if (navigator.sendBeacon(CONFIG.eventsEndpoint, blob)) return;
      }
      fetch(CONFIG.eventsEndpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: data, keepalive: true }).catch(function () {});
    } catch (e) {}
  }
  trackEvent("page_view", { referrer: document.referrer || null, attribution: attribution() });

  // --- reveal on scroll + header state + sticky CTA ---
  if (CONFIG.animations && !prefersReduced) docEl.classList.add("lp-anim");
  var revealEls = $$(".lp-reveal");
  if ("IntersectionObserver" in window && revealEls.length > 0 && docEl.classList.contains("lp-anim")) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add("is-visible"); io.unobserve(entry.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("is-visible"); });
  }
  var header = $("[data-landing-header]");
  var sticky = $("[data-sticky-cta]");
  var lastScrollY = 0;
  var ticking = false;
  function onScrollFrame() {
    ticking = false;
    var y = window.scrollY || window.pageYOffset || 0;
    if (header) header.classList.toggle("is-scrolled", y > 12);
    if (sticky) {
      var show = y > 520 && (document.documentElement.scrollHeight - (y + window.innerHeight)) > 260;
      sticky.classList.toggle("is-visible", show);
      sticky.setAttribute("aria-hidden", show ? "false" : "true");
      if (show) sticky.removeAttribute("inert");
      else sticky.setAttribute("inert", "");
    }
    if (CONFIG.parallax && !prefersReduced) {
      $$("[data-parallax]").forEach(function (el) {
        var rect = el.getBoundingClientRect();
        if (rect.bottom < -200 || rect.top > window.innerHeight + 200) return;
        var speed = parseFloat(el.getAttribute("data-parallax") || "0.08") || 0.08;
        var offset = (rect.top + rect.height / 2 - window.innerHeight / 2) * -speed;
        el.style.transform = "translate3d(0," + offset.toFixed(2) + "px,0)";
      });
    }
    lastScrollY = y;
  }
  function requestScroll() { if (!ticking) { ticking = true; window.requestAnimationFrame(onScrollFrame); } }
  window.addEventListener("scroll", requestScroll, { passive: true });
  window.addEventListener("resize", requestScroll);
  onScrollFrame();

  // --- mobile navigation ---
  var navToggle = $("[data-nav-toggle]");
  var nav = $("[data-nav]");
  function setNav(open) {
    if (!navToggle || !nav) return;
    nav.classList.toggle("is-open", open);
    navToggle.setAttribute("aria-expanded", open ? "true" : "false");
    navToggle.setAttribute("aria-label", open ? UI.closeMenu : UI.openMenu);
  }
  on(navToggle, "click", function () { setNav(!nav.classList.contains("is-open")); });
  if (nav) $$("a", nav).forEach(function (a) { on(a, "click", function () { setNav(false); }); });
  on(document, "keydown", function (ev) { if (ev.key === "Escape") setNav(false); });

  // --- CTA / WhatsApp click tracking ---
  on(document, "click", function (ev) {
    var target = ev.target && ev.target.closest ? ev.target.closest("a[data-lp-cta],a[data-whatsapp],button[data-lp-cta]") : null;
    if (!target) return;
    var label = (target.textContent || "").trim().slice(0, 120);
    var href = target.getAttribute("href") || "";
    if (target.hasAttribute("data-whatsapp") || /wa\\.me/.test(href)) trackEvent("whatsapp_click", { label: label, source: target.getAttribute("data-lp-cta") || "link" });
    else trackEvent("cta_click", { label: label, role: target.getAttribute("data-lp-cta") || "cta", href: href.slice(0, 300) });
  });

  // --- tabs (product demo) ---
  $$("[data-tabs]").forEach(function (root) {
    var buttons = $$("[data-tab-button]", root);
    var panels = $$("[data-tab-panel]", root);
    buttons.forEach(function (btn, idx) {
      on(btn, "click", function () {
        buttons.forEach(function (b, i) { b.classList.toggle("is-active", i === idx); b.setAttribute("aria-selected", i === idx ? "true" : "false"); });
        panels.forEach(function (p, i) { if (i === idx) p.removeAttribute("hidden"); else p.setAttribute("hidden", ""); });
        trackEvent("tab_click", { tab: (btn.textContent || "").trim().slice(0, 60) });
      });
      on(btn, "keydown", function (ev) {
        if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft") return;
        ev.preventDefault();
        var next = (idx + (ev.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
        buttons[next].focus(); buttons[next].click();
      });
    });
  });

  // --- menu category filters ---
  $$("[data-menu]").forEach(function (root) {
    var buttons = $$("[data-menu-button]", root);
    var panels = $$("[data-menu-panel]", root);
    buttons.forEach(function (btn) {
      on(btn, "click", function () {
        var id = btn.getAttribute("data-menu-button");
        buttons.forEach(function (b) { var active = b === btn; b.classList.toggle("is-active", active); b.setAttribute("aria-selected", active ? "true" : "false"); });
        panels.forEach(function (p) { if (p.getAttribute("data-menu-panel") === id) p.removeAttribute("hidden"); else p.setAttribute("hidden", ""); });
        trackEvent("menu_filter", { category: id });
      });
    });
  });

  // --- pricing billing toggle ---
  $$("[data-billing-button]").forEach(function (btn, _i, all) {
    on(btn, "click", function () {
      var mode = btn.getAttribute("data-billing-button");
      all.forEach(function (b) { var active = b === btn; b.classList.toggle("is-active", active); b.setAttribute("aria-pressed", active ? "true" : "false"); });
      $$("[data-price-monthly]").forEach(function (el) {
        var val = mode === "annual" ? el.getAttribute("data-price-annual") : el.getAttribute("data-price-monthly");
        el.textContent = "R$ " + String(val || "0");
      });
      $$("[data-price-period]").forEach(function (el) { el.textContent = mode === "annual" ? "por ano" : (el.getAttribute("data-default-label") || "Mensal"); });
    });
  });

  // --- calculators ---
  function formatNumber(value, lang) {
    try { return new Intl.NumberFormat(lang || "pt-BR", { maximumFractionDigits: 0 }).format(value); } catch (e) { return String(Math.round(value)); }
  }
  $$("[data-calculator]").forEach(function (root) {
    function calc() {
      var vals = {};
      $$("[data-calc-input]", root).forEach(function (input) { var v = parseFloat(input.value); vals[input.getAttribute("data-calc-input")] = isFinite(v) ? v : 0; });
      function evalExpr(expr) {
        try {
          // Safe arithmetic parser (sem avaliação dinâmica de código — compatível com CSP estrita).
          var tokens = String(expr || "").match(/[A-Za-z_][A-Za-z0-9_]*|\\d+(?:\\.\\d+)?|[+\\-*/()]/g) || [];
          var pos = 0;
          function peek() { return tokens[pos]; }
          function next() { return tokens[pos++]; }
          function parseFactor() {
            var t = next();
            if (t === undefined) return 0;
            if (t === "(") { var v = parseExpr(); if (peek() === ")") next(); return v; }
            if (t === "-") return -parseFactor();
            if (t === "+") return parseFactor();
            if (/^\\d/.test(t)) return parseFloat(t) || 0;
            var val = vals[t];
            return typeof val === "number" && isFinite(val) ? val : 0;
          }
          function parseTerm() {
            var v = parseFactor();
            while (peek() === "*" || peek() === "/") { var op = next(); var r = parseFactor(); v = op === "*" ? v * r : (r === 0 ? 0 : v / r); }
            return v;
          }
          function parseExpr() {
            var v = parseTerm();
            while (peek() === "+" || peek() === "-") { var op = next(); var r = parseTerm(); v = op === "+" ? v + r : v - r; }
            return v;
          }
          var out = parseExpr();
          return isFinite(out) ? out : 0;
        } catch (e) { return 0; }
      }
      var baseExpr = root.getAttribute("data-formula") || "";
      var moneyExpr = root.getAttribute("data-money-formula") || "";
      var base = evalExpr(baseExpr);
      var money = evalExpr(moneyExpr);
      $$("[data-calc-output]", root).forEach(function (el) {
        var id = el.getAttribute("data-calc-output");
        if (/cost/i.test(id)) el.textContent = "R$ " + formatNumber(money, CONFIG.language);
        else if (/hoursYear|year/i.test(id)) el.textContent = formatNumber(base * 12, CONFIG.language) + " h";
        else el.textContent = formatNumber(base, CONFIG.language) + (id.toLowerCase().indexOf("hour") >= 0 ? " h" : "");
      });
    }
    $$("[data-calc-input]", root).forEach(function (input) { on(input, "input", calc); });
    calc();
  });

  // --- forms ---
  function validateField(input) {
    var wrap = input.closest(".lp-field, .lp-field--radio");
    var errEl = wrap ? wrap.querySelector("[data-field-error]") : null;
    var message = "";
    var value = input.type === "checkbox" ? (input.checked ? "on" : "") : String(input.value || "").trim();
    if (input.type === "radio") {
      var group = document.querySelectorAll('input[name="' + input.name + '"]');
      var checked = Array.prototype.some.call(group, function (r) { return r.checked; });
      if (input.required && !checked) message = UI.required;
    } else if (input.required && !value) message = UI.required;
    else if (input.type === "email" && value && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(value)) message = UI.invalidEmail;
    else if (input.type === "tel" && value && value.replace(/[^0-9]/g, "").length < 8) message = UI.invalidPhone;
    input.setAttribute("aria-invalid", message ? "true" : "false");
    if (errEl) errEl.textContent = message;
    return !message;
  }
  $$(".lp-form-el").forEach(function (form) {
    var formId = form.getAttribute("data-landing-form");
    var mode = form.getAttribute("data-mode") || "lead";
    var cfgEl = form.querySelector("[data-form-config]");
    var formCfg = {};
    try { formCfg = JSON.parse(cfgEl ? cfgEl.textContent : "{}"); } catch (e) {}
    var steps = $$("[data-form-step]", form);
    var current = 0;
    var nextBtn = form.querySelector("[data-form-next]");
    var backBtn = form.querySelector("[data-form-back]");
    var submitBtn = form.querySelector("[data-form-submit]");
    var progress = form.querySelector("[data-form-progress]");
    var errorBox = form.querySelector("[data-form-error]");
    var successBox = form.querySelector("[data-form-success]");
    var honeypot = form.querySelector('input[name="_gotcha"]');
    var started = false;

    // Inject hidden attribution + variant fields once.
    function hiddenField(name, value) {
      var existing = form.querySelector('input[type="hidden"][name="' + name + '"]');
      if (existing) { existing.value = value; return; }
      var input = document.createElement("input");
      input.type = "hidden"; input.name = name; input.value = value;
      form.appendChild(input);
    }
    function syncTrackingFields() {
      var attr = attribution();
      Object.keys(attr).forEach(function (k) { hiddenField(k, attr[k]); });
      hiddenField("variant", activeTest ? activeVariant : "");
      hiddenField("ab_test", activeTest ? activeTest.id : "");
      hiddenField("page", window.location.pathname);
      hiddenField("visitor_id", visitorId);
    }
    syncTrackingFields();

    function showStep(idx) {
      current = Math.max(0, Math.min(steps.length - 1, idx));
      steps.forEach(function (step, i) { if (i === current) step.removeAttribute("hidden"); else step.setAttribute("hidden", ""); });
      if (backBtn) { if (current === 0) backBtn.setAttribute("hidden", ""); else backBtn.removeAttribute("hidden"); }
      if (nextBtn) { if (current >= steps.length - 1) nextBtn.setAttribute("hidden", ""); else nextBtn.removeAttribute("hidden"); }
      if (submitBtn) { if (steps.length > 1 && current < steps.length - 1) submitBtn.setAttribute("hidden", ""); else submitBtn.removeAttribute("hidden"); }
      if (progress) progress.style.width = Math.round(((current + 1) / steps.length) * 100) + "%";
      var legend = steps[current] ? steps[current].querySelector(".lp-step-count") : null;
      if (legend) legend.textContent = (UI.stepOf || "Etapa {a} de {b}").replace("{a}", String(current + 1)).replace("{b}", String(steps.length));
    }
    function validateStep(idx) {
      var step = steps[idx];
      if (!step) return true;
      var ok = true;
      var seenRadio = {};
      $$("input, select, textarea", step).forEach(function (input) {
        if (!input.name || input.type === "hidden" || input.closest(".lp-honeypot")) return;
        if (input.type === "radio") {
          if (seenRadio[input.name]) return;
          seenRadio[input.name] = true;
          if (!validateField(input)) ok = false;
          return;
        }
        if (!validateField(input)) ok = false;
      });
      if (!ok) {
        var firstInvalid = step.querySelector('[aria-invalid="true"]');
        if (firstInvalid && firstInvalid.focus) firstInvalid.focus();
      }
      return ok;
    }
    if (steps.length > 1) showStep(0);
    else if (progress) progress.style.width = "100%";

    on(form, "input", function () {
      if (!started) { started = true; trackEvent("form_start", { form: formId, mode: mode }); }
    });
    on(nextBtn, "click", function () {
      if (!validateStep(current)) return;
      trackEvent("form_step", { form: formId, step: current + 1 });
      showStep(current + 1);
      var first = steps[current] && steps[current].querySelector("input, select, textarea");
      if (first && first.focus) first.focus();
    });
    on(backBtn, "click", function () { showStep(current - 1); });
    var lastFields = "";
    var submissionId = "";
    on(form, "submit", function (ev) {
      ev.preventDefault();
      if (errorBox) { errorBox.setAttribute("hidden", ""); errorBox.textContent = ""; }
      for (var i = 0; i < steps.length; i++) { if (!validateStep(i)) { showStep(i); return; } }
      var consent = form.querySelector('input[name="consent"]');
      if (!consent || !consent.checked) {
        if (errorBox) { errorBox.textContent = UI.consentRequired; errorBox.removeAttribute("hidden"); }
        if (consent) consent.focus();
        return;
      }
      if (honeypot && honeypot.value) return; // silently drop bots
      syncTrackingFields();
      var payload = { formId: formId, formName: form.getAttribute("data-form-name") || "", mode: mode, source: form.getAttribute("data-source") || "landing", consent: true, consentAt: new Date().toISOString(), attribution: attribution(), variant: activeTest ? activeVariant : null, abTest: activeTest ? activeTest.id : null, fields: {}, meta: { page: window.location.pathname, referrer: document.referrer || "", visitorId: visitorId, language: CONFIG.language, siteId: CONFIG.siteId || "" } };
      $$("input, select, textarea", form).forEach(function (input) {
        if (!input.name || input.name === "_gotcha" || input.name === "consent" || input.type === "hidden") return;
        if (input.type === "checkbox") { if (input.checked) payload.fields[input.name] = true; return; }
        if (input.type === "radio") { if (input.checked) payload.fields[input.name] = input.value; return; }
        payload.fields[input.name] = String(input.value || "").trim().slice(0, 2000);
      });
      if (CONFIG.siteId && window.crypto && window.crypto.randomUUID) {
        var fingerprint = JSON.stringify(payload.fields);
        if (!submissionId || fingerprint !== lastFields) submissionId = window.crypto.randomUUID();
        lastFields = fingerprint;
        payload.submissionId = submissionId;
      }
      var endpoint = formCfg.endpoint || CONFIG.leadEndpoint || "";
      var originalLabelText = submitBtn ? String(submitBtn.textContent || "").replace(/\\s*→\\s*$/, "").trim() : "";
      function restoreSubmit() { if (!submitBtn) return; submitBtn.disabled = false; submitBtn.textContent = originalLabelText || "Enviar"; var arrow = document.createElement("span"); arrow.className = "lp-btn-arrow"; arrow.setAttribute("aria-hidden", "true"); arrow.textContent = "→"; submitBtn.appendChild(arrow); }
      if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = UI.submitting; }
      function succeed() {
        submissionId = "";
        restoreSubmit();
        form.classList.add("is-submitted");
        $$(".lp-form-steps, .lp-consent, .lp-privacy, .lp-form-actions, .lp-form-progress", form).forEach(function (n) { n.setAttribute("hidden", ""); });
        if (successBox) { successBox.removeAttribute("hidden"); successBox.focus && successBox.focus(); }
        trackEvent("lead_submit", { form: formId, mode: mode, variant: activeTest ? activeVariant : null, destination: CONFIG.preview ? "preview" : "endpoint" });
        if (formCfg.redirectUrl && !CONFIG.preview) { try { window.location.assign(formCfg.redirectUrl); } catch (e) {} }
      }
      function fail(message) {
        restoreSubmit();
        if (errorBox) { errorBox.textContent = message || UI.formError; errorBox.removeAttribute("hidden"); }
        trackEvent("form_error", { form: formId });
      }
      if (CONFIG.preview || !endpoint) {
        if (CONFIG.preview) { succeed(); return; }
        // No endpoint in a standalone export: fall back to WhatsApp if configured, else explain.
        if (formCfg.whatsappNumber) {
          var msg = Object.keys(payload.fields).map(function (k) { return k + ": " + payload.fields[k]; }).join("\\n");
          var url = "https://wa.me/" + String(formCfg.whatsappNumber).replace(/[^0-9]/g, "") + "?text=" + encodeURIComponent((formCfg.whatsappMessage || "Olá! Vim pela página.") + "\\n" + msg);
          restoreSubmit();
          trackEvent("whatsapp_click", { form: formId });
          try { window.location.assign(url); } catch (e) { fail(UI.noEndpoint); }
          return;
        }
        fail(UI.noEndpoint);
        return;
      }
      var controller = window.AbortController ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 12000) : null;
      fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller ? controller.signal : undefined })
        .then(function (res) { if (timer) clearTimeout(timer); if (!res.ok) throw new Error("HTTP " + res.status); return res.json().catch(function () { return {}; }); })
        .then(function () { succeed(); })
        .catch(function () { if (timer) clearTimeout(timer); fail(); });
    });
  });

  // --- 3D interactive product stage (Three.js local runtime) ---
  function initThree() {
    var stage = document.querySelector("[data-landing-three]");
    if (!stage || !CONFIG.scene3d) return;
    var mount = window.SquadiaThree && window.SquadiaThree.mountViewport;
    if (typeof mount !== "function") {
      if (window.SquadiaThreeError) {
        stage.classList.remove("has-canvas");
        var loadingErr = stage.querySelector("[data-three-loading]");
        if (loadingErr) loadingErr.textContent = "3D indisponível neste navegador";
      }
      return;
    }
    var assets = window.__SQUADIA_LANDING_ASSETS__ || {};
    var rect = stage.getBoundingClientRect();
    var width = Math.max(280, Math.min(1400, Math.round(rect.width || 560)));
    var height = Math.max(280, Math.min(1400, Math.round(rect.height || 580)));
    mount(stage, CONFIG.scene3d, assets, { interactive: true, width: width, height: height }).then(function (controller) {
      window.__SQUADIA_LANDING_CONTROLLER__ = controller;
      stage.classList.add("has-canvas");
      var loading = stage.querySelector("[data-three-loading]");
      if (loading) loading.setAttribute("hidden", "");
      if (controller.controls) { controller.controls.enableDamping = true; controller.controls.autoRotate = !prefersReduced; controller.controls.autoRotateSpeed = 0.55; }
      // Interactive render on controls change (OrbitControls mutates the camera).
      var raf = null;
      if (controller.controls) {
        controller.controls.addEventListener("change", function () {
          if (controller.isPlaying && controller.isPlaying()) return;
          if (!raf) raf = requestAnimationFrame(function () { raf = null; try { controller.render(); } catch (e) {} });
        });
      }
      if (!prefersReduced && controller.controls) {
        var spin = function () { try { controller.controls.update(); controller.render(); } catch (e) {} requestAnimationFrame(spin); };
        requestAnimationFrame(spin);
      }
      $$("[data-finish]").forEach(function (btn) {
        on(btn, "click", function () {
          $$("[data-finish]").forEach(function (b) { b.classList.toggle("is-active", b === btn); b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
          var color = btn.getAttribute("data-color") || "#888888";
          var materialId = btn.getAttribute("data-material") || "productbody";
          var resolvedId = materialId;
          var mat = controller.getMaterial ? controller.getMaterial(materialId) : null;
          if (!mat && controller.getIds) {
            try {
              var ids = controller.getIds() || {};
              var mats = ids.materials || [];
              var wanted = String(materialId || "").toLowerCase();
              for (var mi = 0; mi < mats.length; mi++) {
                if (String(mats[mi]).toLowerCase() === wanted) { resolvedId = mats[mi]; mat = controller.getMaterial(mats[mi]); break; }
              }
              if (!mat) {
                for (var mj = 0; mj < mats.length; mj++) {
                  if (/body|shell|base/i.test(String(mats[mj]))) { resolvedId = mats[mj]; mat = controller.getMaterial(mats[mj]); break; }
                }
              }
            } catch (idsErr) {}
          }
          if (mat) {
            var patch = { color: color };
            if (btn.getAttribute("data-metalness")) patch.metalness = parseFloat(btn.getAttribute("data-metalness")) || 0;
            if (btn.getAttribute("data-roughness")) patch.roughness = parseFloat(btn.getAttribute("data-roughness")) || 0;
            if (typeof controller.setMaterial === "function") controller.setMaterial(resolvedId, patch);
            else if (mat.color && mat.color.set) {
              mat.color.set(color);
              if (typeof patch.metalness === "number") mat.metalness = patch.metalness;
              if (typeof patch.roughness === "number") mat.roughness = patch.roughness;
              mat.needsUpdate = true;
            }
            try { controller.render(); } catch (e) {}
          }
          var finishInput = document.querySelector('select[name="finish"], input[name="finish"]');
          if (finishInput) {
            var val = btn.getAttribute("data-finish") || "";
            if (finishInput.tagName === "SELECT") {
              Array.prototype.forEach.call(finishInput.options, function (o) { if (o.value === val) finishInput.value = val; });
            }
          }
          trackEvent("three_finish_change", { finish: btn.getAttribute("data-finish") });
        });
      });
      if ("ResizeObserver" in window) {
        var ro = new ResizeObserver(function () {
          var r = stage.getBoundingClientRect();
          if (r.width > 10 && r.height > 10) { try { controller.resize(Math.round(r.width), Math.round(r.height)); } catch (e) {} }
        });
        ro.observe(stage);
      }
      trackEvent("three_ready", { archetype: CONFIG.archetype });
    }).catch(function () {
      stage.classList.remove("has-canvas");
      var loading = stage.querySelector("[data-three-loading]");
      if (loading) loading.textContent = "3D indisponível neste navegador";
    });
  }
  initThree();
})();
`;
  return js;
}

// ---------------------------------------------------------------------------
// Full site HTML
// ---------------------------------------------------------------------------

/** Inspect the same forms the static renderer will actually emit. */
export function missingLandingDestinations(doc: LandingDocument): string[] {
  const ctx: RenderCtx = { ui: landingUiStrings(doc.language), renderedFormIds: new Set<string>() };
  for (const section of doc.sections) renderSection(doc, section, {}, ctx);
  const missing: string[] = [];
  if (!ctx.renderedFormIds.size && ["lead-capture", "custom"].includes(doc.archetype)) {
    missing.push("formulário de captação ausente");
  }
  for (const id of ctx.renderedFormIds) {
    const form = doc.forms.find((entry) => entry.id === id);
    const endpoint = form?.webhookUrl || doc.integrations.leadEndpoint;
    if (!endpoint) {
      const number = form?.whatsappNumber || doc.integrations.whatsappNumber || "";
      if (/^\+?[1-9]\d{7,14}$/.test(number)) continue;
    } else {
      try {
        const url = new URL(endpoint);
        if (url.protocol === "https:" && !/^(localhost|127\.|\[::1\])/i.test(url.hostname) && !url.username && !url.password) continue;
      } catch { /* malformed destination */ }
    }
    missing.push(id);
  }
  return missing;
}

export function renderLandingSite(docInput: LandingDocument, options: LandingRenderOptions = {}): LandingRenderedSite {
  const doc = normalizeLandingDocument(docInput, docInput);
  const ui = landingUiStrings(doc.language);
  const css = renderLandingCss(doc, options);
  const js = renderLandingJs(doc, options);
  const ctx: RenderCtx = { ui, renderedFormIds: new Set<string>() };
  const sectionsHtml = doc.sections.map((section) => renderSection(doc, section, options, ctx)).filter(Boolean).join("\n");
  const header = renderHeader(doc, ui, options);
  const footer = renderFooter(doc, ui, options);
  const sticky = renderStickyCta(doc);
  const logo = doc.assets.find((a) => a.role === "logo");
  const favicon = `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${doc.theme.palette.primary}"/><text x="50%" y="56%" text-anchor="middle" dominant-baseline="middle" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="30" fill="${doc.theme.palette.background}">${esc(doc.brandName.slice(0, 1).toUpperCase())}</text></svg>`)}">`;
  const ogImage = doc.seo.ogImagePath ? options.assetHref ? options.assetHref(doc.seo.ogImagePath) : doc.seo.ogImagePath : logo ? (options.assetHref ? options.assetHref(logo.path) : `./${logo.path}`) : "";
  const jsonLd = buildJsonLd(doc, options);
  const head = `<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(doc.seo.title)}</title>
<meta name="description" content="${attr(doc.seo.description)}">
${doc.seo.keywords.length > 0 ? `<meta name="keywords" content="${attr(doc.seo.keywords.join(", "))}">` : ""}
<meta name="robots" content="${attr(doc.seo.robots)}">
<meta name="theme-color" content="${attr(doc.theme.palette.background)}">
${doc.seo.canonical ? `<link rel="canonical" href="${attr(doc.seo.canonical)}">` : ""}
<meta property="og:type" content="website">
<meta property="og:locale" content="${attr(doc.seo.locale)}">
<meta property="og:site_name" content="${attr(doc.brandName)}">
<meta property="og:title" content="${attr(doc.seo.ogTitle || doc.seo.title)}">
<meta property="og:description" content="${attr(doc.seo.ogDescription || doc.seo.description)}">
${ogImage ? `<meta property="og:image" content="${attr(ogImage)}">` : ""}
<meta name="twitter:card" content="${attr(doc.seo.twitterCard)}">
<meta name="twitter:title" content="${attr(doc.seo.ogTitle || doc.seo.title)}">
<meta name="twitter:description" content="${attr(doc.seo.ogDescription || doc.seo.description)}">
${ogImage ? `<meta name="twitter:image" content="${attr(ogImage)}">` : ""}
${favicon}
<script type="application/ld+json">${safeJsonForScript(jsonLd)}</script>
${options.inlineCss ? `<style>${css}</style>` : `<link rel="stylesheet" href="styles.css">`}`;
  const configJson = safeJsonForScript({
    schema: LANDING_SCHEMA,
    preview: options.preview === true,
    archetype: doc.archetype,
    language: doc.language,
    assetsData: options.assetsDataMode ?? "placeholder",
  });
  const hasThree = Boolean(doc.scene3d) && doc.archetype === "three-d";
  let assetsScript = "";
  if (options.assetsDataMode === "external") assetsScript = `<script src="assets-data.js"></script>`;
  else if (options.assetsDataMode === "actual") assetsScript = `<script>window.__SQUADIA_LANDING_ASSETS__ = ${options.assetsDataJson ?? "{}"};</script>`;
  else assetsScript = `<script>window.__SQUADIA_LANDING_ASSETS__ = /*__SQUADIA_LANDING_ASSETS_JSON__*/{};</script>`;
  const runtimeScript = hasThree
    ? options.inlineThreeRuntime
      ? `<script>${String(options.threeRuntimeCode ?? "").replace(/<\/script/gi, "<\\/script")}</script>`
      : `<script src="assets/vendor/three/squadia-three-runtime.min.js"></script>`
    : "";
  const scriptTags = `${assetsScript}
${runtimeScript}
${options.inlineJs ? `<script>${js}</script>` : `<script src="app.js" defer></script>`}`;
  const html = `<!doctype html>
<html lang="${attr(doc.language)}" data-landing-archetype="${attr(doc.archetype)}" data-landing-schema="${attr(LANDING_SCHEMA)}" data-theme="${doc.theme.dark ? "dark" : "light"}">
<head>
${head}
</head>
<body class="lp lp-archetype-${attr(doc.archetype)}${doc.theme.dark ? " lp-dark" : ""}">
<div class="lp-sr-only" data-landing-meta data-source-hash="${attr(doc.sourceHash ?? "")}" data-archetype="${attr(doc.archetype)}">${esc(doc.name)}</div>
${doc.settings.showSkipLink ? `<a class="lp-skip" href="#conteudo">${esc(ui.skip)}</a>` : ""}
${header}
<main id="conteudo">
${sectionsHtml}
</main>
${footer}
${sticky}
<script type="application/json" id="lp-doc-meta">${configJson}</script>
${options.preview ? `<script>window.__SQUADIA_LANDING_PREVIEW__ = true;</script>` : ""}
${scriptTags}
</body>
</html>`;
  return { html, css, js };
}

function buildJsonLd(doc: LandingDocument, options: LandingRenderOptions): Record<string, unknown> {
  const palette = doc.theme.palette;
  const sameAs = [doc.integrations.checkoutUrl].filter(Boolean);
  const org: Record<string, unknown> = {
    "@type": doc.archetype === "restaurant" ? "Restaurant" : doc.archetype === "saas" ? "SoftwareApplication" : doc.archetype === "agency" ? "Organization" : doc.archetype === "digital-product" ? "Book" : doc.archetype === "three-d" ? "Product" : "LocalBusiness",
    name: doc.brandName,
    description: doc.seo.description,
  };
  if (doc.seo.canonical) org.url = doc.seo.canonical;
  if (doc.theme.palette.primary) org.brand = { "@type": "Brand", name: doc.brandName, logo: options.assetHref ? options.assetHref("assets/brand/logo.png") : "assets/brand/logo.png" };
  if (sameAs.length > 0) org.sameAs = sameAs;
  const contact = rec(doc.contact);
  if (firstStr(contact.address)) org.address = { "@type": "PostalAddress", streetAddress: firstStr(contact.address) };
  if (firstStr(contact.phone)) org.telephone = firstStr(contact.phone);
  if (firstStr(contact.email)) org.email = firstStr(contact.email);
  if (doc.archetype === "digital-product" && Array.isArray(rec(doc.sections.find((s) => s.type === "pricing")?.props).plan)) {
    // no offers invented; omit
  }
  void palette;
  return {
    "@context": "https://schema.org",
    "@graph": [
      org,
      { "@type": "WebPage", name: doc.seo.title, description: doc.seo.description, inLanguage: doc.language, ...(doc.seo.canonical ? { url: doc.seo.canonical } : {}) },
    ],
  };
}

// ---------------------------------------------------------------------------
// Export helpers: static files, single-file HTML, React & Astro source projects
// ---------------------------------------------------------------------------

export interface LandingExportFile {
  path: string;
  bytes: Uint8Array;
  contentType?: string;
}

export function textBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function buildLandingRuntimeAssets(doc: LandingDocument, options: {
  preview?: boolean;
  leadEndpoint?: string;
  eventsEndpoint?: string;
  publicSiteId?: string;
  assetHref?: (path: string) => string;
  inlineCss?: boolean;
  inlineJs?: boolean;
  inlineThreeRuntime?: boolean;
  assetsDataMode: "placeholder" | "external" | "actual";
  assetsDataJson?: string;
}): LandingRenderedSite {
  return renderLandingSite(doc, options);
}

export function landingUsesThreeRuntime(doc: LandingDocument): boolean {
  return Boolean(doc.scene3d) && doc.archetype === "three-d";
}

export function buildLandingSourceReadme(doc: LandingDocument, meta: { version?: number; exportedAt?: string; formats?: string[] } = {}): string {
  return `# ${doc.name}

Página de landing page exportada pelo SquadIA Creative Engine (schema ${LANDING_SCHEMA}).

- Arquétipo: ${doc.archetype}
- Direção de arte: ${doc.artDirection.name}
- Versão do projeto: ${meta.version ?? 1}
- Exportado em: ${meta.exportedAt ?? new Date().toISOString()}
- Formatos neste pacote/projeto: ${(meta.formats ?? ["html"]).join(", ")}

## Arquivos

- \`index.html\` — página estática completa (HTML semântico, metadados SEO/Open Graph, JSON-LD, formulários acessíveis).
- \`styles.css\` — estilos responsivos com direção de arte própria (sem framework CSS externo).
- \`app.js\` — interações sem dependências: navegação mobile, abas, filtros de cardápio, calculadora, formulários com UTM/consentimento, A/B e, quando aplicável, visualização 3D Three.js.
- \`landing.json\` — documento-fonte editável (seções, textos, tema, estratégia, SEO, formulários, integrações e testes A/B).
- \`assets/\` — imagens, logotipo e fontes OFL embarcadas (sem CDN).
- \`NOTICE.txt\` — licenças de fontes e runtime Three.js quando incluído.

## Como usar

1. Abra \`index.html\` diretamente ou publique a pasta em qualquer hospedagem estática (Cloudflare Pages, Vercel, Netlify, S3, servidor próprio).
2. O site **não depende do SquadIA** para renderizar. Para receber leads, configure um endpoint em \`landing.json → integrations.leadEndpoint\` (ou \`webhookUrl\` por formulário) antes de exportar novamente, ou use o adaptador de publicação local do Studio.
3. Sem endpoint configurado, o formulário envia os dados por WhatsApp quando há número configurado; caso contrário informa que o formulário ainda não está conectado (nunca simula sucesso).
4. UTMs (\`utm_source\`, \`utm_medium\`, \`utm_campaign\`, \`utm_term\`, \`utm_content\`, \`gclid\`, \`fbclid\`) são capturadas no first-touch e last-touch e enviadas junto ao lead.

## Formulários, privacidade e conversão

- Consentimento explícito obrigatório e aviso de privacidade visível.
- Honeypot anti-spam no formulário (bots são descartados silenciosamente).
- Nenhum dado pessoal é enviado a eventos de analytics (apenas nome do evento, página, variante e atribuição de campanha).
- Testes A/B: defina variantes em \`landing.json → abTests\`; a página atribui o visitante de forma consistente e envia \`variant\` no lead e nos eventos.

## Edição

- Preferencialmente edite pelo Landing Page Studio (/studio → Landing Pages) para manter histórico, rollback, auditoria de qualidade e preview.
- O código gerado é estático e legível; alterações manuais em \`styles.css\`/\`app.js\` não são refletidas no documento-fonte \`landing.json\` até serem reincorporadas ao projeto.

## Acessibilidade, SEO e performance

- HTML semântico (\`header\`, \`main\`, \`section\`, \`footer\`), um único \`h1\`, rótulos associados, foco visível, \`prefers-reduced-motion\`, alvos de toque de 48px e contraste verificado no ciclo de auditoria.
- SEO: title/description, Open Graph, Twitter Card, canonical opcional e JSON-LD quando há URL canônica.
- Sem dependências de terceiros em runtime, exceto o runtime local Three.js (MIT) quando o arquétipo é 3D interativo.

## Limitações conhecidas

- Projetos React/Astro exportados são projetos-fonte que requerem \`npm install\` e \`npm run build\` no ambiente do desenvolvedor; o pacote estático HTML/CSS/JS funciona sem build.
- O endpoint de leads precisa ser configurado para produção (o adaptador local do SquadIA configura automaticamente o endpoint loopback publicado).
- Não inclua nesta página depoimentos, métricas, certificações ou clientes que não tenham sido fornecidos e verificados pelo cliente.
`;
}

export function buildLandingNotice(doc: LandingDocument): string {
  const lines = [
    `${doc.name} — avisos de terceiros`,
    "",
    "Fontes embarcadas (SIL Open Font License 1.1):",
    "- Inter (The Inter Project Authors) — https://rsms.me/inter/",
    "- Poppins (Indian Type Foundry) — https://fonts.google.com/specimen/Poppins",
    "- DM Serif Display (Colophon Foundry) — https://fonts.google.com/specimen/DM+Serif+Display",
    "- Bebas Neue (Dharma Type) — https://fonts.google.com/specimen/Bebas+Neue",
    "",
  ];
  if (landingUsesThreeRuntime(doc)) {
    lines.push("Runtime 3D:", "- Three.js 0.188.0 (MIT License) — https://threejs.org/", "- O runtime local é embarcado no ZIP/site para funcionar offline, sem CDN.", "");
  }
  lines.push("Imagens e ilustrações geradas:", "- Os ativos gerados pelo Landing Page Engine são originais (proveniência: geração procedural local do SquadIA), salvo ativos fornecidos pelo cliente (brand kit/biblioteca) que mantêm suas licenças de origem.", "");
  lines.push("Código gerado:", "- HTML/CSS/JS próprios sem frameworks de terceiros; editável e livre de telemetria embutida.");
  return lines.join("\n");
}

// React / Astro project source exports (complement the primary static site).
export function buildLandingReactProjectFiles(input: {
  doc: LandingDocument;
  rendered: LandingRenderedSite;
  bodyHtml?: string;
  needsThree?: boolean;
}): Record<string, string> {
  const { doc, rendered } = input;
  const name = doc.name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "landing-page";
  const bodyHtml = input.bodyHtml ?? rendered.html;
  const packageJson = JSON.stringify({
    name: name.toLowerCase().slice(0, 60),
    private: true,
    version: "1.0.0",
    type: "module",
    scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
    dependencies: { react: "^18.3.1", "react-dom": "^18.3.1" },
    devDependencies: { "@vitejs/plugin-react": "^4.3.4", typescript: "^5.6.3", vite: "^6.0.1" },
  }, null, 2);
  return {
    "package.json": packageJson,
    "index.html": `<!doctype html>
<html lang="${doc.language}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(doc.seo.title)}</title>
    <meta name="description" content="${attr(doc.seo.description)}" />
    <link rel="stylesheet" href="/styles.css" />
    <script src="/assets-data.js"></script>
    ${input.needsThree ? '<script src="/assets/vendor/three/squadia-three-runtime.min.js"></script>' : ""}
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    "vite.config.ts": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({ plugins: [react()] });
`,
    "tsconfig.json": JSON.stringify({ compilerOptions: { target: "ES2020", lib: ["DOM", "DOM.Iterable", "ES2020"], module: "ESNext", moduleResolution: "Bundler", jsx: "react-jsx", strict: true, noEmit: true }, include: ["src"] }, null, 2),
    "src/main.tsx": `import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
`,
    "src/landingRuntime.ts": `// Carrega o runtime interativo (app.js) depois que o corpo da página está montado no DOM.
export function initLanding(): void {
  if (typeof window === "undefined") return;
  if (document.querySelector('script[data-landing-runtime="1"]')) return;
  const script = document.createElement("script");
  script.src = "/app.js";
  script.async = true;
  script.dataset.landingRuntime = "1";
  document.body.appendChild(script);
}
`,
    "src/App.tsx": `import { useEffect } from "react";
import { initLanding } from "./landingRuntime";
import bodyHtml from "./landingBody.html?raw";

export default function App() {
  useEffect(() => {
    initLanding();
  }, []);
  return <div className="landing-page" dangerouslySetInnerHTML={{ __html: bodyHtml }} />;
}
`,
    "src/landingBody.html": bodyHtml,
    "public/styles.css": rendered.css,
    "public/app.js": rendered.js,
    "public/assets-data.js": `window.__SQUADIA_LANDING_ASSETS__ = window.__SQUADIA_LANDING_ASSETS__ || {};\\n`,
    "public/landing.json": JSON.stringify(JSON.parse(JSON.stringify(doc)), null, 2),
    "README.md": `# ${doc.name} — projeto React (Vite)\n\nProjeto-fonte exportado pelo Landing Page Studio. O corpo semântico editável está em \`src/landingBody.html\`, os estilos em \`public/styles.css\`, o runtime em \`public/app.js\` e o documento-fonte em \`public/landing.json\`.\n\n\`\`\`bash\nnpm install\nnpm run dev\nnpm run build\n\`\`\`\n\nCopie a pasta \`assets/\` e os arquivos \`assets-data.js\` / runtime Three.js do pacote ZIP estático para \`public/\` antes do build em produção. O site estático (\`index.html\` + \`styles.css\` + \`app.js\`) é a saída principal e funciona sem build; este projeto React serve para equipes que querem integrar a página a uma aplicação React/Vite.\n`,
  };
}

export function buildLandingAstroProjectFiles(input: {
  doc: LandingDocument;
  rendered: LandingRenderedSite;
  bodyHtml: string;
  needsThree?: boolean;
}): Record<string, string> {
  const { doc, rendered, bodyHtml } = input;
  const name = doc.name.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "landing-page";
  return {
    "package.json": JSON.stringify({
      name: `${name}-astro`.slice(0, 60),
      private: true,
      version: "1.0.0",
      type: "module",
      scripts: { dev: "astro dev", build: "astro build", preview: "astro preview" },
      dependencies: { astro: "^5.0.0" },
    }, null, 2),
    "astro.config.mjs": `import { defineConfig } from "astro/config";\nexport default defineConfig({ output: "static" });\n`,
    "src/pages/index.astro": `---
import fs from "node:fs";
import path from "node:path";
const body = fs.readFileSync(path.resolve("./src/landingBody.html"), "utf8");
---
<!doctype html>
<html lang="${doc.language}">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(doc.seo.title)}</title>
    <meta name="description" content="${attr(doc.seo.description)}" />
    <link rel="stylesheet" href="/styles.css" />
    <script is:inline src="/assets-data.js"></script>
    ${input.needsThree ? '<script is:inline src="/assets/vendor/three/squadia-three-runtime.min.js"></script>' : ""}
  </head>
  <body>
    <Fragment set:html={body} />
    <script is:inline src="/app.js"></script>
  </body>
</html>
`,
    "src/landingBody.html": bodyHtml,
    "public/styles.css": rendered.css,
    "public/app.js": rendered.js,
    "public/assets-data.js": `window.__SQUADIA_LANDING_ASSETS__ = window.__SQUADIA_LANDING_ASSETS__ || {};\\n`,
    "public/landing.json": JSON.stringify(JSON.parse(JSON.stringify(doc)), null, 2),
    "README.md": `# ${doc.name} — projeto Astro\n\nProjeto-fonte estático exportado pelo Landing Page Studio.\n\n\`\`\`bash\nnpm install\nnpm run dev\nnpm run build\n\`\`\`\n\nO corpo semântico está em \`src/landingBody.html\`, os estilos em \`public/styles.css\`, o runtime em \`public/app.js\` e o documento editável em \`public/landing.json\`. Copie a pasta \`assets/\`, \`assets-data.js\` e o runtime Three.js do pacote ZIP estático para \`public/\` antes do build em produção.\n\nO site estático HTML/CSS/JS é a saída principal e funciona sem build.\n`,
  };
}

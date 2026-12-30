import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, Globe, LayoutTemplate } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link } from "@/lib/router";
import { openUrlInDefaultBrowser } from "@/lib/open-external";
import {
  creativeLandingApi,
  getSquadiaSessionToken,
  type CreativeLandingSummary,
} from "@/api/squadia";
import { useSquadiaText, type SquadiaTextFn } from "@/i18n/squadia-text";

function formatUpdatedAt(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

function isSafeColor(value: string | null): value is string {
  return Boolean(value && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(value));
}

function previewUrlFor(project: CreativeLandingSummary): string {
  if (!project.previewUrl) return "";
  const token = getSquadiaSessionToken();
  if (!token) return "";
  const separator = project.previewUrl.includes("?") ? "&" : "?";
  return `${project.previewUrl}${separator}token=${encodeURIComponent(token)}`;
}

function publicationBadge(project: CreativeLandingSummary, tr: SquadiaTextFn): { label: string; className: string } {
  if (project.openUrlKind === "local" || project.publication.localUrl) {
    const adapter = project.publication.latestAdapter;
    return {
      label: adapter && adapter !== "local"
        ? tr("Publicado · {adapter}", { adapter })
        : tr("Publicado · local"),
      className: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
    };
  }
  if (project.openUrlKind === "external" || project.publication.externalUrl) {
    const adapter = project.publication.externalAdapter ?? project.publication.latestAdapter ?? "external";
    return {
      label: tr("Publicado · {adapter}", { adapter }),
      className: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400",
    };
  }
  return {
    label: tr("Não publicado"),
    className: "border-border bg-muted/50 text-muted-foreground",
  };
}

export function LandingPagesArtifactsSection({ companyId }: { companyId: string | null }) {
  const tr = useSquadiaText();
  const [projects, setProjects] = useState<CreativeLandingSummary[]>([]);
  const [openError, setOpenError] = useState<string | null>(null);

  useEffect(() => {
    if (!companyId) {
      setProjects([]);
      return;
    }
    let active = true;
    setOpenError(null);
    creativeLandingApi
      .list(companyId)
      .then((result) => {
        if (active) setProjects(Array.isArray(result?.projects) ? result.projects : []);
      })
      .catch(() => {
        if (active) setProjects([]);
      });
    return () => {
      active = false;
    };
  }, [companyId]);

  const handleOpen = useCallback(async (url: string) => {
    setOpenError(null);
    const ok = await openUrlInDefaultBrowser(url);
    if (!ok) setOpenError(tr("Não foi possível abrir a página no navegador padrão."));
  }, [tr]);

  if (!companyId || projects.length === 0) return null;

  return (
    <section
      aria-label="Landing pages"
      className="rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-foreground">{tr("Landing pages")}</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
            {projects.length}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {tr("Abra as páginas publicadas diretamente no navegador padrão.")}
        </p>
      </div>

      <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
        {projects.map((project) => {
          const badge = publicationBadge(project, tr);
          const previewUrl = previewUrlFor(project);
          const openTarget = project.openUrl || previewUrl;
          const opensPreview = !project.openUrl && Boolean(openTarget);
          const swatches = [project.palette.primary, project.palette.accent, project.palette.background]
            .filter(isSafeColor)
            .slice(0, 3);
          const updatedAt = formatUpdatedAt(project.updatedAt);
          const metaParts = [
            `v${project.version}`,
            project.archetype ? project.archetype.replace(/-/g, " ") : null,
            `${project.sectionCount} ${project.sectionCount === 1 ? tr("seção") : tr("seções")}`,
            updatedAt ? `${tr("atualizado")} ${updatedAt}` : null,
          ].filter(Boolean);

          return (
            <li
              key={project.id}
              className="flex flex-wrap items-center gap-3 bg-card p-3 transition-colors hover:bg-muted/20"
            >
              <div className="flex h-9 w-9 shrink-0 overflow-hidden rounded-md border border-border">
                {swatches.length > 0 ? (
                  swatches.map((color, index) => (
                    <span
                      key={`${color}-${index}`}
                      className="h-full flex-1"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                  ))
                ) : (
                  <span className="flex h-full w-full items-center justify-center bg-muted">
                    <Globe className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1 basis-56">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-medium text-foreground">
                    {project.name}
                  </span>
                  {project.brandName && !project.name.toLowerCase().includes(project.brandName.toLowerCase()) && (
                    <span className="truncate text-xs text-muted-foreground">
                      · {project.brandName}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span>{metaParts.join(" · ")}</span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  {project.lastAudit.overall != null && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                        project.lastAudit.passed
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                      {tr("Auditoria")} {project.lastAudit.overall}/100
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {openTarget ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={opensPreview ? "outline" : "default"}
                    onClick={() => void handleOpen(openTarget)}
                    title={opensPreview ? tr("Abrir prévia no navegador padrão") : tr("Abrir no navegador padrão")}
                  >
                    <ExternalLink className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {opensPreview ? tr("Abrir prévia no navegador") : tr("Abrir no navegador")}
                  </Button>
                ) : (
                  <span className="text-[11px] text-muted-foreground">
                    {tr("Publique no Studio para abrir no navegador.")}
                  </span>
                )}
                <Button asChild size="sm" variant="outline">
                  <Link to={project.editorUrl}>
                    <LayoutTemplate className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                    {tr("Abrir no Studio")}
                  </Link>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {openError && (
        <div className="mt-2 flex items-center gap-1.5 text-xs text-destructive" role="alert">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          {openError}
        </div>
      )}
    </section>
  );
}

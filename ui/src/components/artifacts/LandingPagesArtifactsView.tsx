import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ExternalLink, LayoutTemplate } from "lucide-react";
import { Link } from "@/lib/router";
import { cn } from "@/lib/utils";
import { openUrlInDefaultBrowser } from "@/lib/open-external";
import { creativeStudioApi, getSquadiaSessionToken, type CreativeLandingSummary } from "@/api/squadia";
import { useSquadiaText, type SquadiaTextFn } from "@/i18n/squadia-text";
import type { ArtifactsLayout } from "@/components/artifacts/ArtifactsToolbar";
import {
  ArtifactFront,
  ArtifactList,
  ArtifactRow,
  ArtifactTile,
  ArtifactTileGrid,
  type ArtifactSubject,
} from "@/components/artifacts/v1";

const PILL_CLASS =
  "artifact-pill pointer-events-auto relative z-10 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-normal leading-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring";

const landingThumbnailCache = new Map<string, Promise<string>>();

function loadLandingThumbnail(companyId: string, artifactId: string): Promise<string> {
  const key = `${companyId}:${artifactId}`;
  const existing = landingThumbnailCache.get(key);
  if (existing) return existing;
  const pending = creativeStudioApi
    .fetchArtifactThumbnailBlob(companyId, artifactId, 640)
    .then((blob) => URL.createObjectURL(blob))
    .catch((err) => {
      landingThumbnailCache.delete(key);
      throw err;
    });
  landingThumbnailCache.set(key, pending);
  return pending;
}

function useLandingThumbnails(
  companyId: string,
  projects: CreativeLandingSummary[],
): Record<string, string> {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    for (const project of projects) {
      if (!project.thumbnailArtifactId) continue;
      loadLandingThumbnail(companyId, project.thumbnailArtifactId)
        .then((url) => {
          if (!active) return;
          setThumbnails((prev) => (prev[project.id] === url ? prev : { ...prev, [project.id]: url }));
        })
        .catch(() => {
          // Keep the named paper fallback when a thumbnail is unavailable.
        });
    }
    return () => {
      active = false;
    };
  }, [companyId, projects]);
  return thumbnails;
}

function previewUrlFor(project: CreativeLandingSummary): string {
  if (!project.previewUrl) return "";
  const token = getSquadiaSessionToken();
  if (!token) return "";
  const separator = project.previewUrl.includes("?") ? "&" : "?";
  return `${project.previewUrl}${separator}token=${encodeURIComponent(token)}`;
}

function landingOpenTarget(project: CreativeLandingSummary): string {
  return project.openUrl || previewUrlFor(project);
}

function landingSubject(project: CreativeLandingSummary, thumbnailUrl?: string): ArtifactSubject {
  if (thumbnailUrl) {
    return {
      kind: "image",
      title: project.name,
      thumbnailUrl,
      updatedAt: project.updatedAt,
    };
  }
  return {
    kind: "document",
    title: project.name,
    hasText: true,
    updatedAt: project.updatedAt,
  };
}

function publicationState(project: CreativeLandingSummary, tr: SquadiaTextFn): { label: string; published: boolean } {
  if (project.openUrlKind === "local" || project.publication.localUrl) {
    const adapter = project.publication.latestAdapter;
    return {
      label: adapter && adapter !== "local"
        ? tr("Publicado · {adapter}", { adapter })
        : tr("Publicado · local"),
      published: true,
    };
  }
  if (project.openUrlKind === "external" || project.publication.externalUrl) {
    const adapter = project.publication.externalAdapter ?? project.publication.latestAdapter ?? "external";
    return { label: tr("Publicado · {adapter}", { adapter }), published: true };
  }
  return { label: tr("Não publicado"), published: false };
}

export function filterLandingProjects(
  projects: CreativeLandingSummary[],
  query: string,
): CreativeLandingSummary[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return projects;
  return projects.filter((project) => {
    const haystack = [
      project.name,
      project.brandName,
      project.archetype,
      project.openUrlKind,
      project.publication.latestAdapter,
      project.publication.externalAdapter,
      project.openUrl ? "published" : "not published draft",
    ];
    if (haystack.some((value) => typeof value === "string" && value.toLowerCase().includes(needle))) {
      return true;
    }
    return project.lastAudit.overall != null && String(project.lastAudit.overall).includes(needle);
  });
}

function LandingTileCaption({
  project,
  compact,
  onOpen,
  tr,
}: {
  project: CreativeLandingSummary;
  compact: boolean;
  onOpen: () => void;
  tr: SquadiaTextFn;
}) {
  const state = publicationState(project, tr);
  const audit = project.lastAudit.overall;
  const auditLabel = audit != null ? `${tr("Auditoria")} ${audit}/100` : null;
  const facts = compact
    ? [`v${project.version}`, auditLabel ?? state.label]
    : [`v${project.version}`, state.label, auditLabel].filter((fact): fact is string => Boolean(fact));

  return (
    <div className={cn("pointer-events-none relative z-10 flex w-full flex-col items-center", compact ? "gap-2" : "gap-3")}>
      <p
        className={cn(
          "line-clamp-2 w-full break-words text-center font-medium leading-5 text-foreground",
          compact ? "text-sm" : "text-base",
        )}
        title={project.name}
      >
        {project.name}
      </p>
      <div className="pointer-events-auto relative z-10 flex flex-wrap items-center justify-center gap-1.5">
        <button
          type="button"
          data-artifact-pill
          onClick={onOpen}
          title={tr("Abrir no navegador")}
          aria-label={`${tr("Abrir no navegador")}: ${project.name}`}
          className={cn(PILL_CLASS, compact && "px-2")}
        >
          <ExternalLink className="size-3" aria-hidden="true" />
          {!compact && <span>{tr("Abrir no navegador")}</span>}
        </button>
        <Link
          to={project.editorUrl}
          data-artifact-pill
          title={tr("Abrir no Studio")}
          aria-label={`${tr("Abrir no Studio")}: ${project.name}`}
          className={cn(PILL_CLASS, compact && "px-2")}
        >
          <LayoutTemplate className="size-3" aria-hidden="true" />
          {!compact && <span>{tr("Abrir no Studio")}</span>}
        </Link>
      </div>
      <span className="flex max-w-full flex-wrap items-center justify-center gap-1 text-xs leading-4 text-muted-foreground">
        {facts.map((fact, index) => (
          <span key={fact} className="whitespace-nowrap">
            {index > 0 ? <span className="mr-1">·</span> : null}
            {fact}
          </span>
        ))}
      </span>
    </div>
  );
}

function LandingListRow({
  project,
  thumbnailUrl,
  onOpen,
  tr,
}: {
  project: CreativeLandingSummary;
  thumbnailUrl?: string;
  onOpen: () => void;
  tr: SquadiaTextFn;
}) {
  const state = publicationState(project, tr);
  const audit = project.lastAudit.overall;
  const facts = [
    `v${project.version}`,
    state.label,
    audit != null ? `${tr("Auditoria")} ${audit}/100` : null,
  ]
    .filter((fact): fact is string => Boolean(fact))
    .join(" · ");

  return (
    <li className="relative">
      <ArtifactRow
        subject={{ ...landingSubject(project, thumbnailUrl), sizeLabel: facts }}
        onClick={onOpen}
        smallIcon
        className="rounded-none border-b border-(--task-row-rule-color) bg-transparent pl-8 hover:bg-accent/50"
        testId="artifact-v1-landing-row"
        controlProps={{ "aria-label": `${tr("Abrir no navegador")}: ${project.name}` }}
        trailing={
          <span className="relative z-10 flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={onOpen}
              title={tr("Abrir no navegador")}
              aria-label={`${tr("Abrir no navegador")}: ${project.name}`}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{tr("Abrir no navegador")}</span>
            </button>
            <Link
              to={project.editorUrl}
              title={tr("Abrir no Studio")}
              aria-label={`${tr("Abrir no Studio")}: ${project.name}`}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <LayoutTemplate className="size-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{tr("Abrir no Studio")}</span>
            </Link>
          </span>
        }
      />
    </li>
  );
}

export function LandingPagesArtifactsView({
  companyId,
  projects,
  layout,
}: {
  companyId: string;
  projects: CreativeLandingSummary[];
  layout: ArtifactsLayout;
}) {
  const tr = useSquadiaText();
  const thumbnails = useLandingThumbnails(companyId, projects);
  const [openError, setOpenError] = useState<string | null>(null);

  const handleOpen = useCallback(
    async (project: CreativeLandingSummary) => {
      setOpenError(null);
      const target = landingOpenTarget(project);
      if (!target) {
        setOpenError(tr("Publique no Studio para abrir no navegador."));
        return;
      }
      const ok = await openUrlInDefaultBrowser(target);
      if (!ok) setOpenError(tr("Não foi possível abrir a página no navegador padrão."));
    },
    [tr],
  );

  if (projects.length === 0) return null;

  const compact = layout === "compact";
  const list = layout === "list";

  return (
    <div className="space-y-2">
      {list ? (
        <ArtifactList testId="artifact-v1-landing-list">
          {projects.map((project) => (
            <LandingListRow
              key={project.id}
              project={project}
              thumbnailUrl={thumbnails[project.id]}
              onOpen={() => void handleOpen(project)}
              tr={tr}
            />
          ))}
        </ArtifactList>
      ) : (
        <ArtifactTileGrid layout={compact ? "compact" : "grid"} testId="artifact-v1-landing-grid">
          {projects.map((project) => (
            <ArtifactTile
              key={project.id}
              label={`${tr("Abrir no navegador")}: ${project.name}`}
              onClick={() => void handleOpen(project)}
              testId="artifact-v1-landing-tile"
              caption={
                <LandingTileCaption
                  project={project}
                  compact={compact}
                  onOpen={() => void handleOpen(project)}
                  tr={tr}
                />
              }
            >
              <ArtifactFront subject={landingSubject(project, thumbnails[project.id])} />
            </ArtifactTile>
          ))}
        </ArtifactTileGrid>
      )}
      {openError && (
        <div className="flex items-center gap-1.5 text-xs text-destructive" role="alert">
          <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
          {openError}
        </div>
      )}
    </div>
  );
}

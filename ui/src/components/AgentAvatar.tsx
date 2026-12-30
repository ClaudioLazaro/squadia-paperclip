import { staticAgentAvatar } from "@/lib/static-agent-avatar";
import { useState } from "react";
import { resolveAgentAppearance, type AgentAppearance, type AgentAvatarSize, type AgentAvatarView, type CharacterState } from "@paperclipai/shared";
import { cn } from "@/lib/utils";
import { deriveInitials } from "./Identity";
import { useAvatarInitials } from "./ui/avatar-initials";

const loadedPresetUrls = new Set<string>();

export type AvatarAgent = { id?: string; name?: string; appearance?: AgentAppearance | null; avatarUrl?: string | null };
export const avatarSizeClasses: Record<AgentAvatarSize, string> = {
  16: "size-4", 20: "size-5", 24: "size-6", 32: "size-8", 40: "size-10", 48: "size-12",
  64: "size-16", 96: "size-24", 128: "size-32", 256: "size-64", 512: "size-128",
};
export const SQUADIA_DEFAULT_AGENT_ICON = "/brands/squadia/app-icon.svg";

const SQUADIA_AGENT_ICONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/landing\s*page|lead\s*page|p[aá]ginas?\s+de\s+landing/i, "engenharia"],
  [/dev|automa[cç][oõ]es|automa[cç][aã]o/i, "engenharia"],
  [/engenharia|engenheir|developer|desenvolvedor|frontend|front-end/i, "engenharia"],
  [/copywriter|copy\s*lead/i, "copywriting"],
  [/social\s*media/i, "trafego"],
  [/diretor\s+criativo|copywriting/i, "copywriting"],
  [/pesquisador|pesquisa|analista\s+de\s+mercado|dados/i, "dados"],
  [/head\s+de\s+aquisi|aquisi|tr[aá]fego|marketing/i, "trafego"],
  [/\bsdr\b|comercial|vendas/i, "sdr"],
  [/opera[cç][aã]o|\bcs\b|sucesso\s+do\s+cliente/i, "operacoes"],
  [/\bceo\b|estrategista|orquestrador/i, "orquestrador"],
  [/\bqa\b|qualidade/i, "qa"],
  [/suporte|atendimento/i, "suporte"],
];

/** SquadIA's brand kit ships one tile icon per agency role plus the app
 * brand tile. Named agents always resolve to a brand-kit icon (specific role
 * when recognized, SquadIA app tile otherwise); anonymous previews keep
 * Paperclip's character presets, and custom uploaded avatars still win. */
export function squadiaAgentIconUrl(name?: string | null): string | null {
  const normalized = name?.trim();
  if (!normalized) return null;
  for (const [pattern, slug] of SQUADIA_AGENT_ICONS) {
    if (pattern.test(normalized)) return `/brands/squadia/agents/${slug}.svg`;
  }
  return SQUADIA_DEFAULT_AGENT_ICON;
}

export interface AgentAvatarProps {
  agent?: AvatarAgent | null;
  appearance?: AgentAppearance | null;
  size?: AgentAvatarSize;
  name?: string;
  label?: string;
  pose?: CharacterState;
  view?: AgentAvatarView;
  muted?: boolean;
  className?: string;
}

export function AgentAvatar({ agent, appearance, size = 24, name, label, pose = "rest", view, muted = false, className }: AgentAvatarProps) {
  const identity = resolveAgentAppearance(appearance ?? agent?.appearance, agent?.id);
  const brandIconSrc = identity.customAvatarAssetId
    ? null
    : squadiaAgentIconUrl(name ?? agent?.name);
  const { src, transform } = staticAgentAvatar(identity, size, 1, pose, muted, view);
  const { src: src2x } = staticAgentAvatar(identity, size, 2, pose, muted, view);
  const srcSet = src2x !== src ? `${src} 1x, ${src2x} 2x` : undefined;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initials = useAvatarInitials(deriveInitials(name ?? agent?.name ?? "Agent"));
  if (brandIconSrc) {
    return (
      <span data-slot="agent-avatar" className={cn("relative inline-flex shrink-0 items-center justify-center align-middle", avatarSizeClasses[size], className)}
        role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <img src={brandIconSrc} alt="" width={size} height={size} decoding="sync" className="size-full object-contain" />
      </span>
    );
  }
  return (
    <span data-slot="agent-avatar" className={cn("relative inline-flex shrink-0 items-center justify-center align-middle", avatarSizeClasses[size], className)}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {failedUrl === src ? <span className="text-xs text-muted-foreground">{initials}</span> :
        <img src={src} srcSet={srcSet} alt="" width={size} height={size}
          decoding={identity.customAvatarAssetId ? "async" : "sync"} loading={loadedPresetUrls.has(src) ? "eager" : "lazy"}
          onLoad={identity.customAvatarAssetId ? undefined : () => { loadedPresetUrls.add(src); }}
          style={transform ? { transform } : undefined}
          className="size-full object-contain" onError={() => setFailedUrl(src)} />}
    </span>
  );
}

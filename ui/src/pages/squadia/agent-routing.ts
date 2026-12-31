export interface RoutingAgent {
  id: string;
  name: string;
  role?: string | null;
  urlKey?: string | null;
  status?: string | null;
  lifecycleState?: string | null;
  metadata?: Record<string, unknown> | null;
}

function normalizeTarget(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizedMetadataValue(value: unknown): string {
  return typeof value === "string" ? normalizeTarget(value) : "";
}

/**
 * Stable functional identity of a SquadIA specialist. New installs write
 * `metadata.squadiaAgentKey` from the bundle slug; older metadata keys and the
 * legacy `urlKey` remain accepted as compatibility fallbacks.
 */
export function agentFunctionalKey(agent: RoutingAgent): string {
  const metadata = agent.metadata ?? {};
  return (
    normalizedMetadataValue(metadata.squadiaAgentKey)
    || normalizedMetadataValue(metadata.agentKey)
    || normalizedMetadataValue(metadata.slug)
    || normalizeTarget(agent.urlKey)
  );
}

export function isAgentUnavailable(agent: Pick<RoutingAgent, "status" | "lifecycleState">): boolean {
  if (agent.status === "paused" || agent.status === "terminated") return true;
  return agent.lifecycleState === "paused"
    || agent.lifecycleState === "terminated"
    || agent.lifecycleState === "rejected"
    || agent.lifecycleState === "pausing"
    || agent.lifecycleState === "terminating";
}

function uniqueOrActive<T extends RoutingAgent>(matches: T[]): T | undefined {
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) return undefined;
  const available = matches.filter((agent) => !isAgentUnavailable(agent));
  return available.length === 1 ? available[0] : undefined;
}

/**
 * Resolve an agency specialist without ever guessing between ambiguous agents:
 * stable functional key first (metadata key / urlKey), then a unique exact
 * name, then a unique role for legacy installations. Duplicated names, keys
 * or roles return undefined instead of silently routing to the wrong agent.
 */
export function findAgentByTarget<T extends RoutingAgent>(
  agents: T[],
  target: string,
): T | undefined {
  const wanted = normalizeTarget(target);
  if (!wanted) return undefined;

  const byKey = agents.filter((agent) => {
    const metadata = agent.metadata ?? {};
    const explicitKey = normalizedMetadataValue(metadata.squadiaAgentKey)
      || normalizedMetadataValue(metadata.agentKey)
      || normalizedMetadataValue(metadata.slug);
    return explicitKey === wanted || normalizeTarget(agent.urlKey) === wanted;
  });
  if (byKey.length > 0) return uniqueOrActive(byKey);

  const byName = agents.filter((agent) => normalizeTarget(agent.name) === wanted);
  if (byName.length > 0) return uniqueOrActive(byName);

  const roleMatches = agents.filter((agent) => normalizeTarget(agent.role) === wanted);
  return roleMatches.length === 1 ? roleMatches[0] : undefined;
}

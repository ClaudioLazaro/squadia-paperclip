export interface RoutingAgent {
  id: string;
  name: string;
  role?: string | null;
  urlKey?: string | null;
}

function normalizeTarget(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Resolve an agency specialist by exact name first (roles repeat across the
 * team — e.g. designers and general agents), then urlKey, then a unique role.
 */
export function findAgentByTarget<T extends RoutingAgent>(
  agents: T[],
  target: string,
): T | undefined {
  const wanted = normalizeTarget(target);
  if (!wanted) return undefined;

  const byName = agents.find((agent) => normalizeTarget(agent.name) === wanted);
  if (byName) return byName;

  const byUrlKey = agents.find((agent) => normalizeTarget(agent.urlKey) === wanted);
  if (byUrlKey) return byUrlKey;

  const roleMatches = agents.filter((agent) => normalizeTarget(agent.role) === wanted);
  return roleMatches.length === 1 ? roleMatches[0] : undefined;
}

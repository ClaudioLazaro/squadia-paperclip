import type { OrgNode } from "../../api/agents";

export interface ChartGeometry {
  leaderWidth: number; leaderHeight: number;
  managerWidth: number; managerHeight: number;
  memberWidth: number; memberHeight: number;
  gap: number; levelGap: number; padding: number; taskHeight: number;
  sparsePadding: number; fitZoomMax: number; sparseFitZoomMax: number;
}
export interface LayoutNode {
  id: string; name: string; role: string; status: string;
  x: number; y: number; width: number; height: number;
  depth: number; tier: 1 | 2 | 3; leader: boolean; children: LayoutNode[];
  offsetX?: number; offsetY?: number;
}
interface Block { roots: LayoutNode[]; width: number; height: number }
function shift(node: LayoutNode, x: number, y: number) {
  node.offsetX = (node.offsetX ?? 0) + x;
  node.offsetY = (node.offsetY ?? 0) + y;
}
function resolvePositions(node: LayoutNode, x = 0, y = 0) {
  x += node.offsetX ?? 0; y += node.offsetY ?? 0;
  node.x += x; node.y += y;
  node.children.forEach(child => resolvePositions(child, x, y));
  delete node.offsetX; delete node.offsetY;
}
function pack(blocks: Block[], columns: number, gap: number): Block {
  const rows: Block[][] = [];
  for (let i = 0; i < blocks.length; i += columns) rows.push(blocks.slice(i, i + columns));
  const width = Math.max(0, ...rows.map(row => row.reduce((sum, b) => sum + b.width, 0) + (row.length - 1) * gap));
  let y = 0;
  const roots: LayoutNode[] = [];
  for (const row of rows) {
    // Keep partial rows aligned so connector lanes stay between columns.
    let x = 0;
    for (const block of row) {
      block.roots.forEach(node => { shift(node, x, y); roots.push(node); });
      x += block.width + gap;
    }
    y += Math.max(...row.map(b => b.height)) + gap;
  }
  return { roots, width, height: Math.max(0, y - gap) };
}

function balancedMemberColumns(count: number, targetHeight: number, g: ChartGeometry): number {
  const maxColumns = Math.min(count, 3);
  let bestColumns = 1;
  let bestScore = Infinity;
  for (let columns = 1; columns <= maxColumns; columns++) {
    const rows = Math.ceil(count / columns);
    const height = rows * g.memberHeight + Math.max(0, rows - 1) * g.gap;
    const width = columns * g.memberWidth + Math.max(0, columns - 1) * g.gap;
    const score = Math.abs(height - targetHeight) * 1000 + width;
    if (score < bestScore) {
      bestScore = score;
      bestColumns = columns;
    }
  }
  return bestColumns;
}

/** Pack three fixed card tiers; keep source traversal and packing passes bounded. */
export function layoutOrganization(roots: OrgNode[], viewport: { width: number; height: number }, g: ChartGeometry): Block & { maxFitZoom: number } {
  let count = 0;
  const snapshot = (node: OrgNode): OrgNode => {
    count++;
    const { reports, ...fields } = node;
    return { ...fields, reports: reports.map(snapshot) };
  };
  const source = roots.map(snapshot);
  // Small organizations should feel centered and roomy, not like oversized posters.
  const density = Math.min(1, Math.max(0, (count - 4) / 8));
  const padding = g.sparsePadding + (g.padding - g.sparsePadding) * density;
  const maxFitZoom = g.sparseFitZoomMax + (g.fitZoomMax - g.sparseFitZoomMax) * density;
  if (!source.length) return { roots: [], width: 0, height: 0, maxFitZoom };
  const availableWidth = Math.max(1, viewport.width - g.padding);
  const availableHeight = Math.max(1, viewport.height - g.padding);
  const fitScale = (block: Block) => Math.min(availableWidth / block.width, availableHeight / block.height, maxFitZoom);
  const arrange = (columns: number): Block => {
    const build = (node: OrgNode, depth: number): Block => {
      const reports = node.reports;
      const leader = reports.length > 0;
      const tier = !leader ? 3 : depth === 0 ? 1 : 2;
      const width = tier === 1 ? g.leaderWidth : tier === 2 ? g.managerWidth : g.memberWidth;
      const height = tier === 1 ? g.leaderHeight : tier === 2 ? g.managerHeight : g.memberHeight;
      const childBlocks = reports.map(child => build(child, depth + 1));
      const teams = childBlocks.filter(block => block.roots[0].leader);
      const members = childBlocks.filter(block => !block.roots[0].leader);
      // A mixed leadership team keeps its individual contributors beside the
      // leader columns, packed into the grid shape closest to the height of
      // the leadership branches so the team reads as one balanced row instead
      // of a tall, lopsided side column.
      const memberColumns = teams.length && members.length
        ? balancedMemberColumns(members.length, Math.max(...teams.map(block => block.height)), g)
        : 1;
      const branches = teams.length && members.length
        ? [...teams, pack(members, memberColumns, g.gap)]
        : childBlocks;
      const children = pack(branches, columns, g.gap);
      const blockWidth = Math.max(width, children.width);
      children.roots.forEach(child => shift(child, (blockWidth - children.width) / 2, height + g.levelGap));
      return {
        roots: [{ id: node.id, name: node.name, role: node.role, status: node.status, x: (blockWidth - width) / 2, y: 0, width, height, depth, tier, leader, children: children.roots }],
        width: blockWidth,
        height: height + (children.roots.length ? g.levelGap + children.height : 0),
      };
    };
    const candidate = pack(source.map(root => build(root, 0)), columns, g.levelGap);
    return { ...candidate, width: candidate.width + padding * 2, height: candidate.height + padding * 2 };
  };
  let best = arrange(1);
  let bestScore = -Infinity;
  for (let columns = 1; columns <= 6; columns++) {
    const candidate = columns === 1 ? best : arrange(columns);
    const scale = fitScale(candidate);
    const coverage = candidate.width * candidate.height * scale * scale / Math.max(1, viewport.width * viewport.height);
    const score = scale * (0.8 + coverage * 0.2);
    if (score > bestScore) {
      best = candidate; bestScore = score;
    }
  }
  best.roots.forEach(root => { shift(root, padding, padding); resolvePositions(root); });
  return { ...best, maxFitZoom };
}

export interface ReportingRoute {
  parent: LayoutNode;
  child: LayoutNode;
  points: Array<{ x: number; y: number }>;
  path: string;
}

function flattenNodes(nodes: LayoutNode[]): LayoutNode[] {
  return nodes.flatMap(node => [node, ...flattenNodes(node.children)]);
}

function cleanPolyline(raw: Array<{ x: number; y: number }>) {
  const points: Array<{ x: number; y: number }> = [];
  for (const point of raw) {
    const last = points[points.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.01 && Math.abs(last.y - point.y) < 0.01) continue;
    points.push(point);
  }
  return points;
}

/** Pick the free vertical corridor closest to the preferred column lane. */
function safeLaneX(preferred: number, yStart: number, yEnd: number, cards: LayoutNode[], gap: number) {
  const blocked = cards
    .filter(card => card.y < yEnd - 0.5 && card.y + card.height > yStart + 0.5)
    .map(card => [card.x, card.x + card.width] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [start, end] of blocked) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1] + 0.01) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  if (!merged.some(([start, end]) => preferred > start - 1 && preferred < end + 1)) return preferred;
  const margin = Math.min(4, gap / 8);
  let best = preferred;
  let bestDistance = Infinity;
  const consider = (start: number, end: number) => {
    if (end - start < margin * 2) return;
    const candidate = Math.min(Math.max(preferred, start + margin), end - margin);
    const distance = Math.abs(candidate - preferred);
    if (distance < bestDistance) { best = candidate; bestDistance = distance; }
  };
  let cursor = -Infinity;
  for (const [start, end] of merged) { consider(cursor, start); cursor = Math.max(cursor, end); }
  consider(cursor, Infinity);
  return best;
}

/** Draw one centered trunk and shared bus per parent, with top-center child drops. */
export function routeReportingEdges(roots: LayoutNode[], gap: number): ReportingRoute[] {
  const routes: ReportingRoute[] = [];
  const cards = flattenNodes(roots);
  const push = (parent: LayoutNode, child: LayoutNode, raw: Array<{ x: number; y: number }>) => {
    const points = cleanPolyline(raw);
    routes.push({ parent, child, points, path: points.map((point, i) => `${i ? "L" : "M"} ${point.x} ${point.y}`).join(" ") });
  };
  const visit = (parent: LayoutNode) => {
    const children = parent.children;
    if (!children.length) return;
    const trunkX = parent.x + parent.width / 2;
    const bottom = parent.y + parent.height;
    const firstRow = Math.min(...children.map(child => child.y));
    const busY = bottom + (firstRow - bottom) / 2;
    const elbow = Math.min(12, gap / 2, Math.max(2, (firstRow - bottom) / 2 - 1));
    const singleRow = new Set(children.map(child => Math.round(child.y * 100) / 100)).size === 1;
    if (singleRow) {
      for (const child of children) {
        const childX = child.x + child.width / 2;
        push(parent, child, Math.abs(childX - trunkX) < 0.01
          ? [{ x: trunkX, y: bottom }, { x: childX, y: child.y }]
          : [{ x: trunkX, y: bottom }, { x: trunkX, y: busY }, { x: childX, y: busY }, { x: childX, y: child.y }]);
      }
    } else {
      // Wrapped rows share a column lane; keep the lane outside every card.
      const columns = new Map<number, LayoutNode[]>();
      for (const child of children) {
        const key = Math.round(child.x * 100) / 100;
        const column = columns.get(key) ?? [];
        column.push(child);
        columns.set(key, column);
      }
      for (const [columnX, column] of [...columns.entries()].sort((a, b) => a[0] - b[0])) {
        const entryYs = column.map(child => child.y - elbow);
        const laneX = safeLaneX(columnX - gap / 2, busY, Math.max(...entryYs), cards, gap);
        column.forEach((child, index) => {
          const childX = child.x + child.width / 2;
          const entryY = entryYs[index];
          push(parent, child, [
            { x: trunkX, y: bottom }, { x: trunkX, y: busY }, { x: laneX, y: busY },
            { x: laneX, y: entryY }, { x: childX, y: entryY }, { x: childX, y: child.y },
          ]);
        });
      }
    }
    children.forEach(visit);
  };
  roots.forEach(visit);
  return routes;
}

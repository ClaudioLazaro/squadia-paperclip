import { describe, expect, it } from "vitest";
import { layoutOrganization, routeReportingEdges, type LayoutNode, type ChartGeometry } from "./layout";
import type { OrgNode } from "../../api/agents";
const geometry: ChartGeometry = { leaderWidth: 280, leaderHeight: 368, managerWidth: 232, managerHeight: 320, memberWidth: 192, memberHeight: 116, gap: 32, levelGap: 72, padding: 48, taskHeight: 32, sparsePadding: 80, fitZoomMax: 1.25, sparseFitZoomMax: 1 };
const node = (id: string, reports: OrgNode[] = []): OrgNode => ({ id, name: id, role: "general", status: "idle", reports });
function flatten(roots: LayoutNode[]): LayoutNode[] { return roots.flatMap(root => [root, ...flatten(root.children)]); }
describe("compact organization layout", () => {
  it("wraps broad teams, cascades leaders, and keeps every card separate", () => {
    const tree = [node("ceo", [node("cto", Array.from({ length: 12 }, (_, i) => node(`eng-${i}`))), node("cmo", Array.from({ length: 4 }, (_, i) => node(`mkt-${i}`))), node("staff")])];
    for (const viewport of [{ width: 1500, height: 900 }, { width: 390, height: 750 }]) {
      const result = layoutOrganization(tree, viewport, geometry);
      const nodes = flatten(result.roots);
      expect(nodes).toHaveLength(20);
      expect(nodes[0].width).toBeGreaterThan(nodes[1].width);
      expect(nodes[1].height).toBeGreaterThan(nodes[2].height);
      expect(new Set(nodes.filter(n => n.id.startsWith("eng-")).map(n => n.y)).size).toBeGreaterThan(1);
      for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }
      const scale = Math.min(viewport.width / result.width, viewport.height / result.height);
      expect(result.height * scale).toBeGreaterThan(viewport.height * 0.65);
    }
  });
  it("lays out two leadership branches and five specialists as a balanced compact grid", () => {
    const tree = [node("ceo", [
      node("diretor", [node("landing")]),
      node("head", [node("social")]),
      ...["copy", "dev", "cs", "pesquisa", "sdr"].map(id => node(id)),
    ])];
    const result = layoutOrganization(tree, { width: 1192, height: 882 }, geometry);
    const nodes = flatten(result.roots);
    const members = ["copy", "dev", "cs", "pesquisa", "sdr"].map(id => nodes.find(n => n.id === id)!);
    // Five direct contributors must not stack in one tall column.
    expect(new Set(members.map(n => n.x)).size).toBeGreaterThan(1);
    expect(new Set(members.map(n => n.y)).size).toBeGreaterThan(1);
    expect(Math.max(...members.map(n => n.y + n.height)) - Math.min(...members.map(n => n.y))).toBeLessThan(480);
    // The chart stays balanced rather than wide-and-short or a single narrow tower.
    expect(result.width).toBeLessThanOrEqual(1300);
    expect(result.height).toBeLessThanOrEqual(1150);
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    }
  });
  it("keeps a mixed team's ICs beside its leaders", () => {
    const tree = [node("ceo", [
      node("cto", Array.from({ length: 12 }, (_, i) => node(`eng-${i}`))),
      node("cmo", Array.from({ length: 4 }, (_, i) => node(`mkt-${i}`))),
      ...Array.from({ length: 4 }, (_, i) => node(`staff-${i}`)),
    ])];
    const result = layoutOrganization(tree, { width: 1500, height: 900 }, geometry);
    const nodes = flatten(result.roots);
    const cto = nodes.find(n => n.id === "cto")!;
    expect(nodes.find(n => n.id === "staff-0")!.y).toBe(cto.y);
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const aBottom = a.y + a.height;
      const bBottom = b.y + b.height;
      expect(a.x + a.width <= b.x || b.x + b.width <= a.x || aBottom <= b.y || bBottom <= a.y).toBe(true);
    }
  });
  it("routes reports with one centered trunk, a shared bus, and top-center drops", () => {
    const tree = [node("ceo", ["diretor", "operacao", "aquisicao", "pesquisa", "comercial"].map(id => node(id)))];
    const result = layoutOrganization(tree, { width: 1770, height: 1030 }, geometry);
    const [ceo] = result.roots;
    const routes = routeReportingEdges(result.roots, geometry.gap);
    const trunkX = ceo.x + ceo.width / 2;
    const bottom = ceo.y + ceo.height;
    const busY = bottom + (ceo.children[0].y - bottom) / 2;
    expect(routes).toHaveLength(ceo.children.length);
    for (const route of routes) {
      const child = route.child;
      const childX = child.x + child.width / 2;
      expect(route.points[0]).toEqual({ x: trunkX, y: bottom });
      expect(route.points[route.points.length - 1]).toEqual({ x: childX, y: child.y });
      if (childX === trunkX) {
        expect(route.points).toEqual([{ x: trunkX, y: bottom }, { x: childX, y: child.y }]);
      } else {
        expect(route.points[route.points.length - 2]).toEqual({ x: childX, y: busY });
      }
      for (const point of route.points) {
        expect(point.x === trunkX || point.x === childX || point.y === busY).toBe(true);
      }
    }
  });
  it("routes broad and stacked teams orthogonally between parent bottoms and child tops without crossing cards", () => {
    const tree = [node("ceo", [node("cmo", Array.from({ length: 4 }, (_, i) => node(`mkt-${i}`))), node("cto", Array.from({ length: 12 }, (_, i) => node(`eng-${i}`))), ...Array.from({ length: 4 }, (_, i) => node(`staff-${i}`))])];
    for (const viewport of [{ width: 1500, height: 900 }, { width: 390, height: 750 }]) {
      const result = layoutOrganization(tree, viewport, geometry);
      const nodes = flatten(result.roots);
      const routes = routeReportingEdges(result.roots, geometry.gap);
      expect(routes).toHaveLength(nodes.length - 1);
      for (const route of routes) {
        const parent = route.parent;
        const child = route.child;
        expect(route.points[0]).toEqual({ x: parent.x + parent.width / 2, y: parent.y + parent.height });
        expect(route.points[route.points.length - 1]).toEqual({ x: child.x + child.width / 2, y: child.y });
      }
      const segments = routes.flatMap(route => route.points.slice(1).map((end, i) => ({ start: route.points[i], end })));
      for (const segment of segments) {
        const { start: a, end: b } = segment;
        expect(a.x === b.x || a.y === b.y).toBe(true);
        for (const card of nodes) {
          const inside = a.x === b.x
            ? a.x > card.x && a.x < card.x + card.width && Math.max(a.y, b.y) > card.y && Math.min(a.y, b.y) < card.y + card.height
            : a.y > card.y && a.y < card.y + card.height && Math.max(a.x, b.x) > card.x && Math.min(a.x, b.x) < card.x + card.width;
          expect(inside, `Line crosses ${card.id}`).toBe(false);
        }
      }
    }
  });
  it("uses exactly three stable tiers, including deeper leads and root-level contributors", () => {
    const tree = [node("ceo", [node("cto", [node("team-lead", [node("engineer")])]), node("staff")]), node("independent")];
    for (const viewport of [{ width: 1500, height: 900 }, { width: 2400, height: 1600 }, { width: 390, height: 750 }]) {
      const nodes = new Map(flatten(layoutOrganization(tree, viewport, geometry).roots).map(n => [n.id, n]));
      expect(nodes.get("ceo")).toMatchObject({ tier: 1, width: geometry.leaderWidth, height: geometry.leaderHeight });
      for (const id of ["cto", "team-lead"]) expect(nodes.get(id)).toMatchObject({ tier: 2, width: geometry.managerWidth, height: geometry.managerHeight });
      for (const id of ["engineer", "staff", "independent"]) expect(nodes.get(id)).toMatchObject({ tier: 3, width: geometry.memberWidth, height: geometry.memberHeight });
      for (const leader of [...nodes.values()].filter(n => n.leader)) expect(leader.height).toBeGreaterThan(leader.width);
    }
  });
  it("caps sparse organizations at natural size with generous, symmetric padding", () => {
    for (const tree of [[node("solo")], [node("lead", [node("report")])], [node("first"), node("second")]]) {
      const result = layoutOrganization(tree, { width: 2400, height: 1600 }, geometry);
      const nodes = flatten(result.roots);
      expect(result.maxFitZoom).toBe(1);
      expect(Math.min(...nodes.map(n => n.x))).toBe(geometry.sparsePadding);
      expect(Math.min(...nodes.map(n => n.y))).toBe(geometry.sparsePadding);
      expect(result.width - Math.max(...nodes.map(n => n.x + n.width))).toBe(geometry.sparsePadding);
      expect(result.height - Math.max(...nodes.map(n => n.y + n.height))).toBe(geometry.sparsePadding);
      expect(nodes[0].width).toBe(nodes[0].leader ? geometry.leaderWidth : geometry.memberWidth);
    }
  });
  it("handles a large roster without revisiting source subtrees quadratically", () => {
    let reads = 0;
    const root = node("root", Array.from({ length: 500 }, (_, i) => node(`agent-${i}`)));
    const reports = root.reports;
    Object.defineProperty(root, "reports", { get: () => { reads++; if (reads > 30) throw new Error("Repeated subtree scan"); return reports; } });
    const result = layoutOrganization([root], { width: 1500, height: 900 }, geometry);
    expect(flatten(result.roots)).toHaveLength(501);
    expect(reads).toBeLessThanOrEqual(18);
  });
});

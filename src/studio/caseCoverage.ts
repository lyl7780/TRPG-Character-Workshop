import type { Definition } from "../contracts";
import type { FlowHop } from "../engine";

export type TestTrace = {
  visited: Set<string>;
  exits: Map<string, Set<string>>;
};
const key = (node: string, port: string) => node + ":" + port;
export function startTrace(start: string): TestTrace {
  return { visited: new Set([start]), exits: new Map() };
}
export function addTraversal(
  trace: TestTrace,
  hops: FlowHop[],
  destination: string,
) {
  for (const { node, port, target } of hops) {
    trace.visited.add(node);
    trace.visited.add(target);
    const id = key(node, port);
    const targets = trace.exits.get(id) ?? new Set<string>();
    targets.add(target);
    trace.exits.set(id, targets);
  }
  // Direct repair jumps and automatic re-entry into a common prefix reach a
  // node without following any of the configured exits on the page.
  trace.visited.add(destination);
}

type Hit = { cases: number[] };
function count(items: Hit[]) {
  return {
    hit: items.filter((item) => item.cases.length > 0).length,
    total: items.length,
  };
}

// Reference cases by their one-based position in the exported report, never
// by browser-local IDs, input values, or user-supplied labels.
export function caseCoverage(
  def: Definition,
  items: readonly { id: string }[],
  results: ReadonlyMap<string, { trace: TestTrace; issue: string }>,
) {
  const tested = items.flatMap(({ id }, i) => {
    const result = results.get(id);
    return result ? [{ number: i + 1, ...result }] : [];
  });
  const byNode = def.flows.nodes.map((node) => {
    const cases = tested
      .filter((t) => t.trace.visited.has(node.id))
      .map((t) => t.number);
    const exits =
      node.type === "end"
        ? []
        : Object.entries(node.out).map(([port, target]) => {
            const cases: number[] = [];
            const redirected = new Map<string, number[]>();
            for (const t of tested) {
              const actual = t.trace.exits.get(key(node.id, port));
              if (!actual?.size) continue;
              cases.push(t.number);
              for (const id of actual) {
                if (id === target) continue;
                const hits = redirected.get(id) ?? [];
                hits.push(t.number);
                redirected.set(id, hits);
              }
            }
            return {
              port,
              target,
              cases,
              redirected: [...redirected].map(([target, cases]) => ({
                target,
                cases,
              })),
            };
          });
    return { id: node.id, type: node.type, cases, exits };
  });
  const decisions = byNode
    .filter((n) => n.type === "branch" || n.type === "validate")
    .flatMap((n) => n.exits);
  return {
    tested: tested.length,
    interrupted: tested.filter((t) => !!t.issue).length,
    nodes: count(byNode),
    exits: count(byNode.flatMap((n) => n.exits)),
    decisions: count(decisions),
    byNode,
  };
}
export type Coverage = ReturnType<typeof caseCoverage>;

export type CanvasReview = {
  tested: number;
  total: number;
  nodes: Map<string, { count: number; missing: string[] }>;
};
export function canvasReview(coverage: Coverage, total: number): CanvasReview {
  const nodes = new Map(
    coverage.byNode.map((n) => [
      n.id,
      {
        count: n.cases.length,
        missing: n.exits.filter((e) => !e.cases.length).map((e) => e.port),
      },
    ]),
  );
  return { tested: coverage.tested, total, nodes };
}

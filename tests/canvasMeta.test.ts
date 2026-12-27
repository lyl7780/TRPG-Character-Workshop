import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { strToU8, strFromU8, unzipSync, zipSync } from "fflate";
import templates from "../templates/studio.json";
import { blankProject, starterProject } from "../src/studio/start";
import {
  addNode,
  addPage,
  removePage,
  detachNode,
  compile,
  packProject,
  fromMod,
  unpackProject,
  previewProject,
} from "../src/studio/project";
import {
  checkCanvas,
  disband,
  findGroup,
  foldedGraph,
  groupConnections,
  groupIssue,
  saveGroup,
  setNote,
  noteLimit,
  type FlowGroup,
} from "../src/studio/canvasMeta";
import { findNodes, flowIndex } from "../src/studio/flowIndex";
import { explainImport } from "../src/studio/fileImport";

const create = () => starterProject(templates.branchJourney);
const routes: FlowGroup = {
  id: "routes",
  label: "两条路线",
  color: "green",
  note: "检查两份行装",
  nodes: ["high", "low"],
};
const entry: FlowGroup = {
  id: "entry",
  label: " 起点 A ",
  color: "blue",
  note: "",
  nodes: ["begin", "fork"],
};

describe("Author-only canvas metadata", () => {
  it("enforces unique labels and membership, and leaves a valid draft untouched after rejected edits", () => {
    const p = create();
    saveGroup(p, entry);
    expect(findGroup(p, "fork")?.label).toBe("起点 A");
    const original = structuredClone(p.canvas);
    for (const invalid of [
      { ...routes, label: "起点 ａ" },
      { ...routes, label: "　" },
      { ...routes, nodes: ["fork", "high"] },
      { ...routes, nodes: ["low"] },
      { ...routes, nodes: ["low", "low"] },
      { ...routes, nodes: ["low", "missing"] },
      { ...routes, note: "x".repeat(noteLimit + 1) },
    ]) {
      expect(() => saveGroup(p, invalid)).toThrow();
      expect(p.canvas).toEqual(original);
    }
    saveGroup(p, routes);
    expect(groupIssue(p, { ...entry, nodes: [] })).toContain("至少保留一个");
    saveGroup(p, { ...entry, nodes: ["begin"] });
    saveGroup(p, { ...routes, color: "red", nodes: ["fork", ...routes.nodes] });
    expect(findGroup(p, "fork")?.color).toBe("red");
    expect(entry.nodes).toEqual(["begin", "fork"]);
  });
  it("keeps searchable hints separate from reported errors, clearing only the requested entry", () => {
    const p = create();
    saveGroup(p, routes);
    setNote(p, "low", "核实渡船费用");
    setNote(p, "low", "核实船票Ｘ２");
    const entries = flowIndex(p.def, [], p.canvas);
    expect(findNodes(entries, "两条路线 行装", "all")).toHaveLength(2);
    expect(findNodes(entries, "船票x2", "all").map((r) => r.entry.id)).toEqual([
      "low",
    ]);
    expect(findNodes(entries, "船票", "issues")).toHaveLength(0);
    expect(() => setNote(p, "high", "x".repeat(noteLimit + 1))).toThrow();
    expect(() => setNote(p, "missing", "备注")).toThrow();
    disband(p, routes.id);
    expect(p.canvas?.notes).toEqual([{ node: "low", text: "核实船票Ｘ２" }]);
    setNote(p, "low", "");
    expect(p.canvas).toBeUndefined();
  });
  it("removes deleted notes in both delete modes and drops a group only after its last member", () => {
    const p = create();
    saveGroup(p, routes);
    setNote(p, "high", "山");
    setNote(p, "low", "河");
    removePage(p, "high");
    expect(p.canvas?.groups[0].nodes).toEqual(["low"]);
    expect(p.canvas?.notes).toEqual([{ node: "low", text: "河" }]);
    expect(unpackProject(packProject(p)).canvas).toEqual(p.canvas);
    detachNode(p, "low");
    expect(p.canvas).toBeUndefined();
    expect(unzipSync(packProject(p))["canvas.json"]).toBeUndefined();
  });
  it("folds without changing the graph, preserves port counts and distinguishes returning paths", () => {
    const p = create();
    saveGroup(p, routes);
    saveGroup(p, entry);
    const old = structuredClone(p);
    const all = foldedGraph(p, new Set(["entry", "routes"]));
    expect(Object.keys(all.layout)).toHaveLength(4);
    expect(all.aliases.get("begin")).toBe("#entry");
    expect(all.internal.get("#entry")).toBe(1);
    expect(all.lines).toEqual(
      expect.arrayContaining([
        { from: "#entry", to: "#routes", ports: ["yes", "no"] },
        { from: "#routes", to: "#entry", ports: ["back", "back"] },
        { from: "#routes", to: "join", ports: ["confirm", "confirm"] },
        { from: "join", to: "#routes", ports: ["back"] },
        { from: "join", to: "finish", ports: ["confirm"] },
      ]),
    );
    const open = foldedGraph(p, new Set());
    expect(open.lines).toHaveLength(9);
    const edges = groupConnections(p);
    expect(edges.get("entry")).toHaveLength(4);
    expect(edges.get("routes")).toHaveLength(7);
    expect(edges.get("entry")).toContainEqual({
      source: "fork",
      port: "no",
      target: "low",
    });
    expect(open.layout).toEqual(p.layout);
    expect(p).toEqual(old);
    const first = p.def.flows.nodes.find((n) => n.id === "high")!;
    if (first.type !== "page") throw Error("missing page");
    first.out.confirm = "begin";
    const mixed = foldedGraph(p, new Set(["routes"]));
    expect(
      mixed.lines.filter((l) => l.from === "#routes" && l.to === "begin"),
    ).toHaveLength(2);
  });
  it("only merges outgoing paths for a folded endpoint, never for an ordinary branch", () => {
    const p = create();
    saveGroup(p, routes);
    const fork = p.def.flows.nodes.find((n) => n.id === "fork")!;
    if (fork.type !== "branch") throw Error("missing branch");
    fork.out.no = fork.out.yes;
    expect(
      foldedGraph(p, new Set()).lines.filter((l) => l.from === "fork"),
    ).toHaveLength(2);
    expect(
      foldedGraph(p, new Set(["routes"])).lines.filter(
        (l) => l.from === "fork",
      ),
    ).toHaveLength(1);
    fork.out.no = "";
    expect(groupConnections(p).get("routes")).toHaveLength(6);
  });
  it("round-trips optional metadata for both project formats with byte-identical player files", async () => {
    const legacy = await fromMod(readFileSync("public/starlight.trpgmod"));
    for (const p of [legacy, create()]) {
      const prior = await compile(p);
      const base = unzipSync(packProject(p));
      expect(base["canvas.json"]).toBeUndefined();
      const ids = p.def.flows.nodes.slice(0, 2).map((n) => n.id);
      saveGroup(p, { ...entry, nodes: ids });
      setNote(p, ids[0], "内部待办 <标记> &\n跨行");
      const bytes = packProject(p),
        files = unzipSync(bytes);
      expect(strFromU8(files["project.json"])).toBe(
        strFromU8(base["project.json"]),
      );
      expect(JSON.parse(strFromU8(files["canvas.json"]))).toEqual(p.canvas);
      const { project, fixes } = previewProject(bytes);
      expect(fixes).toEqual([]);
      expect(project.canvas).toEqual(p.canvas);
      expect(project.layout).toEqual(p.layout);
      const after = await compile(project);
      expect(Buffer.from(after.bytes).equals(Buffer.from(prior.bytes))).toBe(
        true,
      );
      expect((await fromMod(after.bytes)).canvas).toBeUndefined();
    }
  });
  it("rejects unreadable, stale and unsupported metadata instead of quietly losing it", () => {
    const p = create();
    saveGroup(p, routes);
    setNote(p, "low", "备注");
    const base = unzipSync(packProject(p));
    const canvas = p.canvas!;
    for (const bad of [
      new Uint8Array([194, 0]),
      strToU8("{"),
      strToU8("null"),
      ...[
        { ...canvas, format: "tcw.canvas/2" },
        { ...canvas, extra: true },
        { ...canvas, notes: [...canvas.notes, ...canvas.notes] },
        { ...canvas, notes: [{ node: "ghost", text: "过时" }] },
        { ...canvas, groups: [{ ...routes, color: "fake" }] },
        { ...canvas, groups: [{ ...routes, nodes: [] }] },
        { ...canvas, groups: [{ ...routes, nodes: ["high", "ghost"] }] },
        { ...canvas, groups: [{ ...routes, id: "#join" }] },
      ].map((v) => strToU8(JSON.stringify(v))),
    ]) {
      const file = zipSync({ ...base, "canvas.json": bad });
      expect(() => previewProject(file)).toThrow("无法保留流程分组与备注");
      try {
        unpackProject(file);
        throw Error("did not reject invalid notes");
      } catch (e) {
        expect(JSON.stringify(explainImport(e, "工程.trpgproject"))).toContain(
          "canvas.json",
        );
      }
    }
    expect(() =>
      unpackProject(zipSync({ ...base, "other.json": strToU8("{}") })),
    ).toThrow();
    expect(() =>
      checkCanvas({ ...canvas, groups: [routes, routes] }, p.def.flows.nodes),
    ).toThrow();
  });
});
describe("in-place insertion", () => {
  it("preserves all manually positioned cards, metadata and matching back edges", () => {
    const p = create();
    saveGroup(p, routes);
    p.layout.high = { x: 11981, y: 11999 };
    const previous = structuredClone(p.layout);
    addPage(p, "high", "info", "notice");
    expect(p.layout).toMatchObject(previous);
    expect(p.layout.info.x).toBeLessThan(12000);
    expect(p.layout.info.y).toBeLessThan(12000);
    expect(p.def.flows.nodes.find((n) => n.id === "join")).toMatchObject({
      out: { back: "info" },
    });
    const info = structuredClone(p.layout.info);
    addPage(p, "high", "added");
    expect(p.layout).toMatchObject({ ...previous, info });
    expect(p.def.flows.nodes.find((n) => n.id === "high")).toMatchObject({
      out: { confirm: "added" },
    });
    expect(p.def.flows.nodes.find((n) => n.id === "added")).toMatchObject({
      out: { confirm: "info", back: "high" },
    });
    expect(p.def.flows.nodes.find((n) => n.id === "info")).toMatchObject({
      out: { confirm: "join", back: "added" },
    });
    expect(p.canvas?.groups[0]).toEqual(routes);
    const roundtrip = unpackProject(packProject(p));
    expect(roundtrip.layout).toEqual(p.layout);
    removePage(p, "added");
    removePage(p, "info");
    expect(p.layout).toEqual(previous);
  });
  it("finds a new free column even when offset nodes block the entire default grid", () => {
    const p = blankProject();
    for (let i = 0; i < 119; i++) {
      const id = addNode(p, i === 0 ? "page" : "notice", "step" + i);
      p.layout[id] = {
        x: 54 + (i % 4) * 272 + 136,
        y: 102 + Math.floor(i / 4) * 384 + 96,
      };
    }
    const prev = structuredClone(p.layout);
    const id = addNode(p, "end");
    expect(p.layout[id].x).toBeGreaterThan(598);
    expect(p.layout[id].y).toBeLessThan(12000);
    for (const at of Object.values(prev))
      expect(
        Math.abs(at.x - p.layout[id].x) >= 210 ||
          Math.abs(at.y - p.layout[id].y) >= 120,
      ).toBe(true);
    expect(unpackProject(packProject(p)).layout).toEqual(p.layout);
    expect(() => addPage(p, "step0", "extra")).toThrow("120");
    expect(p.layout.extra).toBeUndefined();
  });
});

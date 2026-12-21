import { checkCatalog, checkRecord, checkRecordTests, rank, validate, type ComponentRecord } from "@mark1russell7/splay/catalog";
import { describe, expect, it } from "vitest";
import { FakeDocument } from "../test/fake-dom.ts";
import * as catalogEntry from "./catalog.ts";
import * as rootEntry from "./index.ts";
import { LAG_HUD_CATALOG, LAG_HUD_PARTS, type LagHudViewInput, type LagSource } from "./catalog.ts";

// The assignment is a check of the types: each record has each field of a component record.
const CATALOG: readonly ComponentRecord[] = LAG_HUD_CATALOG;

/** A source with no numbers: the contract test needs no browser. */
const quietSource = (): LagSource => ({ snapshot: () => [], onChange: () => () => undefined, onSlow: () => () => undefined, stop: () => undefined });

const mountOf = (record: ComponentRecord): ((element: never, input: LagHudViewInput) => { destroy(): void }) => {
  const mount = (catalogEntry as Record<string, unknown>)[record.module.export];
  if (typeof mount !== "function") throw new Error(`The entry /catalog has no function ${record.module.export}`);
  return mount as never;
};

describe("the catalog of the package", () => {
  it("is a correct catalog for splay", () => {
    expect(CATALOG.length).toBeGreaterThan(0);
    expect(checkCatalog(CATALOG)).toMatchObject({ tag: "ok" });
  });

  describe.each(CATALOG.map((record) => [record.id, record] as const))("the record %s", (_id, record) => {
    it("is a correct component record", () => {
      expect(checkRecord(record)).toMatchObject({ tag: "ok" });
    });

    it("passes validate with its preview", () => {
      expect(validate(CATALOG, record.id, record.preview.props, record.preview.rows)).toEqual([]);
    });

    it("accepts each fit fixture, and gives a problem at the field of each misfit fixture", () => {
      expect(record.tests.fit.length).toBeGreaterThan(0);
      expect(record.tests.misfit.length).toBeGreaterThan(0);
      expect(checkRecordTests(record)).toEqual([]);
      for (const misfit of record.tests.misfit) {
        const problems = validate(CATALOG, record.id, misfit.props, misfit.rows);
        expect(problems.map((p) => p.pointer), `the misfit at ${misfit.field}`).toContain(misfit.field);
      }
    });

    it("names an export of the entry /catalog, and a path of the shared files", () => {
      expect(catalogEntry).toHaveProperty(record.module.export);
      expect(mountOf(record)).toBeTypeOf("function");
      expect(record.module.href).toMatch(/^\/shared\/lag-hud\/catalog\.js$/);
    });

    it("mounts with each fit fixture, and destroy removes each node and each listener", () => {
      const mount = mountOf(record);
      for (const fixture of record.tests.fit) {
        const doc = new FakeDocument();
        const host = doc.createElement("div");
        const view = mount(host as never, { props: fixture.props as never, source: quietSource(), emit: () => undefined });
        expect(host.children).toHaveLength(1);
        expect(doc.live).toBeGreaterThan(0);
        view.destroy();
        expect(host.children).toEqual([]);
        expect(doc.live).toBe(0);
      }
    });

    it("ranks first for a question about lag", () => {
      expect(rank(CATALOG, { words: ["lag"] })[0]?.id).toBe(record.id);
    });
  });

  it("has a record for each part of the package that draws", () => {
    const ids = new Set(CATALOG.map((record) => record.id));
    const mounts = [...Object.keys(rootEntry), ...Object.keys(catalogEntry)].filter((name) => /^mount[A-Z]/.test(name));
    expect(mounts.length).toBeGreaterThan(0);
    for (const name of new Set(mounts)) {
      const id = (LAG_HUD_PARTS as Record<string, string>)[name];
      expect(id, `${name} has no record in LAG_HUD_PARTS`).toBeTypeOf("string");
      expect(ids.has(id!), `the record ${id} of ${name} is not in the catalog`).toBe(true);
    }
    // Each record is the record of one part at least, and the module of each record is a part of the package
    for (const record of CATALOG) {
      expect(Object.values(LAG_HUD_PARTS)).toContain(record.id);
      expect(Object.keys(LAG_HUD_PARTS)).toContain(record.module.export);
    }
  });
});

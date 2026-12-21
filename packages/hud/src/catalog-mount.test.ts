import type { Tracer } from "@opentelemetry/api";
import { describe, expect, it } from "vitest";
import { fakeHost, type FakeElement } from "../test/fake-dom.ts";
import { lagHudRows, LAG_HUD_RECORD, mountLagHudView, pageLagSource, type LagHudLogger, type LagHudSlowPayload, type LagHudTelemetry, type LagSource, type LongTask } from "./catalog.ts";
import type { LagStat } from "./meter.ts";

const stat = (name: string, p50: number, unit = "ms"): LagStat => ({ name, unit, kind: "histogram", count: 4, last: p50, p50, p95: p50 * 2, max: p50 * 3, sum: p50 * 4 });

/** A source of plain data: a test starts the change notice and the long task by hand. */
function fakeSource(stats: LagStat[] = []) {
  const changes = new Set<() => void>();
  const slows = new Set<(task: LongTask) => void>();
  let stopped = 0;
  const state = { stats, fail: false };
  const source: LagSource = {
    snapshot: () => {
      if (state.fail) throw new Error("no snapshot");
      return state.stats;
    },
    onChange: (listener) => (changes.add(listener), () => changes.delete(listener)),
    onSlow: (listener) => (slows.add(listener), () => slows.delete(listener)),
    stop: () => {
      stopped++;
    },
  };
  return { source, state, changes, slows, change: () => changes.forEach((l) => l()), slow: (task: LongTask) => slows.forEach((l) => l(task)), stopped: () => stopped };
}

interface FakeSpan {
  name: string;
  attributes: Record<string, unknown>;
  startTime?: unknown;
  endTime?: unknown;
  ended: number;
  status?: { code: number };
  exceptions: unknown[];
}

/** A telemetry of plain data: the spans, the counter and the histogram of the view. */
function fakeTelemetry(ids?: { traceId: string; spanId: string }) {
  const spans: FakeSpan[] = [];
  const adds: Array<[number, Record<string, unknown>]> = [];
  const records: Array<[number, Record<string, unknown>]> = [];
  const names: string[] = [];
  const tracer = {
    startSpan(name: string, options?: { attributes?: Record<string, unknown>; startTime?: unknown }) {
      const span: FakeSpan = { name, attributes: { ...options?.attributes }, startTime: options?.startTime, ended: 0, exceptions: [] };
      spans.push(span);
      return {
        setAttribute: (k: string, v: unknown) => void (span.attributes[k] = v),
        recordException: (e: unknown) => void span.exceptions.push(e),
        setStatus: (s: { code: number }) => void (span.status = s),
        end: (t?: unknown) => {
          span.ended++;
          span.endTime = t;
        },
        spanContext: () => ({ traceId: ids?.traceId ?? "0".repeat(32), spanId: ids?.spanId ?? "0".repeat(16), traceFlags: ids ? 1 : 0 }),
      };
    },
  } as unknown as Tracer;
  const meter = {
    createCounter: (name: string) => (names.push(name), { add: (v: number, a: Record<string, unknown>) => void adds.push([v, a]) }),
    createHistogram: (name: string) => (names.push(name), { record: (v: number, a: Record<string, unknown>) => void records.push([v, a]) }),
  } as unknown as NonNullable<LagHudTelemetry["meter"]>;
  return { telemetry: { tracer, meter } satisfies LagHudTelemetry, spans, adds, records, names };
}

function fakeLogger() {
  const lines: Array<{ level: string; message: string; args: unknown }> = [];
  const logger: LagHudLogger = { log: (level, message, args) => void lines.push({ level, message, args }) };
  return { logger, lines };
}

const STATS = [stat("lag_drift_histogram", 4), stat("lag_loaf_blocking_histogram", 80), stat("lag_web_vital_lcp_histogram", 1200), stat("lag_web_vital_cls_histogram", 0.05, "1")];

function mounted(options: Partial<Parameters<typeof mountLagHudView>[1]> & { stats?: LagStat[] } = {}) {
  const host = fakeHost();
  const feed = fakeSource(options.stats ?? STATS);
  const t = fakeTelemetry();
  const log = fakeLogger();
  const events: Array<[string, LagHudSlowPayload]> = [];
  const view = mountLagHudView(host as never, { source: feed.source, telemetry: t.telemetry, logger: log.logger, emit: (e, p) => void events.push([e, p]), ...options });
  const root = host.children[0]!;
  return { host, feed, t, log, events, view, root, doc: host.ownerDocument };
}

const cellsOf = (root: FakeElement): string[][] => root.all("tr").map((row) => row.children.map((c) => c.textContent ?? ""));

describe("lagHudRows", () => {
  it("gives the metrics of the chosen parts, in the order of the display", () => {
    const rows = lagHudRows(STATS, ["web-vitals", "lag"]);
    expect(rows.map((r) => r.label)).toEqual(["Timer lag", "Task lag", "INP", "LCP", "CLS", "FCP", "TTFB"]);
    expect(rows.find((r) => r.label === "LCP")?.stat?.p50).toBe(1200);
    expect(rows.find((r) => r.label === "INP")?.stat).toBeUndefined();
  });
});

describe("mountLagHudView", () => {
  it("draws a table with the numbers of each part, and a dash where the page has no value", () => {
    const { root } = mounted();
    expect(root.getAttribute("data-form")).toBe("corner");
    expect(root.getAttribute("data-corner")).toBe("bottom-right");
    expect(root.getAttribute("aria-label")).toBe("lag");
    const cells = cellsOf(root);
    expect(cells[0]).toEqual(["Metric", "p50", "p95", "max", "n"]);
    expect(cells.find((c) => c[0] === "Timer lag")).toEqual(["Timer lag", "4.0ms", "8.0ms", "12.0ms", "4"]);
    expect(cells.find((c) => c[0] === "CLS")).toEqual(["CLS", "0.05", "0.1", "0.15", "4"]);
    expect(cells.find((c) => c[0] === "INP")).toEqual(["INP", "–", "–", "–", "0"]);
    expect(root.all("th").filter((th) => th.getAttribute("scope") === "colgroup").map((th) => th.textContent)).toEqual(["Main-thread lag", "Long tasks", "Web Vitals"]);
    expect(root.all("p")[0]?.textContent).toBe("No long task yet");
  });

  it("shows only the chosen parts, in the inline form, with the theme of the host", () => {
    const { root } = mounted({ props: { parts: ["web-vitals"], form: "inline", title: "Vitals" }, theme: "dark" });
    expect(root.getAttribute("data-form")).toBe("inline");
    expect(root.getAttribute("data-theme")).toBe("dark");
    expect(root.getAttribute("aria-label")).toBe("Vitals");
    expect(root.all("th").filter((th) => th.getAttribute("scope") === "colgroup").map((th) => th.textContent)).toEqual(["Web Vitals"]);
    // The form inline has no button, and no line about the long tasks
    expect(root.all("button")[0]?.getAttribute("hidden")).toBe("");
    expect(root.all("p")[0]?.getAttribute("hidden")).toBe("");
  });

  it("makes a span and two metrics for each render, with the same attributes", () => {
    const { feed, t, view } = mounted();
    expect(t.names).toEqual(["lag_hud_renders", "lag_hud_render_duration_histogram"]);
    expect(t.spans.map((s) => s.name)).toEqual(["lag_hud.render"]);
    feed.change();
    view.update(null, { form: "inline" });
    expect(t.spans.map((s) => s.attributes["lag_hud.reason"])).toEqual(["mount", "change", "update"]);
    expect(t.spans.every((s) => s.ended === 1 && s.attributes["lag_hud.outcome"] === "ok")).toBe(true);
    expect(t.adds).toHaveLength(3);
    expect(t.records).toHaveLength(3);
    expect(t.records.every(([ms]) => ms >= 0)).toBe(true);
    expect(t.adds[2]![1]).toMatchObject({ "lag_hud.reason": "update", "lag_hud.form": "inline", "lag_hud.outcome": "ok" });
  });

  it("emits the event slow with the time, the duration and the trace of the long task", () => {
    const host = fakeHost();
    const feed = fakeSource(STATS);
    const t = fakeTelemetry({ traceId: "a".repeat(32), spanId: "b".repeat(16) });
    const events: Array<[string, LagHudSlowPayload]> = [];
    mountLagHudView(host as never, { source: feed.source, telemetry: t.telemetry, emit: (e, p) => void events.push([e, p]) });
    feed.slow({ time: 1_700_000_000_000, durationMs: 312.4, blockingMs: 262 });
    expect(events).toEqual([["slow", { time: 1_700_000_000_000, durationMs: 312.4, blockingMs: 262, traceId: "a".repeat(32), spanId: "b".repeat(16) }]]);
    const span = t.spans.find((s) => s.name === "lag_hud.slow")!;
    expect(span.startTime).toBe(1_700_000_000_000);
    expect(span.endTime).toBe(1_700_000_000_312.4);
    expect(host.children[0]!.all("p")[0]?.textContent).toBe("Last long task: 312 ms at 22:13:20 UTC");
  });

  it("leaves the trace out of the event slow when the page has no tracer", () => {
    const { feed, events } = mounted();
    feed.slow({ time: 5, durationMs: 60 });
    expect(events).toEqual([["slow", { time: 5, durationMs: 60 }]]);
  });

  it("logs a fault of the host that takes the event, and goes on", () => {
    const { feed, log } = mounted({ emit: () => { throw new Error("host broke"); } });
    expect(() => feed.slow({ time: 5, durationMs: 60 })).not.toThrow();
    expect(log.lines.at(-1)).toMatchObject({ level: "error", args: { error: "host broke" } });
  });

  it("hides the numbers with the button and with the key Escape", () => {
    const { root } = mounted();
    const button = root.all("button")[0]!;
    const region = root.all("div").find((d) => d.getAttribute("role") === "region")!;
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(region.getAttribute("tabindex")).toBe("0");
    button.dispatch("click");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(region.getAttribute("hidden")).toBe("");
    button.dispatch("click");
    expect(region.getAttribute("hidden")).toBeNull();
    root.dispatch("keydown", { key: "a" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    root.dispatch("keydown", { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    // The table stays in the page as text for a reader of the screen, also when it is hidden
    expect(root.all("table")).toHaveLength(1);
  });

  it("ignores a wrong prop and a row, with a log record for each, and no throw", () => {
    const { root, log } = mounted({ props: { parts: ["memory", "lag"], form: "floating", corner: 3, title: "", colour: "red" } as never, rows: { points: [] } });
    expect(root.getAttribute("data-form")).toBe("corner");
    expect(root.getAttribute("aria-label")).toBe("lag");
    expect(root.all("th").filter((th) => th.getAttribute("scope") === "colgroup").map((th) => th.textContent)).toEqual(["Main-thread lag"]);
    const fields = log.lines.map((l) => (l.args as { field?: string }).field);
    expect(fields).toEqual(expect.arrayContaining(["parts", "form", "corner", "title", "colour"]));
    expect(log.lines.some((l) => l.message.includes("takes no rows"))).toBe(true);
    expect(log.lines.every((l) => l.level === "warn")).toBe(true);
  });

  it("takes a props value that is not an object as no props", () => {
    const { root, log } = mounted({ props: "inline" as never });
    expect(root.getAttribute("data-form")).toBe("corner");
    expect(log.lines.map((l) => (l.args as { field: string }).field)).toEqual(["props"]);
  });

  it("gives a log record and an error span for a fault of the draw, and it does not throw", () => {
    const { feed, t, log, root } = mounted();
    feed.state.fail = true;
    expect(() => feed.change()).not.toThrow();
    const span = t.spans.at(-1)!;
    expect(span.attributes["lag_hud.outcome"]).toBe("error");
    expect(span.status?.code).toBe(2);
    expect(span.exceptions).toHaveLength(1);
    expect(span.ended).toBe(1);
    expect(t.adds.at(-1)![1]).toMatchObject({ "lag_hud.outcome": "error" });
    expect(log.lines.at(-1)).toMatchObject({ level: "error", message: "The lag display failed to draw" });
    // The table of the last good render stays
    expect(root.all("table")).toHaveLength(1);
  });

  it("gives each prop that the new props lack its default again, at update", () => {
    const { root, view } = mounted({ props: { form: "inline", corner: "top-left", parts: ["lag"], title: "Mine" } });
    expect(root.getAttribute("data-corner")).toBe("top-left");
    view.update(undefined, {});
    expect(root.getAttribute("data-form")).toBe("corner");
    expect(root.getAttribute("data-corner")).toBe("bottom-right");
    expect(root.getAttribute("aria-label")).toBe("lag");
    expect(root.all("th").filter((th) => th.getAttribute("scope") === "colgroup")).toHaveLength(3);
  });

  it("removes each node and each listener at destroy, and renders no more", () => {
    const { host, feed, t, view, doc } = mounted();
    expect(host.children).toHaveLength(1);
    expect(doc.live).toBe(2);
    expect(feed.changes.size).toBe(1);
    view.destroy();
    view.destroy();
    expect(host.children).toEqual([]);
    expect(doc.live).toBe(0);
    expect(feed.changes.size + feed.slows.size).toBe(0);
    const spans = t.spans.length;
    feed.change();
    view.update(null, {});
    expect(t.spans).toHaveLength(spans);
  });

  it("stops the source that it started, and does not stop a source of the host", () => {
    const { feed, view } = mounted();
    view.destroy();
    expect(feed.stopped()).toBe(0);
  });

  it("reads the page itself with no source: it starts the monitors, and it stops them at destroy", () => {
    // In Node the monitors cannot start, so the view logs one record and shows the dashes
    const host = fakeHost();
    const log = fakeLogger();
    const t = fakeTelemetry();
    const view = mountLagHudView(host as never, { logger: log.logger, telemetry: t.telemetry });
    expect(log.lines[0]).toMatchObject({ level: "warn", message: "The lag display cannot start the monitors of the page" });
    expect(host.children[0]!.all("tr").length).toBeGreaterThan(5);
    view.destroy();
    expect(host.children).toEqual([]);
  });

  it("uses the global API of OpenTelemetry with no telemetry input", () => {
    const host = fakeHost();
    const view = mountLagHudView(host as never, { source: fakeSource().source });
    expect(host.children).toHaveLength(1);
    view.destroy();
  });

  it("needs an element in a document", () => {
    expect(() => mountLagHudView({ ownerDocument: null } as never)).toThrow(/document/);
  });
});

describe("pageLagSource", () => {
  it("gives a long task for a long animation frame event, and nothing for other events", () => {
    let sink: Parameters<NonNullable<NonNullable<Parameters<typeof pageLagSource>[0]>["start"]>>[0] | undefined;
    const stops: number[] = [];
    const source = pageLagSource({ start: (input) => { sink = input; return { stop: () => void stops.push(1) }; } });
    const tasks: LongTask[] = [];
    const off = source.onSlow((task) => void tasks.push(task));
    sink!.events.emit("browser.web_vital", { duration_ms: 9 });
    sink!.events.emit("lag.long_animation_frame", { duration_ms: 210, blocking_duration_ms: 160 }, { time: 1000 });
    sink!.events.emit("lag.long_animation_frame", { duration_ms: "slow" });
    sink!.events.emit("lag.long_animation_frame", { duration_ms: 90 }, { time: 2000 });
    expect(tasks).toEqual([{ time: 1000, durationMs: 210, blockingMs: 160 }, { time: 2000, durationMs: 90 }]);
    off();
    sink!.events.emit("lag.long_animation_frame", { duration_ms: 90 }, { time: 3000 });
    expect(tasks).toHaveLength(2);
    source.stop();
    source.stop();
    expect(stops).toEqual([1]);
  });

  it("keeps the numbers that the monitors record into its meter", () => {
    let meter: Parameters<NonNullable<NonNullable<Parameters<typeof pageLagSource>[0]>["start"]>>[0]["meter"] | undefined;
    const source = pageLagSource({
      start: (input) => {
        meter = input.meter;
        return { stop() {} };
      },
    });
    expect(source.snapshot()).toEqual([]);
    meter!.createHistogram("lag_drift_histogram", { unit: "ms" }).record(7);
    expect(source.snapshot()[0]).toMatchObject({ name: "lag_drift_histogram", p50: 7 });
  });

  it("logs the fault of a page that cannot start the monitors", () => {
    const log = fakeLogger();
    const source = pageLagSource({ logger: log.logger, start: () => { throw new Error("no window"); } });
    expect(source.snapshot()).toEqual([]);
    expect(log.lines).toEqual([{ level: "warn", message: "The lag display cannot start the monitors of the page", args: { error: "no window" } }]);
    expect(() => source.stop()).not.toThrow();
  });
});

describe("LAG_HUD_RECORD", () => {
  it("names the event slow with the fields of the payload that the view gives", () => {
    const payload = LAG_HUD_RECORD.actions[0].payload;
    expect(Object.keys(payload.properties).sort()).toEqual(["blockingMs", "durationMs", "spanId", "time", "traceId"]);
  });
});

import { createBrowserDeps, EVENTS, setupAllMonitors, type BrowserGlobals, type EventSink } from "@mark1russell7/lag";
import { isSpanContextValid, metrics, SpanStatusCode, trace, type Meter as OtelMeter, type Tracer } from "@opentelemetry/api";
import { createHudMeter, formatLagValue, type HudMeter, type LagStat } from "./meter.ts";

/** An event of the DOM that the view reads. A DOM `Event` is a `ViewEvent`. */
export interface ViewEvent {
  readonly type: string;
  /** The key of a keyboard event. */
  readonly key?: string;
}

/** The parts of a DOM document that the view uses. A DOM `Document` is a `ViewDocument`. */
export interface ViewDocument {
  createElement(tag: string): ViewElement;
}

/**
 * A child of an element. This package has no DOM types, so the type of a child is open. A DOM element takes a `Node`
 * or a text. The view gives only elements.
 */
export type ViewChild = unknown;

/** The parts of a DOM element that the view uses. A DOM `HTMLElement` is a `ViewElement`, and a test can give a plain object. */
export interface ViewElement {
  textContent: string | null;
  readonly ownerDocument: ViewDocument | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  append(...children: ViewChild[]): void;
  replaceChildren(...children: ViewChild[]): void;
  remove(): void;
  addEventListener(type: string, listener: (event: ViewEvent) => void): void;
  removeEventListener(type: string, listener: (event: ViewEvent) => void): void;
}

/** A part of the display. */
export type LagHudPart = "lag" | "long-tasks" | "web-vitals";

/** The parts of the display, in their order. */
export const LAG_HUD_PART_IDS: readonly LagHudPart[] = ["lag", "long-tasks", "web-vitals"];

/** The props of the lag display in a page document. Each prop is optional, and `LAG_HUD_RECORD` has their JSON Schema. */
export interface LagHudViewProps {
  /** The parts to show. The default is all parts. */
  readonly parts?: readonly LagHudPart[] | undefined;
  /** A fixed panel in a corner of the screen (the default), or a block in the page. */
  readonly form?: "corner" | "inline" | undefined;
  /** The corner of the panel in the form `corner`. The default is `bottom-right`. */
  readonly corner?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | undefined;
  /** The name of the display, for a person who does not see it. The default is `lag`. */
  readonly title?: string | undefined;
}

/** One long task, as the event `slow` gives it. */
export interface LagHudSlowPayload {
  /** The start of the long task, in Unix milliseconds. */
  readonly time: number;
  /** The duration of the long task, in milliseconds. */
  readonly durationMs: number;
  /** The time that the long task blocked the main thread, in milliseconds. */
  readonly blockingMs?: number;
  /** The trace of the long task. The field is absent when the page has no tracer. */
  readonly traceId?: string;
  /** The span of the long task. The field is absent when the page has no tracer. */
  readonly spanId?: string;
}

/** A long task that the monitors saw. */
export interface LongTask {
  readonly time: number;
  readonly durationMs: number;
  readonly blockingMs?: number;
}

/** The logger of the view. It has the shape of the logger of `@mark1russell7/lag`. A wrong input gives a record here, and no throw. */
export interface LagHudLogger {
  log(level: string, message: string, args: unknown): void;
}

/** The telemetry of the view: a span and two metrics for each render. The default is the global API of OpenTelemetry. */
export interface LagHudTelemetry {
  /** The tracer of the spans `lag_hud.render` and `lag_hud.slow`. */
  readonly tracer?: Pick<Tracer, "startSpan">;
  /** The meter of the metrics `lag_hud_renders` and `lag_hud_render_duration_histogram`. */
  readonly meter?: Pick<OtelMeter, "createCounter" | "createHistogram">;
}

/** The numbers that the view reads: a snapshot of the meter, a change notice and the long tasks. */
export interface LagSource {
  /** The summary of each metric. */
  snapshot(): LagStat[];
  /** This method starts the listener at each change of the numbers. It gives the function that removes the listener. */
  onChange(listener: () => void): () => void;
  /** This method starts the listener at each long task. It gives the function that removes the listener. */
  onSlow(listener: (task: LongTask) => void): () => void;
  /** This method stops the monitors of the source. */
  stop(): void;
}

/** The options of `pageLagSource`. */
export interface PageLagSourceOptions {
  /** The meter that keeps the numbers. The default is a new `createHudMeter()`. */
  readonly hud?: HudMeter;
  /** The logger of the faults of the monitors. */
  readonly logger?: LagHudLogger;
  /**
   * The function that starts the monitors. The default starts `setupAllMonitors` on the browser globals. A test gives
   * its own.
   */
  readonly start?: (input: { readonly meter: HudMeter["meter"]; readonly events: EventSink; readonly logger: LagHudLogger }) => { stop(): void };
}

const NOTHING: LagHudLogger = { log() {} };

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const numberOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

/**
 * This function makes a source that reads the page itself. It starts the monitors of `@mark1russell7/lag` on the
 * browser globals, and it keeps their numbers in a meter. A long animation frame that blocks the thread for 150 ms or
 * more gives a long task. A page without the browser APIs gives a source with no numbers, and a log record.
 */
export function pageLagSource(options: PageLagSourceOptions = {}): LagSource {
  const hud = options.hud ?? createHudMeter();
  const logger = options.logger ?? NOTHING;
  const slowListeners = new Set<(task: LongTask) => void>();
  const events: EventSink = {
    emit(name, attributes, eventOptions) {
      if (name !== EVENTS.longAnimationFrame.name) return;
      const durationMs = numberOf(attributes["duration_ms"]);
      const time = numberOf(eventOptions?.time) ?? Date.now();
      if (durationMs === undefined) return;
      const blockingMs = numberOf(attributes["blocking_duration_ms"]);
      const task: LongTask = blockingMs === undefined ? { time, durationMs } : { time, durationMs, blockingMs };
      for (const listener of [...slowListeners]) listener(task);
    },
  };
  const start =
    options.start ??
    ((input) =>
      setupAllMonitors(
        createBrowserDeps(globalThis as unknown as BrowserGlobals, { meter: input.meter, logger: input.logger, events: input.events }),
      ));
  let handles: { stop(): void } | undefined;
  try {
    handles = start({ meter: hud.meter, events, logger });
  } catch (error) {
    // A page without the APIs of a browser shows no numbers. It does not fail.
    logger.log("warn", "The lag display cannot start the monitors of the page", { error: errorText(error) });
  }
  return {
    snapshot: () => hud.snapshot(),
    onChange: (listener) => hud.onChange(listener),
    onSlow(listener) {
      slowListeners.add(listener);
      return () => slowListeners.delete(listener);
    },
    stop() {
      const stopping = handles;
      handles = undefined;
      stopping?.stop();
    },
  };
}

/** The input of `mountLagHudView`: the props of a block of a page, the events, and the parts that the host gives. */
export interface LagHudViewInput {
  readonly props?: LagHudViewProps | null | undefined;
  /** The rows. The display takes none, because it reads the page itself. A row gives a log record, and the display ignores it. */
  readonly rows?: unknown;
  /** This function gets each event of the display. The event `slow` has one long task. */
  readonly emit?: ((event: "slow", payload: LagHudSlowPayload) => void) | undefined;
  /** The theme of the host. Without it, the display follows the property `color-scheme` of the page. */
  readonly theme?: "light" | "dark" | undefined;
  /** The telemetry of the display. The default is the global API of OpenTelemetry. */
  readonly telemetry?: LagHudTelemetry | undefined;
  /** The logger of the faults. The display does not throw for a wrong prop or a wrong row. */
  readonly logger?: LagHudLogger | undefined;
  /** The numbers to show. The default is `pageLagSource()`: the display starts the monitors of the page, and it stops them at `destroy`. */
  readonly source?: LagSource | undefined;
}

/** A lag display that a host of components put in its page. */
export interface LagHudView {
  /** This function shows new props. The rows have no effect. A prop that the new props do not have gets its default again. */
  update(rows: unknown, props?: LagHudViewProps | null): void;
  /** This function removes the display, its listeners and its updates from the page. */
  destroy(): void;
}

interface Look {
  readonly parts: readonly LagHudPart[];
  readonly form: "corner" | "inline";
  readonly corner: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  readonly title: string;
}

const FORMS: readonly string[] = ["corner", "inline"];
const CORNERS: readonly string[] = ["top-left", "top-right", "bottom-left", "bottom-right"];

/** This function gives the full look of a set of props. A wrong prop gives a log record and its default. */
function lookOf(props: unknown, logger: LagHudLogger): Look {
  const fault = (field: string, expected: string): void => {
    logger.log("warn", `The lag display ignores the prop ${field}: expected ${expected}`, { field });
  };
  const raw: Record<string, unknown> = typeof props === "object" && props !== null && !Array.isArray(props) ? (props as Record<string, unknown>) : {};
  if (props !== undefined && props !== null && raw !== props) fault("props", "an object");
  for (const key of Object.keys(raw)) {
    if (!["parts", "form", "corner", "title"].includes(key)) fault(key, "no such prop");
  }
  let parts: LagHudPart[] = [];
  if (raw["parts"] !== undefined) {
    if (Array.isArray(raw["parts"])) {
      for (const part of raw["parts"] as unknown[]) {
        if (LAG_HUD_PART_IDS.includes(part as LagHudPart)) {
          if (!parts.includes(part as LagHudPart)) parts.push(part as LagHudPart);
        } else fault("parts", "lag, long-tasks or web-vitals");
      }
    } else fault("parts", "a list of parts");
  }
  // The order of the parts is the order of the display, not the order of the props
  parts = LAG_HUD_PART_IDS.filter((part) => parts.includes(part));
  const form = raw["form"];
  if (form !== undefined && !FORMS.includes(form as string)) fault("form", "corner or inline");
  const corner = raw["corner"];
  if (corner !== undefined && !CORNERS.includes(corner as string)) fault("corner", "a corner of the screen");
  const title = raw["title"];
  if (title !== undefined && (typeof title !== "string" || title === "")) fault("title", "a text");
  return {
    parts: parts.length === 0 ? LAG_HUD_PART_IDS : parts,
    form: form === "inline" ? "inline" : "corner",
    corner: CORNERS.includes(corner as string) ? (corner as Look["corner"]) : "bottom-right",
    title: typeof title === "string" && title !== "" ? title : "lag",
  };
}

const PART_TITLES: Readonly<Record<LagHudPart, string>> = { lag: "Main-thread lag", "long-tasks": "Long tasks", "web-vitals": "Web Vitals" };

/** The metrics of each part, with the name that a person reads. The metric names are the ones of `@mark1russell7/lag`. */
const PART_METRICS: Readonly<Record<LagHudPart, ReadonlyArray<readonly [metric: string, label: string]>>> = {
  lag: [
    ["lag_drift_histogram", "Timer lag"],
    ["lag_macrotask_histogram", "Task lag"],
  ],
  "long-tasks": [
    ["lag_loaf_blocking_histogram", "Blocking time of a long frame"],
    ["lag_loaf_duration_histogram", "Duration of a long frame"],
    ["lag_long_callback_duration_histogram", "Long callbacks"],
  ],
  "web-vitals": [
    ["lag_web_vital_inp_histogram", "INP"],
    ["lag_web_vital_lcp_histogram", "LCP"],
    ["lag_web_vital_cls_histogram", "CLS"],
    ["lag_web_vital_fcp_histogram", "FCP"],
    ["lag_web_vital_ttfb_histogram", "TTFB"],
  ],
};

/** One row of the table of the display. */
export interface LagHudRow {
  readonly part: LagHudPart;
  readonly label: string;
  /** The summary of the metric, or `undefined` when the page has no value yet. */
  readonly stat: LagStat | undefined;
}

/** This function gives the rows of the table: each metric of each chosen part, in the order of the display. */
export function lagHudRows(stats: readonly LagStat[], parts: readonly LagHudPart[]): LagHudRow[] {
  const byName = new Map(stats.map((stat) => [stat.name, stat] as const));
  return LAG_HUD_PART_IDS.filter((part) => parts.includes(part)).flatMap((part) =>
    PART_METRICS[part].map(([metric, label]): LagHudRow => ({ part, label, stat: byName.get(metric) })),
  );
}

const STYLE = `
.lag-hud{box-sizing:border-box;max-width:100%;padding:8px 10px;font:12px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace;color:light-dark(#1b1d22,#e8eaee);background:light-dark(#ffffff,#16181d);border:1px solid light-dark(#c9ced6,#3a404c);border-radius:6px}
.lag-hud[data-theme=light]{color-scheme:light}
.lag-hud[data-theme=dark]{color-scheme:dark}
.lag-hud[data-form=corner]{position:fixed;z-index:2147483647;max-width:min(64ch,calc(100vw - 16px))}
.lag-hud[data-corner=top-left]{top:8px;left:8px}
.lag-hud[data-corner=top-right]{top:8px;right:8px}
.lag-hud[data-corner=bottom-left]{bottom:8px;left:8px}
.lag-hud[data-corner=bottom-right]{bottom:8px;right:8px}
.lag-hud-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 4px}
.lag-hud-title{margin:0;font-size:12px;font-weight:600}
.lag-hud-toggle{font:inherit;color:inherit;background:transparent;border:1px solid light-dark(#8a909b,#6b7280);border-radius:4px;padding:2px 8px;min-height:24px;cursor:pointer}
.lag-hud-scroll{overflow-x:auto;max-width:100%}
.lag-hud-scroll[hidden]{display:none}
.lag-hud table{border-collapse:collapse;width:100%}
.lag-hud th,.lag-hud td{padding:1px 6px;text-align:right;white-space:nowrap;font-weight:400}
.lag-hud th[scope=row]{text-align:left}
.lag-hud th[scope=colgroup]{text-align:left;font-weight:600;padding-top:6px}
.lag-hud thead th{color:light-dark(#4a505b,#a3a9b5)}
.lag-hud-slow{margin:4px 0 0}
.lag-hud :focus-visible{outline:2px solid currentColor;outline-offset:2px}
`;

const RENDERS = "lag_hud_renders";
const DURATION = "lag_hud_render_duration_histogram";

/** The clock of the render time. The neutral library types do not name `performance`, but each browser and Node has it. */
const now = (): number => (globalThis as unknown as { performance?: { now(): number } }).performance?.now() ?? Date.now();

const timeText = (time: number): string => `${new Date(time).toISOString().slice(11, 19)} UTC`;

const cell = (doc: ViewDocument, tag: "th" | "td", text: string, attributes: Readonly<Record<string, string>> = {}): ViewElement => {
  const element = doc.createElement(tag);
  element.textContent = text;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  return element;
};

/**
 * This function puts the lag display in an element for a host of components. `LAG_HUD_RECORD` names this function as
 * the live component. The display reads the page itself. It shows the lag of the main thread, the long tasks and the
 * Web Vitals in a table. It follows the property `color-scheme` of the page.
 *
 * The table is also the text of the numbers for a person who does not see the display. The keyboard gets a button
 * that hides the table, and the key Escape does the same. Each render has a span (`lag_hud.render`), a counter and a
 * histogram. A long task gives the event `slow` and a span (`lag_hud.slow`).
 *
 * @example
 * ```ts
 * const view = mountLagHudView(document.body, { props: { form: "inline" }, emit: (event, payload) => console.log(event, payload) });
 * // later: view.destroy();
 * ```
 */
export function mountLagHudView(element: ViewElement, input: LagHudViewInput = {}): LagHudView {
  const doc = element.ownerDocument;
  if (!doc) throw new Error("mountLagHudView needs an element in a document");
  const logger = input.logger ?? NOTHING;
  const tracer = input.telemetry?.tracer ?? trace.getTracer("@mark1russell7/lag-hud");
  const meter = input.telemetry?.meter ?? metrics.getMeter("@mark1russell7/lag-hud");
  const renders = meter.createCounter(RENDERS, { unit: "{render}", description: "The renders of the lag display." });
  const duration = meter.createHistogram(DURATION, { unit: "ms", description: "The time of one render of the lag display." });
  const ownSource = input.source === undefined;
  const source = input.source ?? pageLagSource({ logger });

  const root = doc.createElement("section");
  const style = doc.createElement("style");
  style.textContent = STYLE;
  const head = doc.createElement("div");
  head.setAttribute("class", "lag-hud-head");
  const heading = doc.createElement("h2");
  heading.setAttribute("class", "lag-hud-title");
  const toggle = doc.createElement("button");
  toggle.setAttribute("class", "lag-hud-toggle");
  toggle.setAttribute("type", "button");
  const scroll = doc.createElement("div");
  scroll.setAttribute("class", "lag-hud-scroll");
  scroll.setAttribute("role", "region");
  scroll.setAttribute("tabindex", "0");
  const slow = doc.createElement("p");
  slow.setAttribute("class", "lag-hud-slow");
  slow.setAttribute("role", "status");
  head.append(heading, toggle);
  root.append(style, head, scroll, slow);

  let look = lookOf(input.props, logger);
  let open = true;
  let lastSlow: LagHudSlowPayload | undefined;
  let destroyed = false;

  const draw = (): void => {
    const rows = lagHudRows(source.snapshot(), look.parts);
    root.setAttribute("class", "lag-hud");
    root.setAttribute("data-form", look.form);
    root.setAttribute("data-corner", look.corner);
    if (input.theme === undefined) root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", input.theme);
    root.setAttribute("aria-label", look.title);
    heading.textContent = look.title;
    // The form inline shows the table all the time. The button belongs to the form corner.
    if (look.form === "corner") {
      toggle.removeAttribute("hidden");
      toggle.textContent = open ? "Hide" : "Show";
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", `${open ? "Hide" : "Show"} the numbers of ${look.title}`);
    } else {
      toggle.setAttribute("hidden", "");
    }
    const shown = look.form === "inline" || open;
    if (shown) scroll.removeAttribute("hidden");
    else scroll.setAttribute("hidden", "");
    scroll.setAttribute("aria-label", `${look.title}: numbers`);
    const table = doc.createElement("table");
    const header = doc.createElement("tr");
    header.append(cell(doc, "th", "Metric", { scope: "col" }));
    for (const name of ["p50", "p95", "max", "n"]) header.append(cell(doc, "th", name, { scope: "col" }));
    const thead = doc.createElement("thead");
    thead.append(header);
    table.append(thead);
    for (const part of look.parts) {
      const body = doc.createElement("tbody");
      const group = doc.createElement("tr");
      group.append(cell(doc, "th", PART_TITLES[part], { scope: "colgroup", colspan: "5" }));
      body.append(group);
      for (const row of rows.filter((r) => r.part === part)) {
        const line = doc.createElement("tr");
        line.append(cell(doc, "th", row.label, { scope: "row" }));
        const s = row.stat;
        const text = (value: number | undefined): string => (s === undefined || s.count === 0 || value === undefined ? "–" : formatLagValue(s.unit, value));
        line.append(cell(doc, "td", text(s?.p50)), cell(doc, "td", text(s?.p95)), cell(doc, "td", text(s?.max)));
        line.append(cell(doc, "td", s === undefined ? "0" : String(s.count)));
        body.append(line);
      }
      table.append(body);
    }
    scroll.replaceChildren(table);
    if (look.parts.includes("long-tasks")) {
      slow.removeAttribute("hidden");
      slow.textContent = lastSlow === undefined ? "No long task yet" : `Last long task: ${Math.round(lastSlow.durationMs)} ms at ${timeText(lastSlow.time)}`;
    } else {
      slow.setAttribute("hidden", "");
      slow.textContent = "";
    }
  };

  /** This function does one render with its span, its counter and its histogram. A fault in the draw gives a log record. */
  const render = (reason: "mount" | "update" | "change" | "toggle" | "slow"): void => {
    if (destroyed) return;
    const attributes = { "lag_hud.reason": reason, "lag_hud.form": look.form, "lag_hud.parts": look.parts.join(",") };
    const span = tracer.startSpan("lag_hud.render", { attributes });
    const started = now();
    let outcome: "ok" | "error" = "ok";
    try {
      draw();
    } catch (error) {
      outcome = "error";
      span.recordException(error instanceof Error ? error : new Error(String(error)));
      span.setStatus({ code: SpanStatusCode.ERROR, message: errorText(error) });
      logger.log("error", "The lag display failed to draw", { error: errorText(error) });
    }
    span.setAttribute("lag_hud.outcome", outcome);
    span.end();
    const metricAttributes = { ...attributes, "lag_hud.outcome": outcome };
    renders.add(1, metricAttributes);
    duration.record(now() - started, metricAttributes);
  };

  const onToggle = (): void => {
    open = !open;
    render("toggle");
  };
  const onKey = (event: ViewEvent): void => {
    if (event.key === "Escape" && open && look.form === "corner") onToggle();
  };
  toggle.addEventListener("click", onToggle);
  root.addEventListener("keydown", onKey);

  const unsubscribeChange = source.onChange(() => render("change"));
  const unsubscribeSlow = source.onSlow((task) => {
    // The span of the long task has the start and the end of the task, so a trace viewer shows it where it happened.
    const span = tracer.startSpan("lag_hud.slow", {
      startTime: task.time,
      attributes: { "lag_hud.duration_ms": task.durationMs, ...(task.blockingMs === undefined ? {} : { "lag_hud.blocking_ms": task.blockingMs }) },
    });
    const context = span.spanContext();
    span.end(task.time + task.durationMs);
    const payload: LagHudSlowPayload = {
      time: task.time,
      durationMs: task.durationMs,
      ...(task.blockingMs === undefined ? {} : { blockingMs: task.blockingMs }),
      ...(isSpanContextValid(context) ? { traceId: context.traceId, spanId: context.spanId } : {}),
    };
    lastSlow = payload;
    render("slow");
    try {
      input.emit?.("slow", payload);
    } catch (error) {
      logger.log("error", "The host failed to take the event slow", { error: errorText(error) });
    }
  });

  if (input.rows !== undefined && input.rows !== null) logger.log("warn", "The lag display takes no rows: it reads the page itself", { rows: "ignored" });
  element.append(root);
  render("mount");

  return {
    update(rows, props): void {
      if (destroyed) return;
      if (rows !== undefined && rows !== null) logger.log("warn", "The lag display takes no rows: it reads the page itself", { rows: "ignored" });
      look = lookOf(props, logger);
      render("update");
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      unsubscribeChange();
      unsubscribeSlow();
      toggle.removeEventListener("click", onToggle);
      root.removeEventListener("keydown", onKey);
      if (ownSource) source.stop();
      root.remove();
    },
  };
}

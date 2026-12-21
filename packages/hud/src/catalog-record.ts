/**
 * The component record of the lag display, for the entry `/catalog` of `@mark1russell7/splay`. It is plain data.
 * The component takes no rows: it reads the page itself, through the monitors of `@mark1russell7/lag`.
 * The host serves the built entry of this package at `/shared/lag-hud/catalog.js`. A host with a different address changes `module.href`.
 */
export const LAG_HUD_RECORD = {
  id: "lag.hud",
  version: "1.0.0",
  kind: "figures",
  places: ["page"],
  title: "Lag display",
  hint: "The lag of the main thread, the long tasks and the Web Vitals of this page, as a small table in a corner or in the page.",
  icon: ["M3 12h4l3-8 4 16 3-8h4"],
  layer: "monitor",
  order: 10,
  accepts: [],
  props: {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    additionalProperties: false,
    properties: {
      parts: {
        type: "array",
        items: { enum: ["lag", "long-tasks", "web-vitals"] },
        minItems: 1,
        uniqueItems: true,
        description: "The parts to show. The default is all three parts: the lag, the long tasks and the Web Vitals.",
      },
      form: { enum: ["corner", "inline"], description: "The form: a fixed panel in a corner of the screen, or a block in the page. The default is the corner." },
      corner: { enum: ["top-left", "top-right", "bottom-left", "bottom-right"], description: "The corner of a panel in the form corner. The default is bottom-right." },
      title: { type: "string", minLength: 1, description: "The name of the display, for a person who does not see it. The default is lag." },
    },
  },
  actions: [
    {
      event: "slow",
      payload: {
        type: "object",
        additionalProperties: false,
        required: ["time", "durationMs"],
        properties: {
          time: { type: "number", description: "The start of the long task, in Unix milliseconds." },
          durationMs: { type: "number", minimum: 0, description: "The duration of the long task, in milliseconds." },
          blockingMs: { type: "number", minimum: 0, description: "The time that the long task blocked the main thread, in milliseconds." },
          traceId: { type: "string", description: "The trace of the long task, when the page has a tracer." },
          spanId: { type: "string", description: "The span of the long task, when the page has a tracer." },
        },
      },
      says: "The page had a long task, with its start, its duration and its trace.",
    },
  ],
  module: { href: "/shared/lag-hud/catalog.js", export: "mountLagHudView" },
  fits: [
    { words: ["lag", "latency", "slow", "jank", "freeze", "hang"], weight: 3 },
    { words: ["performance", "vitals", "inp", "lcp", "cls", "fcp", "ttfb", "frame", "task", "thread"], weight: 2 },
  ],
  preview: { props: { parts: ["lag", "long-tasks", "web-vitals"], form: "inline", title: "Page lag" } },
  tests: {
    fit: [
      { props: {} },
      { props: { parts: ["web-vitals"], form: "inline" } },
      { props: { parts: ["lag", "long-tasks"], form: "corner", corner: "top-left", title: "Lag of this page" } },
    ],
    misfit: [
      { props: { parts: [] }, field: "/props/parts" },
      { props: { parts: ["lag", "lag"] }, field: "/props/parts" },
      { props: { parts: ["memory"] }, field: "/props/parts/0" },
      { props: { form: "floating" }, field: "/props/form" },
      { props: { corner: "middle" }, field: "/props/corner" },
      { props: { title: "" }, field: "/props/title" },
      { props: { colour: "red" }, field: "/props/colour" },
      { props: {}, rows: { points: [] }, field: "/rows" },
    ],
  },
} as const;

/** The catalog of this package: the component records, in their order. */
export const LAG_HUD_CATALOG: readonly [typeof LAG_HUD_RECORD] = [LAG_HUD_RECORD];

/**
 * The visual parts of this package: the name of each function that draws, and the id of the record that names it. A
 * contract test fails when a function of this kind has no record.
 */
export const LAG_HUD_PARTS: { readonly mountLagHud: "lag.hud"; readonly mountLagHudView: "lag.hud" } = {
  mountLagHud: "lag.hud",
  mountLagHudView: "lag.hud",
};

# @mark1russell7/lag-hud

An in-memory meter, a fan-out and a small display for the lag monitors of [`@mark1russell7/lag`](https://github.com/mark1russell7/lag). The display needs no framework, so it works in a page of each framework.

```sh
npm install @mark1russell7/lag-hud @mark1russell7/lag
```

## Use

```ts
import { createBrowserDeps, setupAllMonitors } from "@mark1russell7/lag";
import { createHudMeter, mountLagHud } from "@mark1russell7/lag-hud";

const hud = createHudMeter();
const monitors = setupAllMonitors(createBrowserDeps(window, { meter: hud.meter, logger }));
const display = mountLagHud(hud, { corner: "bottom-right" });
// later: display.stop(); monitors.stop();
```

## The meter

`lag` reports through a `Meter` with the shape of the OpenTelemetry `Meter`. `createHudMeter()` gives a meter that keeps the values in memory.

- A histogram keeps its last `windowSize` values (default 200), and it counts each value.
- A counter keeps its total.
- `snapshot()` gives a `LagStat` for each metric: `count`, `last`, `p50`, `p95`, `max` and `sum`.
- `onChange(listener)` starts the listener at most one time for each `tickMs` (default 1000). Thus a display updates at a calm rate, also when the monitors are busy.

## More meters

`fanOutMeter(...meters)` gives one meter that records into each meter of the list. Use it to send the values to the display and to OpenTelemetry:

```ts
const meter = fanOutMeter(hud.meter, otelMeterProvider.getMeter("lag"));
```

`fanOutMeter` and the meter types have their home in `@mark1russell7/lag/meters`. This package exports them again. The types come from `@opentelemetry/api`, so this package has `@opentelemetry/api` as a peer dependency.

## The display

`mountLagHud(hud, options)` adds a small fixed panel to the page: a title line, then one line for each metric. `formatLagStat` gives the line of one metric. `lagHudText` gives the text of the panel, for a display of your own.

| Option | What it does |
| --- | --- |
| `corner` | The corner of the screen: `top-left`, `top-right`, `bottom-left` or `bottom-right` (the default) |
| `title` | The first line (default `lag`) |
| `parent` | The parent element (default the body of the document) |
| `document` | The document (default `globalThis.document`) |

`stop()` removes the panel and stops its updates.

## The display as a catalog component

The entry `@mark1russell7/lag-hud/catalog` has the display as a component of the catalog of [`@mark1russell7/splay`](https://github.com/mark1russell7/splay). A page document can then place it in a block.

```ts
import { LAG_HUD_CATALOG, mountLagHudView } from "@mark1russell7/lag-hud/catalog";

const view = mountLagHudView(element, { props: { form: "inline" }, emit: (event, payload) => log(event, payload) });
// later: view.update(null, { parts: ["web-vitals"] }); view.destroy();
```

- `LAG_HUD_RECORD` is the component record `lag.hud`. It is plain data, and `validate` of splay checks it. It takes no rows, because the display reads the page itself.
- `mountLagHudView(element, input)` is the mount function that the record names. It gives `update(rows, props)` and `destroy()`.
- The input has `props`, `emit`, `theme`, `telemetry`, `logger` and `source`. All are optional.
- Without `source`, the mount starts the monitors of `@mark1russell7/lag` on the page and stops them at `destroy`. `pageLagSource()` makes such a source.

| Prop | What it does |
| --- | --- |
| `parts` | The parts to show: `lag`, `long-tasks` and `web-vitals` (the default is all three) |
| `form` | `corner` (the default) is a fixed panel. `inline` is a block in the page. |
| `corner` | The corner of the panel: `top-left`, `top-right`, `bottom-left` or `bottom-right` (the default) |
| `title` | The name of the display (default `lag`) |

The event `slow` has one long task: `time`, `durationMs`, `blockingMs` and, when the page has a tracer, `traceId` and `spanId`.

The view is a table, so it is also the text of its numbers. It follows the property `color-scheme` of the page, and it fits a width of 390 px. A keyboard works with it: the button `Hide` and the key Escape hide the table. The view adds one `style` element, so a page with a strict `style-src` needs a rule for it.

Each render makes the span `lag_hud.render`, one addition to the counter `lag_hud_renders` and one value of the histogram `lag_hud_render_duration_histogram`. A long task makes the span `lag_hud.slow`. The `telemetry` input names a tracer and a meter. The default is the global API of OpenTelemetry. A wrong prop or a row gives a record of the `logger`, and the view does not throw.

## License

MIT

/**
 * The entry `/catalog` of `@mark1russell7/lag-hud`: the lag display as a component of the catalog of
 * `@mark1russell7/splay`. It has the component record, the mount function that the record names, and the source
 * that reads the page.
 */
export { LAG_HUD_CATALOG, LAG_HUD_PARTS, LAG_HUD_RECORD } from "./catalog-record.ts";
export {
  LAG_HUD_PART_IDS,
  lagHudRows,
  mountLagHudView,
  pageLagSource,
  type LagHudLogger,
  type LagHudPart,
  type LagHudRow,
  type LagHudSlowPayload,
  type LagHudTelemetry,
  type LagHudView,
  type LagHudViewInput,
  type LagHudViewProps,
  type LagSource,
  type LongTask,
  type PageLagSourceOptions,
  type ViewChild,
  type ViewDocument,
  type ViewElement,
  type ViewEvent,
} from "./catalog-mount.ts";

import { describe, expect, expectTypeOf, it } from "vitest";
import { createHudMeter, mountLagHud, type HudMeter, type LagHudDisplay } from "@mark1russell7/lag-hud";
import { mountLagHudView, type LagHudView } from "@mark1russell7/lag-hud/catalog";

describe("mountLagHud with the DOM types", () => {
  // These calls are never made: the type check examines them. A DOM element and a DOM document need no wrapper.
  const dom = (hud: HudMeter, parent: HTMLElement, doc: Document): void => {
    expectTypeOf(mountLagHud(hud, { parent })).toEqualTypeOf<LagHudDisplay<HTMLElement>>();
    expectTypeOf(mountLagHud(hud, { document: doc, parent })).toEqualTypeOf<LagHudDisplay<HTMLElement>>();
    expectTypeOf(mountLagHud(hud).element).toEqualTypeOf<HTMLElement>();
  };

  it("accepts an HTMLElement and a Document", () => {
    expect(dom).toBeTypeOf("function");
    expect(createHudMeter).toBeTypeOf("function");
  });
});

describe("mountLagHudView with the DOM types", () => {
  // These calls are never made: the type check examines them. A DOM element needs no wrapper.
  const dom = (parent: HTMLElement): void => {
    expectTypeOf(mountLagHudView(parent, { props: { form: "inline" }, emit: (_event: string, _payload: unknown) => {} })).toEqualTypeOf<LagHudView>();
  };

  it("accepts an HTMLElement", () => {
    expect(dom).toBeTypeOf("function");
  });
});

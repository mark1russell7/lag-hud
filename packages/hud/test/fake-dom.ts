import type { ViewDocument, ViewElement, ViewEvent } from "../src/catalog.ts";

type Listener = (event: ViewEvent) => void;

/** A DOM element of plain objects. It has the parts that the lag display uses, and a few readers for a test. */
export class FakeElement implements ViewElement {
  textContent: string | null = null;
  parent: FakeElement | undefined;
  children: FakeElement[] = [];
  readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Set<Listener>>();

  readonly tagName: string;
  readonly ownerDocument: FakeDocument;

  constructor(tagName: string, ownerDocument: FakeDocument) {
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  append(...children: unknown[]): void {
    for (const child of children as FakeElement[]) {
      child.remove();
      child.parent = this;
      this.children.push(child);
    }
  }
  replaceChildren(...children: unknown[]): void {
    for (const old of [...this.children]) old.parent = undefined;
    this.children = [];
    this.append(...children);
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = undefined;
  }
  addEventListener(type: string, listener: Listener): void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    if (!set.has(listener)) this.ownerDocument.live++;
    set.add(listener);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, listener: Listener): void {
    if (this.listeners.get(type)?.delete(listener)) this.ownerDocument.live--;
  }
  dispatch(type: string, init: { key?: string } = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ type, ...init });
  }
  /** Each descendant with the tag, in the order of the document. */
  all(tag: string): FakeElement[] {
    return this.children.flatMap((c) => [...(c.tagName === tag ? [c] : []), ...c.all(tag)]);
  }
  /** The text of this element and of each descendant, with a space between the parts. */
  text(): string {
    return [this.textContent ?? "", ...this.children.map((c) => c.text())].filter((t) => t !== "").join(" ");
  }
}

/** A document of plain objects. `live` is the number of listeners that elements have now. */
export class FakeDocument implements ViewDocument {
  live = 0;
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
}

/** This function makes a host element in a new document. */
export function fakeHost(): FakeElement {
  return new FakeDocument().createElement("div");
}

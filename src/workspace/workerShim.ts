import { characterEntities } from "character-entities";

/*
 * Workers have no `document`. Vite pre-bundles dependencies once, for the browser, so the
 * worker gets micromark's DOM build of `decode-named-character-reference`, which decodes
 * `&name;` through `document.createElement("i").innerHTML`. This stand-in decodes with the
 * same entity table the non-DOM build uses. Import it before anything that parses Markdown.
 */

interface FakeElement {
  innerHTML: string;
  readonly textContent: string;
}

function decode(html: string): string {
  const m = /^&([a-z0-9]+);$/i.exec(html);
  const value = m ? (characterEntities as Record<string, string>)[m[1]] : undefined;
  return value ?? html;
}

const scope = globalThis as unknown as { document?: unknown };
scope.document ??= {
  createElement(): FakeElement {
    let text = "";
    return {
      set innerHTML(html: string) {
        text = decode(html);
      },
      get innerHTML() {
        return text;
      },
      get textContent() {
        return text;
      },
    };
  },
};

import type { Paragraph, Parent, Root, Text } from "mdast";
import type { ContainerDirective, LeafDirective, TextDirective } from "mdast-util-directive";
import type { VFile } from "vfile";
import { visit } from "unist-util-visit";

/**
 * Custom containers / admonitions:
 *
 *   ::: warning Optional title        (VuePress / VitePress / markdown-it-container)
 *   :::warning[Optional title]        (remark-directive / MyST-like)
 *   ...content...
 *   :::
 *
 * Known kinds render with the alert styling; `details` renders as <details>.
 * remark-directive also parses `:name` (text) and `::name` (leaf) directives,
 * which would mangle ordinary prose like `:rocket:` or `Note:x`. Those are
 * restored to their original source text, so only containers change meaning.
 */

export const KIND_TO_ALERT: Record<string, string> = {
  note: "note",
  info: "note",
  tip: "tip",
  success: "tip",
  important: "important",
  warning: "warning",
  caution: "caution",
  danger: "caution",
  error: "caution",
};

/** Rewrite `::: kind Title` (space form) into `:::kind[Title]` so remark-directive can parse it. Line count is preserved. */
export function normalizeContainerFences(source: string): string {
  if (!source.includes(":::")) return source;
  return source.replace(
    /^([ \t]*)(:{3,})[ \t]+([A-Za-z][\w-]*)[ \t]*(.*)$/gm,
    (_m, indent: string, colons: string, kind: string, rest: string) => {
      const title = rest.trim();
      return title
        ? `${indent}${colons}${kind}[${title.replace(/([[\]])/g, "\\$1")}]`
        : `${indent}${colons}${kind}`;
    },
  );
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function remarkContainers() {
  return (tree: Root, file: VFile) => {
    const source = String(file.value);

    // 1. Put text/leaf directives back the way they were written.
    visit(tree, (node, index, parent: Parent | undefined) => {
      if (
        (node.type !== "textDirective" && node.type !== "leafDirective") ||
        !parent ||
        index === undefined
      )
        return;
      const d = node as TextDirective | LeafDirective;
      const start = d.position?.start.offset;
      const end = d.position?.end.offset;
      if (start === undefined || end === undefined) return;
      const text: Text = { type: "text", value: source.slice(start, end) };
      text.position = d.position;
      parent.children[index] = (
        d.type === "leafDirective"
          ? ({ type: "paragraph", children: [text], position: d.position } satisfies Paragraph)
          : text
      ) as never;
    });

    // Re-join text split around restored directives (so e.g. `:rocket:` is one text node for gemoji).
    visit(tree, (node) => {
      const parent = node as Parent;
      if (!Array.isArray(parent.children)) return;
      for (let i = parent.children.length - 1; i > 0; i--) {
        const a = parent.children[i - 1];
        const b = parent.children[i];
        if (a.type === "text" && b.type === "text") {
          (a as Text).value += (b as Text).value;
          parent.children.splice(i, 1);
        }
      }
    });

    // 2. Turn container directives into styled blocks.
    visit(tree, "containerDirective", (node: ContainerDirective) => {
      const kind = node.name.toLowerCase();

      // The `[label]` arrives as the first paragraph flagged with data.directiveLabel.
      let titleChildren: Paragraph["children"] | null = null;
      const first = node.children[0];
      if (first?.type === "paragraph" && first.data?.directiveLabel) {
        titleChildren = first.children;
        node.children.shift();
      }

      if (kind === "details" || kind === "spoiler") {
        node.children.unshift({
          type: "paragraph",
          children: titleChildren ?? [{ type: "text", value: "Details" }],
          data: { hName: "summary" },
        });
        node.data = {
          hName: "details",
          hProperties: { dataSyntax: "container", dataContainer: kind },
        };
        return;
      }

      const alert = KIND_TO_ALERT[kind];
      node.children.unshift({
        type: "paragraph",
        children: titleChildren ?? [{ type: "text", value: titleCase(kind) }],
        data: { hProperties: { className: [alert ? "markdown-alert-title" : "container-title"] } },
      });
      node.data = {
        hName: "div",
        hProperties: alert
          ? {
              className: ["markdown-alert", `markdown-alert-${alert}`],
              dataSyntax: "container",
              dataContainer: kind,
            }
          : { className: ["custom-container"], dataSyntax: "container", dataContainer: kind },
      };
    });
  };
}

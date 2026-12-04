/**
 * An exported page that opens the print dialog once it has loaded: printing in the browser,
 * from VS Code and from the desktop app on macOS, whose webviews cannot print the export.
 */
export function withAutoPrint(html: string): string {
  const script = `<script>addEventListener("load", () => setTimeout(() => print(), 300));</script>`;
  return html.includes("</body>") ? html.replace("</body>", `${script}</body>`) : html + script;
}

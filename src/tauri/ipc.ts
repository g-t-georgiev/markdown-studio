/**
 * The app's own calls into the desktop shell. Loaded lazily (`import("./ipc.ts")`) instead of
 * `import("@tauri-apps/api/core")`: the Tauri plugins import that module statically, so a
 * dynamic import of it could not split it out, and it landed in the main chunk of every build.
 */
export { invoke } from "@tauri-apps/api/core";

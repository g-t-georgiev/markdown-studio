/// The desktop shell: one window showing the web app (see `tauri.conf.json`), with the
/// native dialogs and file system the app's file pickers use (`src/tauri/`).
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // After the file system plugin, whose scope it saves and restores.
        .plugin(tauri_plugin_persisted_scope::init())
        .run(tauri::generate_context!())
        .expect("error while running Markdown Studio");
}

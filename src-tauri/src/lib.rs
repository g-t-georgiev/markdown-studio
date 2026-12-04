//! The desktop shell: one window showing the web app, with the native dialogs and file system
//! the app's file pickers use (`src/tauri/`), and the files the system asks it to open.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_fs::FsExt;

/// Files the system asked the app to open (command line, a second launch, macOS "Open With")
/// that the page has not taken yet. The page drains them with `take_opened_files` at start-up
/// and whenever `files-opened` fires, so none is lost before its listener exists.
#[derive(Default)]
struct Opened(Mutex<Vec<String>>);

#[tauri::command]
fn take_opened_files(opened: tauri::State<'_, Opened>) -> Vec<String> {
    std::mem::take(&mut *opened.0.lock().unwrap())
}

/// Print an exported page from the default browser: WKWebView (macOS) cannot print from the
/// page. The page (which opens the print dialog itself) goes to the app's cache folder.
#[tauri::command]
fn print_in_browser(app: tauri::AppHandle, html: String) -> Result<(), String> {
    let folder = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("print");
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let file = folder.join("print.html");
    std::fs::write(&file, html).map_err(|e| e.to_string())?;
    tauri_plugin_opener::open_path(&file, None::<&str>).map_err(|e| e.to_string())
}

/// The paths among a launch's arguments (the first is the program), relative to `cwd`.
fn paths_in_args(args: &[String], cwd: &Path) -> Vec<PathBuf> {
    args.iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .map(|arg| cwd.join(arg))
        .filter(|path| path.exists())
        .collect()
}

/// Let the page read `paths` (they join the file system scope, which the persisted scope keeps),
/// queue them and tell the page.
fn open_paths(app: &tauri::AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    let scope = app.fs_scope();
    let state = app.state::<Opened>();
    let mut queue = state.0.lock().unwrap();
    for path in paths {
        let _ = if path.is_dir() {
            scope.allow_directory(&path, true)
        } else {
            scope.allow_file(&path)
        };
        queue.push(path.to_string_lossy().into_owned());
    }
    drop(queue);
    let _ = app.emit("files-opened", ());
}

fn show_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // First, so a second launch hands its files to this one and exits before anything else.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            open_paths(app, paths_in_args(&args, Path::new(&cwd)));
            show_window(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        // Links and files open in the system's apps; its script sends target="_blank" links there.
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_fs::init())
        // After the file system plugin, whose scope it saves and restores.
        .plugin(tauri_plugin_persisted_scope::init())
        .manage(Opened::default())
        .invoke_handler(tauri::generate_handler![take_opened_files, print_in_browser])
        .setup(|app| {
            // The window is made here rather than in tauri.conf.json so the drop handling can
            // differ: on Windows, Tauri's drop handler would turn off HTML5 drag and drop in
            // the page (the file tree's moves), so files dropped there arrive as HTML5 drops;
            // on macOS and Linux it takes only drops from outside, which bring their paths.
            let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("Markdown Studio")
                .inner_size(1280.0, 800.0)
                .min_inner_size(480.0, 360.0)
                .center();
            #[cfg(windows)]
            let builder = builder.disable_drag_drop_handler();
            builder.build()?;

            let cwd = std::env::current_dir().unwrap_or_default();
            let args: Vec<String> = std::env::args().collect();
            open_paths(app.handle(), paths_in_args(&args, &cwd));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Markdown Studio")
        .run(|_app, _event| {
            // macOS opens files through an event, not the command line.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls.iter().filter_map(|url| url.to_file_path().ok()).collect();
                open_paths(_app, paths);
            }
        });
}

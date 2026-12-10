mod custom_macros;
mod edit_macro;
mod native_overlay;

use tauri::{LogicalSize, Manager, Size};

#[tauri::command]
fn update_edit_config(
  master_enabled: bool,
  enabled: bool,
  select_key: String,
  edit_key: String,
  toggle_key: String,
  delay_ms: u64,
  notifications_enabled: bool,
  overlay_position: String,
  overlay_anim: String,
  lang: String,
  theme: String,
  accent: String,
) {
  edit_macro::update_config(
    master_enabled,
    enabled,
    &select_key,
    &edit_key,
    &toggle_key,
    delay_ms,
    notifications_enabled,
    &overlay_position,
    &overlay_anim,
    &lang,
    &theme,
    &accent,
  );
}

#[tauri::command]
fn trigger_overlay_toast(active: bool) {
  edit_macro::show_overlay(active);
}

#[tauri::command]
fn update_custom_macros(macros: Vec<custom_macros::CustomMacroDto>) {
  custom_macros::update_macros(macros);
}

#[tauri::command]
fn open_external_url(url: String) {
  if url.starts_with("https://") && !url.chars().any(|c| "&|<>^\"\r\n".contains(c)) {
    let _ = std::process::Command::new("cmd")
      .args(["/C", "start", "", &url])
      .spawn();
  }
}

#[tauri::command]
fn open_devtools(app: tauri::AppHandle) {
  #[cfg(debug_assertions)]
  if let Some(window) = app.get_webview_window("main") {
    window.open_devtools();
  }
  #[cfg(not(debug_assertions))]
  let _ = app;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_store::Builder::new().build())
    .invoke_handler(tauri::generate_handler![
      update_edit_config,
      trigger_overlay_toast,
      update_custom_macros,
      open_external_url,
      open_devtools
    ])
    .setup(|app| {
      edit_macro::init(app.handle().clone());
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      if let Some(window) = app.get_webview_window("main") {
        if let Ok(Some(monitor)) = window.current_monitor() {
          let scale = monitor.scale_factor();
          let monitor_size = monitor.size().to_logical::<f64>(scale);
          let max_w = (monitor_size.width * 0.9).floor();
          let max_h = (monitor_size.height * 0.9).floor();

          if max_w < 960.0 || max_h < 680.0 {
            let target_w = 960.0_f64.min(max_w);
            let target_h = 680.0_f64.min(max_h);
            let _ = window.set_size(Size::Logical(LogicalSize::new(target_w, target_h)));
            let _ = window.center();
          }
        }
      }

      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

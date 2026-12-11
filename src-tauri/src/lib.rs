mod custom_macros;
mod edit_macro;
mod native_overlay;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{LogicalSize, Manager, RunEvent, Size, WebviewWindowBuilder, WindowEvent};

static SHOULD_EXIT: AtomicBool = AtomicBool::new(false);
static SHOW_ITEM: OnceLock<MenuItem<tauri::Wry>> = OnceLock::new();

fn update_tray_show_text(is_open: bool) {
  if let Some(item) = SHOW_ITEM.get() {
    let _ = item.set_text(if is_open { "Свернуть" } else { "Открыть" });
  }
}

fn apply_no_sysmenu(window: &tauri::WebviewWindow) {
  #[cfg(target_os = "windows")]
  if let Ok(hwnd) = window.hwnd() {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
      GetWindowLongW, SetWindowLongW, GWL_STYLE, WS_MAXIMIZEBOX, WS_MINIMIZEBOX, WS_SYSMENU,
    };
    unsafe {
      let hwnd = HWND(hwnd.0);
      let style = GetWindowLongW(hwnd, GWL_STYLE);
      let new_style = style & !((WS_SYSMENU.0 | WS_MAXIMIZEBOX.0 | WS_MINIMIZEBOX.0) as i32);
      SetWindowLongW(hwnd, GWL_STYLE, new_style);
    }
  }
}

fn show_or_recreate_main_window(app: &tauri::AppHandle) {
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.close();
    update_tray_show_text(false);
    return;
  }
  if let Some(cfg) = app.config().app.windows.first() {
    if let Ok(window) = WebviewWindowBuilder::from_config(app, cfg).and_then(|b| b.build()) {
      apply_no_sysmenu(&window);
      let _ = window.show();
      let _ = window.set_focus();
      update_tray_show_text(true);
    }
  }
}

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
fn update_game_filter(enabled: bool, processes: Vec<String>) {
  edit_macro::update_game_filter(enabled, processes);
}

#[tauri::command]
fn pick_exe_file() -> Option<String> {
  let out = std::process::Command::new("powershell")
    .args([
      "-NoProfile",
      "-STA",
      "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.OpenFileDialog; $f.Filter = 'Executable (*.exe)|*.exe'; if ($f.ShowDialog() -eq 'OK') { [System.IO.Path]::GetFileName($f.FileName) }",
    ])
    .output()
    .ok()?;
  let name = String::from_utf8_lossy(&out.stdout).trim().to_string();
  if name.is_empty() { None } else { Some(name) }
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
      update_game_filter,
      pick_exe_file,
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
        apply_no_sysmenu(&window);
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

      let show_item = MenuItem::with_id(app, "show", "Свернуть", true, None::<&str>)?;
      let _ = SHOW_ITEM.set(show_item.clone());
      let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;
      let tray_menu = Menu::with_items(app, &[&show_item, &quit_item])?;

      let mut tray_builder = TrayIconBuilder::new()
        .menu(&tray_menu)
        .tooltip("FMacro")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
          "show" => show_or_recreate_main_window(app),
          "quit" => {
            SHOULD_EXIT.store(true, Ordering::SeqCst);
            app.exit(0);
          }
          _ => {}
        })
        .on_tray_icon_event(|tray, event| {
          if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
          } = event
          {
            show_or_recreate_main_window(tray.app_handle());
          }
        });

      if let Some(icon) = app.default_window_icon().cloned() {
        tray_builder = tray_builder.icon(icon);
      }
      tray_builder.build(app)?;

      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|_app, event| {
      match event {
        RunEvent::ExitRequested { api, .. } => {
          if !SHOULD_EXIT.load(Ordering::SeqCst) {
            api.prevent_exit();
          }
        }
        RunEvent::WindowEvent {
          label,
          event: WindowEvent::Destroyed,
          ..
        } if label == "main" => {
          update_tray_show_text(false);
        }
        _ => {}
      }
    });
}

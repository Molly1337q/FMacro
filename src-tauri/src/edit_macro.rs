use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use tauri::{AppHandle, Emitter};

use crate::native_overlay;

use windows::Win32::Foundation::{CloseHandle, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{
  OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
  MapVirtualKeyW, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT,
  KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MAPVK_VK_TO_VSC, MOUSEINPUT, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP,
  MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP, MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN,
  MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_WHEEL, MOUSEEVENTF_XDOWN, MOUSEEVENTF_XUP, VIRTUAL_KEY,
};
use windows::Win32::UI::WindowsAndMessaging::{
  CallNextHookEx, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, SetWindowsHookExW,
  KBDLLHOOKSTRUCT, MSG, MSLLHOOKSTRUCT, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP,
  WM_LBUTTONDOWN, WM_LBUTTONUP, WM_MBUTTONDOWN, WM_MBUTTONUP, WM_RBUTTONDOWN, WM_RBUTTONUP,
  WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN, WM_XBUTTONUP,
};

const MACRO_EXTRA_INFO: usize = 0x4C4D_4143;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum InputCode {
  Key(u16),
  MouseLeft,
  MouseRight,
  MouseMiddle,
  MouseX1,
  MouseX2,
}

#[derive(Clone, Copy)]
struct HotConfig {
  master_enabled: bool,
  enabled: bool,
  game_filter_enabled: bool,
  select_code: Option<InputCode>,
  edit_code: Option<InputCode>,
  toggle_code: Option<InputCode>,
  delay_ms: u64,
}

impl Default for HotConfig {
  fn default() -> Self {
    Self {
      master_enabled: true,
      enabled: false,
      game_filter_enabled: false,
      select_code: Some(InputCode::MouseLeft),
      edit_code: Some(InputCode::Key(0x47)), // 'G'
      toggle_code: Some(InputCode::Key(0x77)), // 'F8'
      delay_ms: 10,
    }
  }
}

static HOT_CONFIG: OnceLock<Mutex<HotConfig>> = OnceLock::new();
static ALLOWED_PROCESSES: OnceLock<Mutex<Vec<String>>> = OnceLock::new();

fn allowed_processes_lock() -> &'static Mutex<Vec<String>> {
  ALLOWED_PROCESSES.get_or_init(|| Mutex::new(vec!["fortniteclient-win64-shipping.exe".to_string()]))
}

fn is_allowed_foreground_process() -> bool {
  let hwnd = unsafe { GetForegroundWindow() };
  if hwnd.0.is_null() {
    return false;
  }
  let mut pid: u32 = 0;
  unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
  if pid == 0 {
    return false;
  }
  let Ok(handle) = (unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }) else {
    return false;
  };
  let mut buf = [0u16; 260];
  let mut len = buf.len() as u32;
  let ok = unsafe {
    QueryFullProcessImageNameW(
      handle,
      PROCESS_NAME_FORMAT(0),
      windows::core::PWSTR(buf.as_mut_ptr()),
      &mut len,
    )
    .is_ok()
  };
  unsafe {
    let _ = CloseHandle(handle);
  }
  if !ok || len == 0 {
    return false;
  }
  let full_path = String::from_utf16_lossy(&buf[..len as usize]);
  let exe_name = full_path
    .rsplit(['\\', '/'])
    .next()
    .unwrap_or("")
    .to_ascii_lowercase();
  if let Ok(guard) = allowed_processes_lock().lock() {
    guard.iter().any(|p| p == &exe_name)
  } else {
    false
  }
}

pub fn update_game_filter(enabled: bool, processes: Vec<String>) {
  if let Ok(mut guard) = hot_config_lock().lock() {
    guard.game_filter_enabled = enabled;
  }
  if let Ok(mut guard) = allowed_processes_lock().lock() {
    *guard = processes
      .into_iter()
      .map(|p| p.trim().to_ascii_lowercase())
      .filter(|p| !p.is_empty())
      .collect();
  }
}

fn hot_config_lock() -> &'static Mutex<HotConfig> {
  HOT_CONFIG.get_or_init(|| Mutex::new(HotConfig::default()))
}

#[derive(Clone)]
struct EditConfig {
  master_enabled: bool,
  enabled: bool,
  select_code: Option<InputCode>,
  edit_code: Option<InputCode>,
  toggle_code: Option<InputCode>,
  delay_ms: u64,
  notifications_enabled: bool,
  overlay_position: String,
  overlay_anim: String,
  lang: String,
  theme: String,
  accent: String,
}

impl Default for EditConfig {
  fn default() -> Self {
    Self {
      master_enabled: true,
      enabled: false,
      select_code: Some(InputCode::MouseLeft),
      edit_code: Some(InputCode::Key(0x47)), // 'G'
      toggle_code: Some(InputCode::Key(0x77)), // 'F8'
      delay_ms: 10,
      notifications_enabled: true,
      overlay_position: "bottom".to_string(),
      overlay_anim: "morph".to_string(),
      lang: "ru".to_string(),
      theme: "light".to_string(),
      accent: "#6750a4".to_string(),
    }
  }
}

enum MacroAction {
  StartHold {
    select_code: InputCode,
    edit_code: InputCode,
    delay_ms: u64,
  },
  FinishHold {
    select_code: InputCode,
  },
}

static CONFIG: OnceLock<Mutex<EditConfig>> = OnceLock::new();
static WORKER_TX: OnceLock<mpsc::Sender<MacroAction>> = OnceLock::new();
static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
static IS_HOLDING: AtomicBool = AtomicBool::new(false);
static TOGGLE_HOLDING: AtomicBool = AtomicBool::new(false);
static STARTED: OnceLock<()> = OnceLock::new();

pub fn show_overlay(active: bool) {
  let (notifications_enabled, position, anim, lang, theme, accent) = match config_lock().lock() {
    Ok(guard) => (
      guard.notifications_enabled,
      guard.overlay_position.clone(),
      guard.overlay_anim.clone(),
      guard.lang.clone(),
      guard.theme.clone(),
      guard.accent.clone(),
    ),
    Err(_) => return,
  };

  if !notifications_enabled {
    return;
  }

  native_overlay::show(native_overlay::OverlayCmd {
    active,
    position,
    anim,
    lang,
    theme,
    accent,
  });
}

fn config_lock() -> &'static Mutex<EditConfig> {
  CONFIG.get_or_init(|| Mutex::new(EditConfig::default()))
}

pub(crate) fn parse_input_code(label: &str) -> Option<InputCode> {
  let trimmed = label.trim();
  match trimmed {
    "ЛКМ" | "LMB" => return Some(InputCode::MouseLeft),
    "ПКМ" | "RMB" => return Some(InputCode::MouseRight),
    "СКМ" | "MMB" => return Some(InputCode::MouseMiddle),
    "Mouse4" => return Some(InputCode::MouseX1),
    "Mouse5" => return Some(InputCode::MouseX2),
    _ => {}
  }

  let upper = trimmed.to_ascii_uppercase();
  if upper.len() == 1 {
    let ch = upper.as_bytes()[0];
    if ch.is_ascii_alphanumeric() {
      return Some(InputCode::Key(ch as u16));
    }
  }

  if let Some(rest) = upper.strip_prefix('F') {
    if let Ok(n) = rest.parse::<u16>() {
      if (1..=12).contains(&n) {
        return Some(InputCode::Key(0x70 + (n - 1)));
      }
    }
  }

  match upper.as_str() {
    "SPACE" => Some(InputCode::Key(0x20)),
    "SHIFT" | "LSHIFT" => Some(InputCode::Key(0xA0)),
    "RSHIFT" => Some(InputCode::Key(0xA1)),
    "CONTROL" | "CTRL" | "LCTRL" => Some(InputCode::Key(0xA2)),
    "RCTRL" => Some(InputCode::Key(0xA3)),
    "ALT" | "LALT" => Some(InputCode::Key(0xA4)),
    "RALT" => Some(InputCode::Key(0xA5)),
    "TAB" => Some(InputCode::Key(0x09)),
    "ENTER" => Some(InputCode::Key(0x0D)),
    "CAPSLOCK" => Some(InputCode::Key(0x14)),
    "BACKSPACE" => Some(InputCode::Key(0x08)),
    ";" => Some(InputCode::Key(0xBA)),
    "=" => Some(InputCode::Key(0xBB)),
    "," => Some(InputCode::Key(0xBC)),
    "-" => Some(InputCode::Key(0xBD)),
    "." => Some(InputCode::Key(0xBE)),
    "/" => Some(InputCode::Key(0xBF)),
    "`" => Some(InputCode::Key(0xC0)),
    "[" => Some(InputCode::Key(0xDB)),
    "\\" => Some(InputCode::Key(0xDC)),
    "]" => Some(InputCode::Key(0xDD)),
    "'" => Some(InputCode::Key(0xDE)),
    _ => None,
  }
}

pub(crate) fn send_input_event(code: InputCode, down: bool) {
  let input = match code {
    InputCode::Key(vk) => {
      let scan = unsafe { MapVirtualKeyW(vk as u32, MAPVK_VK_TO_VSC) as u16 };
      INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
          ki: KEYBDINPUT {
            wVk: VIRTUAL_KEY(vk),
            wScan: scan,
            dwFlags: if down { Default::default() } else { KEYEVENTF_KEYUP },
            time: 0,
            dwExtraInfo: MACRO_EXTRA_INFO,
          },
        },
      }
    }
    InputCode::MouseLeft => mouse_input(if down { MOUSEEVENTF_LEFTDOWN } else { MOUSEEVENTF_LEFTUP }, 0),
    InputCode::MouseRight => mouse_input(if down { MOUSEEVENTF_RIGHTDOWN } else { MOUSEEVENTF_RIGHTUP }, 0),
    InputCode::MouseMiddle => mouse_input(if down { MOUSEEVENTF_MIDDLEDOWN } else { MOUSEEVENTF_MIDDLEUP }, 0),
    InputCode::MouseX1 => mouse_input(if down { MOUSEEVENTF_XDOWN } else { MOUSEEVENTF_XUP }, 1),
    InputCode::MouseX2 => mouse_input(if down { MOUSEEVENTF_XDOWN } else { MOUSEEVENTF_XUP }, 2),
  };

  unsafe {
    SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
  }
}

fn mouse_input(flags: windows::Win32::UI::Input::KeyboardAndMouse::MOUSE_EVENT_FLAGS, data: u32) -> INPUT {
  INPUT {
    r#type: INPUT_MOUSE,
    Anonymous: INPUT_0 {
      mi: MOUSEINPUT {
        dx: 0,
        dy: 0,
        mouseData: data,
        dwFlags: flags,
        time: 0,
        dwExtraInfo: MACRO_EXTRA_INFO,
      },
    },
  }
}

pub(crate) fn send_mouse_move(dx: i32, dy: i32) {
  let input = INPUT {
    r#type: INPUT_MOUSE,
    Anonymous: INPUT_0 {
      mi: MOUSEINPUT {
        dx,
        dy,
        mouseData: 0,
        dwFlags: MOUSEEVENTF_MOVE,
        time: 0,
        dwExtraInfo: MACRO_EXTRA_INFO,
      },
    },
  };
  unsafe {
    SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
  }
}

pub(crate) fn send_mouse_scroll(steps: i32) {
  let input = INPUT {
    r#type: INPUT_MOUSE,
    Anonymous: INPUT_0 {
      mi: MOUSEINPUT {
        dx: 0,
        dy: 0,
        mouseData: (steps * 120) as u32,
        dwFlags: MOUSEEVENTF_WHEEL,
        time: 0,
        dwExtraInfo: MACRO_EXTRA_INFO,
      },
    },
  };
  unsafe {
    SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
  }
}

pub(crate) fn send_unicode_text(text: &str) {
  let mut inputs = Vec::new();
  for unit in text.encode_utf16() {
    inputs.push(INPUT {
      r#type: INPUT_KEYBOARD,
      Anonymous: INPUT_0 {
        ki: KEYBDINPUT {
          wVk: VIRTUAL_KEY(0),
          wScan: unit,
          dwFlags: KEYEVENTF_UNICODE,
          time: 0,
          dwExtraInfo: MACRO_EXTRA_INFO,
        },
      },
    });
    inputs.push(INPUT {
      r#type: INPUT_KEYBOARD,
      Anonymous: INPUT_0 {
        ki: KEYBDINPUT {
          wVk: VIRTUAL_KEY(0),
          wScan: unit,
          dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
          time: 0,
          dwExtraInfo: MACRO_EXTRA_INFO,
        },
      },
    });
  }
  if !inputs.is_empty() {
    unsafe {
      SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
  }
}

fn handle_trigger_event(code: InputCode, is_down: bool) -> bool {
  let cfg = match hot_config_lock().lock() {
    Ok(guard) => *guard,
    Err(_) => return false,
  };

  if cfg.toggle_code == Some(code) {
    if is_down {
      if !TOGGLE_HOLDING.swap(true, Ordering::SeqCst) {
        let new_master = if let Ok(mut guard) = hot_config_lock().lock() {
          guard.master_enabled = !guard.master_enabled;
          if !guard.master_enabled {
            if IS_HOLDING.swap(false, Ordering::SeqCst) {
              if let Some(sel) = guard.select_code {
                send_input_event(sel, false);
              }
            }
            crate::custom_macros::stop_all();
          }
          Some(guard.master_enabled)
        } else {
          None
        };
        if let Some(new_master) = new_master {
          if let Ok(mut guard) = config_lock().lock() {
            guard.master_enabled = new_master;
          }
          if let Some(app) = APP_HANDLE.get() {
            let _ = app.emit("master-macro-toggled", new_master);
          }
          show_overlay(new_master);
        }
      }
    } else {
      TOGGLE_HOLDING.store(false, Ordering::SeqCst);
    }
    return false;
  }

  if !cfg.master_enabled {
    return false;
  }

  if cfg.game_filter_enabled && !is_allowed_foreground_process() {
    return false;
  }

  if crate::custom_macros::handle_input_event(code, is_down) {
    return true;
  }

  if !cfg.enabled {
    return false;
  }

  let (Some(edit_code), Some(select_code)) = (cfg.edit_code, cfg.select_code) else {
    return false;
  };

  if code != edit_code {
    return false;
  }

  let Some(tx) = WORKER_TX.get() else {
    return false;
  };

  if is_down {
    if !IS_HOLDING.swap(true, Ordering::SeqCst) {
      let _ = tx.send(MacroAction::StartHold {
        select_code,
        edit_code,
        delay_ms: cfg.delay_ms,
      });
    }
    return true;
  } else if IS_HOLDING.swap(false, Ordering::SeqCst) {
    let _ = tx.send(MacroAction::FinishHold { select_code });
    return true;
  }
  true
}

unsafe extern "system" fn keyboard_hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
  if code >= 0 {
    let kb = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
    if kb.dwExtraInfo != MACRO_EXTRA_INFO {
      let msg = wparam.0 as u32;
      let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
      let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;
      if is_down || is_up {
        if handle_trigger_event(InputCode::Key(kb.vkCode as u16), is_down) {
          return LRESULT(1);
        }
      }
    }
  }
  unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

unsafe extern "system" fn mouse_hook_proc(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
  if code >= 0 {
    let ms = unsafe { &*(lparam.0 as *const MSLLHOOKSTRUCT) };
    if ms.dwExtraInfo != MACRO_EXTRA_INFO {
      let msg = wparam.0 as u32;
      let xbutton = ((ms.mouseData >> 16) & 0xFFFF) as u16;
      let event = match msg {
        WM_LBUTTONDOWN => Some((InputCode::MouseLeft, true)),
        WM_LBUTTONUP => Some((InputCode::MouseLeft, false)),
        WM_RBUTTONDOWN => Some((InputCode::MouseRight, true)),
        WM_RBUTTONUP => Some((InputCode::MouseRight, false)),
        WM_MBUTTONDOWN => Some((InputCode::MouseMiddle, true)),
        WM_MBUTTONUP => Some((InputCode::MouseMiddle, false)),
        WM_XBUTTONDOWN if xbutton == 1 => Some((InputCode::MouseX1, true)),
        WM_XBUTTONUP if xbutton == 1 => Some((InputCode::MouseX1, false)),
        WM_XBUTTONDOWN if xbutton == 2 => Some((InputCode::MouseX2, true)),
        WM_XBUTTONUP if xbutton == 2 => Some((InputCode::MouseX2, false)),
        _ => None,
      };
      if let Some((input_code, is_down)) = event {
        if handle_trigger_event(input_code, is_down) {
          return LRESULT(1);
        }
      }
    }
  }
  unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

pub fn init(app: AppHandle) {
  let _ = APP_HANDLE.set(app);
  native_overlay::init();
  STARTED.get_or_init(|| {
    let (tx, rx) = mpsc::channel::<MacroAction>();
    let _ = WORKER_TX.set(tx);

    thread::spawn(move || {
      while let Ok(action) = rx.recv() {
        match action {
          MacroAction::StartHold {
            select_code,
            edit_code,
            delay_ms,
          } => {
            send_input_event(edit_code, true);
            thread::sleep(Duration::from_millis(5));
            send_input_event(edit_code, false);
            if delay_ms > 0 {
              thread::sleep(Duration::from_millis(delay_ms));
            }
            if IS_HOLDING.load(Ordering::SeqCst) {
              send_input_event(select_code, true);
            }
          }
          MacroAction::FinishHold { select_code } => {
            send_input_event(select_code, false);
          }
        }
      }
    });

    thread::spawn(|| unsafe {
      let hmod = GetModuleHandleW(None).ok().map(Into::into);
      let kb_hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard_hook_proc), hmod, 0);
      let ms_hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_hook_proc), hmod, 0);
      if let Err(e) = &kb_hook {
        log::error!("Failed to install keyboard hook: {e:?}");
      }
      if let Err(e) = &ms_hook {
        log::error!("Failed to install mouse hook: {e:?}");
      }
      let mut msg = MSG::default();
      while GetMessageW(&mut msg, None, 0, 0).as_bool() {}
    });
  });
}

pub fn update_config(
  master_enabled: bool,
  enabled: bool,
  select_key: &str,
  edit_key: &str,
  toggle_key: &str,
  delay_ms: u64,
  notifications_enabled: bool,
  overlay_position: &str,
  overlay_anim: &str,
  lang: &str,
  theme: &str,
  accent: &str,
) {
  if !master_enabled || !enabled {
    if IS_HOLDING.swap(false, Ordering::SeqCst) {
      if let Some(sel) = parse_input_code(select_key) {
        send_input_event(sel, false);
      }
    }
  }
  if let Ok(mut guard) = hot_config_lock().lock() {
    guard.master_enabled = master_enabled;
    guard.enabled = enabled;
    guard.select_code = parse_input_code(select_key);
    guard.edit_code = parse_input_code(edit_key);
    guard.toggle_code = parse_input_code(toggle_key);
    guard.delay_ms = delay_ms;
  }
  if let Ok(mut guard) = config_lock().lock() {
    guard.master_enabled = master_enabled;
    guard.enabled = enabled;
    guard.select_code = parse_input_code(select_key);
    guard.edit_code = parse_input_code(edit_key);
    guard.toggle_code = parse_input_code(toggle_key);
    guard.delay_ms = delay_ms;
    guard.notifications_enabled = notifications_enabled;
    guard.overlay_position = overlay_position.to_string();
    guard.overlay_anim = overlay_anim.to_string();
    guard.lang = lang.to_string();
    guard.theme = theme.to_string();
    guard.accent = accent.to_string();
  }
}

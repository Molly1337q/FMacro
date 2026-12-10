use std::sync::{mpsc, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{COLORREF, HINSTANCE, HWND, LPARAM, LRESULT, POINT, SIZE, WPARAM};
use windows::Win32::Graphics::Gdi::{
  CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetDC, ReleaseDC, SelectObject,
  AC_SRC_ALPHA, AC_SRC_OVER, BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BLENDFUNCTION, DIB_RGB_COLORS,
};
use windows::Win32::Graphics::GdiPlus::{
  FillModeAlternate, FontStyleBold, GdipAddPathArc, GdipClosePathFigure, GdipCreateFont,
  GdipCreateFontFamilyFromName, GdipCreateFromHDC, GdipCreatePath, GdipCreatePen1,
  GdipCreateSolidFill, GdipDeleteBrush, GdipDeleteFont, GdipDeleteFontFamily,
  GdipDeleteGraphics, GdipDeletePath, GdipDeletePen, GdipDrawPath, GdipDrawString,
  GdipFillEllipse, GdipFillPath, GdipGraphicsClear, GdipMeasureString, GdipSetSmoothingMode,
  GdipSetStringFormatLineAlign, GdipSetTextRenderingHint, GdipStringFormatGetGenericTypographic,
  GdiplusStartup, GdiplusStartupInput, GpBrush, GpFont, GpFontFamily, GpGraphics, GpPath, GpPen,
  GpSolidFill, GpStringFormat, RectF, SmoothingModeHighQuality, StringAlignmentCenter,
  TextRenderingHintAntiAliasGridFit, UnitPixel,
};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::WindowsAndMessaging::{
  CreateWindowExW, DefWindowProcW, DispatchMessageW, GetSystemMetrics, KillTimer, PeekMessageW,
  PostMessageW, RegisterClassW, SetTimer, SetWindowPos, ShowWindow, TranslateMessage, HWND_TOPMOST,
  MSG, PM_REMOVE, SM_CXSCREEN, SM_CYSCREEN, SWP_NOACTIVATE, SW_HIDE, SW_SHOWNOACTIVATE,
  ULW_ALPHA, UpdateLayeredWindow, WM_APP, WM_TIMER, WNDCLASSW, WS_EX_LAYERED, WS_EX_NOACTIVATE,
  WS_EX_TOOLWINDOW, WS_EX_TOPMOST, WS_EX_TRANSPARENT, WS_POPUP,
};

const WM_SHOW_OVERLAY: u32 = WM_APP + 1;
const TIMER_FRAME: usize = 1;
const WIN_W: i32 = 340;
const WIN_H: i32 = 88;
const HOLD_MS: u64 = 1600;
const IN_MS: f32 = 200.0;
const MORPH_MS: f32 = 220.0;
const OUT_MS: f32 = 200.0;

#[derive(Clone)]
pub struct OverlayCmd {
  pub active: bool,
  pub position: String,
  pub anim: String,
  pub lang: String,
  pub theme: String,
  pub accent: String,
}

static OVERLAY_TX: OnceLock<mpsc::Sender<OverlayCmd>> = OnceLock::new();
static OVERLAY_HWND: OnceLock<isize> = OnceLock::new();

#[derive(Clone, Copy, PartialEq)]
enum Phase {
  Hidden,
  Visible,
  Hiding,
}

struct AnimState {
  phase: Phase,
  active: bool,
  position: String,
  anim: String,
  lang: String,
  theme: String,
  accent: String,
  phase_start: Instant,
  morph_start: Instant,
  hold_deadline: Instant,
  from_w: f32,
  curr_w: f32,
  target_w: f32,
  visible_on_screen: bool,
}

impl Default for AnimState {
  fn default() -> Self {
    let now = Instant::now();
    Self {
      phase: Phase::Hidden,
      active: false,
      position: "bottom".to_string(),
      anim: "morph".to_string(),
      lang: "ru".to_string(),
      theme: "dark".to_string(),
      accent: "#6750a4".to_string(),
      phase_start: now,
      morph_start: now,
      hold_deadline: now,
      from_w: 180.0,
      curr_w: 180.0,
      target_w: 180.0,
      visible_on_screen: false,
    }
  }
}

pub fn init() {
  if OVERLAY_TX.get().is_some() {
    return;
  }
  let (tx, rx) = mpsc::channel::<OverlayCmd>();
  let _ = OVERLAY_TX.set(tx);

  thread::spawn(move || unsafe {
    let mut gdip_token: usize = 0;
    let gdip_input = GdiplusStartupInput {
      GdiplusVersion: 1,
      ..Default::default()
    };
    let _ = GdiplusStartup(&mut gdip_token, &gdip_input, std::ptr::null_mut());

    let hinstance: HINSTANCE = GetModuleHandleW(None).unwrap_or_default().into();
    let class_name = w!("FMacroNativeOverlay");
    let wc = WNDCLASSW {
      lpfnWndProc: Some(wnd_proc),
      hInstance: hinstance,
      lpszClassName: class_name,
      ..Default::default()
    };
    RegisterClassW(&wc);

    let hwnd = CreateWindowExW(
      WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE,
      class_name,
      w!("FMacro Overlay"),
      WS_POPUP,
      0,
      0,
      WIN_W,
      WIN_H,
      None,
      None,
      Some(hinstance),
      None,
    )
    .unwrap_or_default();

    let _ = OVERLAY_HWND.set(hwnd.0 as isize);

    let mut state = AnimState::default();
    let mut msg = MSG::default();

    loop {
      while let Ok(cmd) = rx.try_recv() {
        apply_command(hwnd, &mut state, cmd);
      }

      if !PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
        // Sleep briefly when idle, or wait for next message when animating via timer
        if state.phase == Phase::Hidden {
          thread::sleep(Duration::from_millis(8));
        } else {
          thread::sleep(Duration::from_millis(4));
        }
        continue;
      }

      if msg.message == WM_TIMER && msg.wParam.0 == TIMER_FRAME {
        tick_frame(hwnd, &mut state);
      } else if msg.message == WM_SHOW_OVERLAY {
        while let Ok(cmd) = rx.try_recv() {
          apply_command(hwnd, &mut state, cmd);
        }
      } else {
        let _ = TranslateMessage(&msg);
        DispatchMessageW(&msg);
      }
    }
  });
}

pub fn show(cmd: OverlayCmd) {
  init();
  if let Some(tx) = OVERLAY_TX.get() {
    let _ = tx.send(cmd);
  }
  if let Some(&raw) = OVERLAY_HWND.get() {
    unsafe {
      let _ = PostMessageW(Some(HWND(raw as *mut _)), WM_SHOW_OVERLAY, WPARAM(0), LPARAM(0));
    }
  }
}

unsafe fn apply_command(hwnd: HWND, state: &mut AnimState, cmd: OverlayCmd) {
  let now = Instant::now();
  let label = label_for(&cmd.lang, cmd.active);
  let dpi = (unsafe { GetDpiForWindow(hwnd) } as f32).max(96.0);
  let scale = dpi / 96.0;
  let measured = unsafe { measure_pill_width(label, scale) };

  let was_visible = state.phase != Phase::Hidden;
  state.active = cmd.active;
  state.position = cmd.position;
  state.anim = cmd.anim;
  state.lang = cmd.lang;
  state.theme = cmd.theme;
  state.accent = cmd.accent;
  state.hold_deadline = now + Duration::from_millis(HOLD_MS);

  if was_visible {
    state.from_w = state.curr_w;
    state.target_w = measured;
    state.morph_start = now;
    if state.phase == Phase::Hiding {
      state.phase = Phase::Visible;
      state.phase_start = now;
    }
  } else {
    state.phase = Phase::Visible;
    state.phase_start = now;
    state.morph_start = now - Duration::from_millis(MORPH_MS as u64);
    state.from_w = measured;
    state.curr_w = measured;
    state.target_w = measured;

    let screen_w = unsafe { GetSystemMetrics(SM_CXSCREEN) };
    let screen_h = unsafe { GetSystemMetrics(SM_CYSCREEN) };
    let win_w = (WIN_W as f32 * scale).round() as i32;
    let win_h = (WIN_H as f32 * scale).round() as i32;
    let x = (screen_w - win_w) / 2;
    let y = if state.position == "top" {
      (12.0 * scale).round() as i32
    } else {
      screen_h - win_h - (36.0 * scale).round() as i32
    };
    unsafe {
      let _ = SetWindowPos(
        hwnd,
        Some(HWND_TOPMOST),
        x,
        y,
        win_w,
        win_h,
        SWP_NOACTIVATE,
      );
      let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
      state.visible_on_screen = true;
    }
  }

  unsafe {
    SetTimer(Some(hwnd), TIMER_FRAME, 8, None);
    tick_frame(hwnd, state);
  }
}

unsafe fn tick_frame(hwnd: HWND, state: &mut AnimState) {
  let now = Instant::now();
  if state.phase == Phase::Visible && now >= state.hold_deadline {
    state.phase = Phase::Hiding;
    state.phase_start = now;
  }

  let dpi = (unsafe { GetDpiForWindow(hwnd) } as f32).max(96.0);
  let scale = dpi / 96.0;

  let morph_t = ((now - state.morph_start).as_secs_f32() * 1000.0 / MORPH_MS).clamp(0.0, 1.0);
  let ease_morph = ease_out_cubic(morph_t);
  state.curr_w = state.from_w + (state.target_w - state.from_w) * ease_morph;

  let (alpha, slide_y) = match state.phase {
    Phase::Hidden => return,
    Phase::Visible => {
      let t = ((now - state.phase_start).as_secs_f32() * 1000.0 / IN_MS).clamp(0.0, 1.0);
      let e = ease_out_cubic(t);
      let dir = if state.position == "top" { -1.0 } else { 1.0 };
      (e, (1.0 - e) * 14.0 * dir * scale)
    }
    Phase::Hiding => {
      let t = ((now - state.phase_start).as_secs_f32() * 1000.0 / OUT_MS).clamp(0.0, 1.0);
      let e = ease_out_cubic(t);
      if t >= 1.0 {
        state.phase = Phase::Hidden;
        state.visible_on_screen = false;
        unsafe {
          let _ = KillTimer(Some(hwnd), TIMER_FRAME);
          let _ = ShowWindow(hwnd, SW_HIDE);
        }
        return;
      }
      let dir = if state.position == "top" { -1.0 } else { 1.0 };
      (1.0 - e, e * 14.0 * dir * scale)
    }
  };

  let text_scale = if morph_t < 1.0 && state.anim == "pop" {
    0.92 + 0.08 * ease_morph
  } else {
    1.0
  };
  let text_alpha = if morph_t < 1.0 && state.anim != "none" {
    0.55 + 0.45 * ease_morph
  } else {
    1.0
  };

  unsafe {
    render_layered(hwnd, state, scale, alpha, slide_y, text_alpha, text_scale);
  }
}

unsafe fn render_layered(
  hwnd: HWND,
  state: &AnimState,
  scale: f32,
  alpha: f32,
  slide_y: f32,
  text_alpha: f32,
  text_scale: f32,
) {
  let win_w = (WIN_W as f32 * scale).round() as i32;
  let win_h = (WIN_H as f32 * scale).round() as i32;

  let screen_dc = unsafe { GetDC(None) };
  let mem_dc = unsafe { CreateCompatibleDC(Some(screen_dc)) };
  let bmi = BITMAPINFO {
    bmiHeader: BITMAPINFOHEADER {
      biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
      biWidth: win_w,
      biHeight: -win_h,
      biPlanes: 1,
      biBitCount: 32,
      biCompression: BI_RGB.0,
      ..Default::default()
    },
    ..Default::default()
  };

  let mut bits: *mut std::ffi::c_void = std::ptr::null_mut();
  let Ok(dib) = (unsafe { CreateDIBSection(Some(screen_dc), &bmi, DIB_RGB_COLORS, &mut bits, None, 0) }) else {
    unsafe {
      let _ = DeleteDC(mem_dc);
      ReleaseDC(None, screen_dc);
    }
    return;
  };
  let old_bmp = unsafe { SelectObject(mem_dc, dib.into()) };

  let mut graphics: *mut GpGraphics = std::ptr::null_mut();
  unsafe {
    GdipCreateFromHDC(mem_dc, &mut graphics);
    GdipSetSmoothingMode(graphics, SmoothingModeHighQuality);
    GdipSetTextRenderingHint(graphics, TextRenderingHintAntiAliasGridFit);
    GdipGraphicsClear(graphics, 0);

    let (bg_rgb, fg_rgb, outline_rgb, accent_rgb, dot_off_rgb) =
      palette_for(&state.theme, &state.accent);

    let pill_w = state.curr_w;
    let pill_h = 40.0 * scale;
    let px = (win_w as f32 - pill_w) / 2.0;
    let py = (win_h as f32 - pill_h) / 2.0 + slide_y;

    // Soft layered shadow
    for i in (1..=3).rev() {
      let expand = i as f32 * 2.5 * scale;
      let s_alpha = ((alpha * (22.0 / i as f32)) as u32).min(255);
      let s_col = (s_alpha << 24) | 0x0000_0000;
      fill_rounded_pill(
        graphics,
        px - expand * 0.5,
        py + (2.0 * scale) - expand * 0.3,
        pill_w + expand,
        pill_h + expand,
        s_col,
      );
    }

    let a_byte = ((alpha * 255.0).round() as u32).min(255);
    let bg_col = (a_byte << 24) | bg_rgb;
    fill_rounded_pill(graphics, px, py, pill_w, pill_h, bg_col);

    let border_rgb = if state.active { accent_rgb } else { outline_rgb };
    let border_col = (a_byte << 24) | border_rgb;
    stroke_rounded_pill(graphics, px, py, pill_w, pill_h, border_col, 1.2 * scale);

    // Status dot
    let dot_d = 8.0 * scale;
    let dot_x = px + 16.0 * scale;
    let dot_y = py + (pill_h - dot_d) / 2.0;
    let dot_rgb = if state.active { accent_rgb } else { dot_off_rgb };
    let dot_col = (a_byte << 24) | dot_rgb;
    let mut dot_brush: *mut GpSolidFill = std::ptr::null_mut();
    GdipCreateSolidFill(dot_col, &mut dot_brush);
    GdipFillEllipse(graphics, dot_brush as *mut GpBrush, dot_x, dot_y, dot_d, dot_d);
    GdipDeleteBrush(dot_brush as *mut GpBrush);

    // Label text
    let label = label_for(&state.lang, state.active);
    let wide: Vec<u16> = label.encode_utf16().collect();
    let t_alpha = ((alpha * text_alpha * 255.0).round() as u32).min(255);
    let fg_col = (t_alpha << 24) | fg_rgb;

    let mut family: *mut GpFontFamily = std::ptr::null_mut();
    if GdipCreateFontFamilyFromName(w!("Segoe UI"), std::ptr::null_mut(), &mut family)
      != windows::Win32::Graphics::GdiPlus::Ok
    {
      let _ = GdipCreateFontFamilyFromName(w!("Arial"), std::ptr::null_mut(), &mut family);
    }
    let mut font: *mut GpFont = std::ptr::null_mut();
    GdipCreateFont(family, 13.0 * scale * text_scale, FontStyleBold.0, UnitPixel, &mut font);

    let mut fmt: *mut GpStringFormat = std::ptr::null_mut();
    GdipStringFormatGetGenericTypographic(&mut fmt);
    GdipSetStringFormatLineAlign(fmt, StringAlignmentCenter);

    let mut txt_brush: *mut GpSolidFill = std::ptr::null_mut();
    GdipCreateSolidFill(fg_col, &mut txt_brush);

    let text_x = px + 16.0 * scale + dot_d + 8.0 * scale;
    let layout = RectF {
      X: text_x,
      Y: py - 0.25 * scale,
      Width: (pill_w - 32.0 * scale).max(10.0),
      Height: pill_h,
    };
    GdipDrawString(
      graphics,
      PCWSTR(wide.as_ptr()),
      wide.len() as i32,
      font,
      &layout,
      fmt,
      txt_brush as *mut GpBrush,
    );

    GdipDeleteBrush(txt_brush as *mut GpBrush);
    GdipDeleteFont(font);
    GdipDeleteFontFamily(family);
    GdipDeleteGraphics(graphics);
  }

  let pt_src = POINT { x: 0, y: 0 };
  let size = SIZE { cx: win_w, cy: win_h };
  let blend = BLENDFUNCTION {
    BlendOp: AC_SRC_OVER as u8,
    BlendFlags: 0,
    SourceConstantAlpha: 255,
    AlphaFormat: AC_SRC_ALPHA as u8,
  };
  unsafe {
    let _ = UpdateLayeredWindow(
      hwnd,
      None,
      None,
      Some(&size),
      Some(mem_dc),
      Some(&pt_src),
      COLORREF(0),
      Some(&blend),
      ULW_ALPHA,
    );
    SelectObject(mem_dc, old_bmp);
    let _ = DeleteObject(dib.into());
    let _ = DeleteDC(mem_dc);
    ReleaseDC(None, screen_dc);
  }
}

unsafe fn measure_pill_width(label: &str, scale: f32) -> f32 {
  let screen_dc = unsafe { GetDC(None) };
  let mut graphics: *mut GpGraphics = std::ptr::null_mut();
  let width;
  unsafe {
    GdipCreateFromHDC(screen_dc, &mut graphics);
    let mut family: *mut GpFontFamily = std::ptr::null_mut();
    if GdipCreateFontFamilyFromName(w!("Segoe UI"), std::ptr::null_mut(), &mut family)
      != windows::Win32::Graphics::GdiPlus::Ok
    {
      let _ = GdipCreateFontFamilyFromName(w!("Arial"), std::ptr::null_mut(), &mut family);
    }
    let mut font: *mut GpFont = std::ptr::null_mut();
    GdipCreateFont(family, 13.0 * scale, FontStyleBold.0, UnitPixel, &mut font);
    let mut fmt: *mut GpStringFormat = std::ptr::null_mut();
    GdipStringFormatGetGenericTypographic(&mut fmt);
    let wide: Vec<u16> = label.encode_utf16().collect();
    let layout = RectF {
      X: 0.0,
      Y: 0.0,
      Width: 500.0,
      Height: 60.0,
    };
    let mut bound = RectF::default();
    GdipMeasureString(
      graphics,
      PCWSTR(wide.as_ptr()),
      wide.len() as i32,
      font,
      &layout,
      fmt,
      &mut bound,
      std::ptr::null_mut(),
      std::ptr::null_mut(),
    );
    width = (bound.Width + 48.0 * scale).clamp(140.0 * scale, 300.0 * scale);
    GdipDeleteFont(font);
    GdipDeleteFontFamily(family);
    GdipDeleteGraphics(graphics);
    ReleaseDC(None, screen_dc);
  }
  width
}

unsafe fn build_pill_path(x: f32, y: f32, w: f32, h: f32) -> *mut GpPath {
  let mut path: *mut GpPath = std::ptr::null_mut();
  let r = h / 2.0;
  let d = h;
  unsafe {
    GdipCreatePath(FillModeAlternate, &mut path);
    GdipAddPathArc(path, x, y, d, d, 90.0, 180.0);
    GdipAddPathArc(path, x + w - d, y, d, d, 270.0, 180.0);
    GdipClosePathFigure(path);
    let _ = r;
  }
  path
}

unsafe fn fill_rounded_pill(graphics: *mut GpGraphics, x: f32, y: f32, w: f32, h: f32, argb: u32) {
  unsafe {
    let path = build_pill_path(x, y, w, h);
    let mut brush: *mut GpSolidFill = std::ptr::null_mut();
    GdipCreateSolidFill(argb, &mut brush);
    GdipFillPath(graphics, brush as *mut GpBrush, path);
    GdipDeleteBrush(brush as *mut GpBrush);
    GdipDeletePath(path);
  }
}

unsafe fn stroke_rounded_pill(
  graphics: *mut GpGraphics,
  x: f32,
  y: f32,
  w: f32,
  h: f32,
  argb: u32,
  width: f32,
) {
  unsafe {
    let path = build_pill_path(x, y, w, h);
    let mut pen: *mut GpPen = std::ptr::null_mut();
    GdipCreatePen1(argb, width, UnitPixel, &mut pen);
    GdipDrawPath(graphics, pen, path);
    GdipDeletePen(pen);
    GdipDeletePath(path);
  }
}

unsafe extern "system" fn wnd_proc(
  hwnd: HWND,
  msg: u32,
  wparam: WPARAM,
  lparam: LPARAM,
) -> LRESULT {
  unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
}

fn label_for(lang: &str, active: bool) -> &'static str {
  if lang == "en" {
    if active {
      "Macros enabled"
    } else {
      "Macros disabled"
    }
  } else if active {
    "Макросы включены"
  } else {
    "Макросы выключены"
  }
}

fn ease_out_cubic(t: f32) -> f32 {
  1.0 - (1.0 - t).powi(3)
}

fn palette_for(theme: &str, hex: &str) -> (u32, u32, u32, u32, u32) {
  let (h, s) = hex_to_hsl(hex);
  let is_mono = s < 6.0;
  let sat = if is_mono { 0.0 } else { s };
  let neutral_sat = if is_mono { 0.0 } else { (sat * 0.16).min(16.0) };
  if theme == "light" {
    let light_sat = if is_mono { 0.0 } else { (sat * 0.72).min(62.0) };
    (
      hsl_to_rgb(h, neutral_sat, 92.0),
      0x1D1B20,
      hsl_to_rgb(h, neutral_sat, 78.0),
      hsl_to_rgb(h, light_sat, if is_mono { 18.0 } else { 40.0 }),
      hsl_to_rgb(h, neutral_sat, 46.0),
    )
  } else {
    let dark_sat = if is_mono { 0.0 } else { (sat * 0.75).min(58.0) };
    (
      hsl_to_rgb(h, neutral_sat, 17.0),
      0xE6E0E9,
      hsl_to_rgb(h, neutral_sat, 30.0),
      hsl_to_rgb(h, dark_sat, if is_mono { 86.0 } else { 72.0 }),
      hsl_to_rgb(h, neutral_sat, 58.0),
    )
  }
}

fn hex_to_hsl(hex: &str) -> (f32, f32) {
  let clean = hex.trim_start_matches('#');
  if clean.len() != 6 {
    return (256.0, 34.0);
  }
  let r = u8::from_str_radix(&clean[0..2], 16).unwrap_or(103) as f32 / 255.0;
  let g = u8::from_str_radix(&clean[2..4], 16).unwrap_or(80) as f32 / 255.0;
  let b = u8::from_str_radix(&clean[4..6], 16).unwrap_or(164) as f32 / 255.0;
  let max = r.max(g).max(b);
  let min = r.min(g).min(b);
  let l = (max + min) / 2.0;
  let mut h = 0.0;
  let mut s = 0.0;
  if (max - min).abs() > f32::EPSILON {
    let d = max - min;
    s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    h = if (max - r).abs() < f32::EPSILON {
      (g - b) / d + if g < b { 6.0 } else { 0.0 }
    } else if (max - g).abs() < f32::EPSILON {
      (b - r) / d + 2.0
    } else {
      (r - g) / d + 4.0
    };
    h /= 6.0;
  }
  (h * 360.0, s * 100.0)
}

fn hsl_to_rgb(h: f32, s: f32, l: f32) -> u32 {
  let h = (h % 360.0) / 360.0;
  let s = (s / 100.0).clamp(0.0, 1.0);
  let l = (l / 100.0).clamp(0.0, 1.0);
  let (r, g, b) = if s == 0.0 {
    (l, l, l)
  } else {
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    (
      hue_to_rgb(p, q, h + 1.0 / 3.0),
      hue_to_rgb(p, q, h),
      hue_to_rgb(p, q, h - 1.0 / 3.0),
    )
  };
  let ri = (r * 255.0).round() as u32;
  let gi = (g * 255.0).round() as u32;
  let bi = (b * 255.0).round() as u32;
  (ri << 16) | (gi << 8) | bi
}

fn hue_to_rgb(p: f32, q: f32, mut t: f32) -> f32 {
  if t < 0.0 {
    t += 1.0;
  }
  if t > 1.0 {
    t -= 1.0;
  }
  if t < 1.0 / 6.0 {
    return p + (q - p) * 6.0 * t;
  }
  if t < 1.0 / 2.0 {
    return q;
  }
  if t < 2.0 / 3.0 {
    return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  }
  p
}

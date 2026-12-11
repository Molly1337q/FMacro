use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;

use crate::edit_macro::{
  parse_input_code, send_input_event, send_mouse_move, send_mouse_scroll, send_unicode_text, InputCode,
};

#[derive(Clone, Deserialize)]
pub struct CustomActionDto {
  #[serde(rename = "type")]
  pub action_type: String,
  pub key: Option<String>,
  pub delay: Option<u64>,
  pub ms: Option<u64>,
  #[serde(rename = "minMs")]
  pub min_ms: Option<u64>,
  #[serde(rename = "maxMs")]
  pub max_ms: Option<u64>,
  pub dx: Option<i32>,
  pub dy: Option<i32>,
  pub steps: Option<i32>,
  pub dir: Option<String>,
  pub text: Option<String>,
  pub curve: Option<[f64; 4]>,
  #[serde(rename = "durationMs")]
  pub duration_ms: Option<u64>,
}

#[derive(Clone, Deserialize)]
pub struct CustomMacroDto {
  pub enabled: bool,
  pub trigger: Option<String>,
  pub mode: Option<String>,
  #[serde(rename = "repeatCount")]
  pub repeat_count: Option<u32>,
  #[serde(rename = "cyclePause")]
  pub cycle_pause: Option<u64>,
  pub actions: Option<Vec<CustomActionDto>>,
}

#[derive(Clone, PartialEq, Eq)]
enum MacroMode {
  Once,
  Hold,
  Toggle,
  Repeat,
}

#[derive(Clone)]
enum CompiledAction {
  Click { code: InputCode, delay_ms: u64 },
  Hold { code: InputCode, delay_ms: u64 },
  Release { code: InputCode, delay_ms: u64 },
  Wait { ms: u64 },
  RandomWait { min_ms: u64, max_ms: u64 },
  Scroll { steps: i32 },
  MoveMouse { dx: i32, dy: i32, curve: [f64; 4], duration_ms: u64 },
  TypeText { text: String },
}

#[derive(Clone)]
struct CompiledMacro {
  trigger: InputCode,
  mode: MacroMode,
  repeat_count: u32,
  cycle_pause_ms: u64,
  actions: Vec<CompiledAction>,
}

struct RuntimeState {
  macros: Vec<CompiledMacro>,
  active_runs: HashMap<usize, Arc<AtomicBool>>,
  held_triggers: HashMap<usize, bool>,
}

static STATE: OnceLock<Mutex<RuntimeState>> = OnceLock::new();

fn state_lock() -> &'static Mutex<RuntimeState> {
  STATE.get_or_init(|| {
    Mutex::new(RuntimeState {
      macros: Vec::new(),
      active_runs: HashMap::new(),
      held_triggers: HashMap::new(),
    })
  })
}

pub fn update_macros(dtos: Vec<CustomMacroDto>) {
  let mut compiled = Vec::new();
  for m in dtos {
    if !m.enabled {
      continue;
    }
    let Some(trigger_str) = m.trigger.as_deref() else {
      continue;
    };
    let Some(trigger) = parse_input_code(trigger_str) else {
      continue;
    };
    let mode = match m.mode.as_deref() {
      Some("hold") => MacroMode::Hold,
      Some("toggle") => MacroMode::Toggle,
      Some("repeat") => MacroMode::Repeat,
      _ => MacroMode::Once,
    };
    let mut actions = Vec::new();
    for a in m.actions.unwrap_or_default() {
      match a.action_type.as_str() {
        "wait" => {
          actions.push(CompiledAction::Wait {
            ms: a.ms.unwrap_or(50),
          });
        }
        "random_wait" => {
          let mut min_ms = a.min_ms.unwrap_or(20);
          let mut max_ms = a.max_ms.unwrap_or(60);
          if min_ms > max_ms {
            std::mem::swap(&mut min_ms, &mut max_ms);
          }
          actions.push(CompiledAction::RandomWait { min_ms, max_ms });
        }
        "scroll" => {
          let steps = a.steps.unwrap_or(1).abs().max(1);
          let signed = if a.dir.as_deref() == Some("down") { -steps } else { steps };
          actions.push(CompiledAction::Scroll { steps: signed });
        }
        "move_mouse" => {
          actions.push(CompiledAction::MoveMouse {
            dx: a.dx.unwrap_or(0),
            dy: a.dy.unwrap_or(0),
            curve: a.curve.unwrap_or([0.2, 0.0, 0.0, 1.0]),
            duration_ms: a.duration_ms.unwrap_or(0),
          });
        }
        "type_text" => {
          let text = a.text.unwrap_or_default();
          if !text.is_empty() {
            actions.push(CompiledAction::TypeText { text });
          }
        }
        "click" | "hold" | "release" => {
          if let Some(code) = a.key.as_deref().and_then(parse_input_code) {
            let delay_ms = a.delay.unwrap_or(0);
            match a.action_type.as_str() {
              "click" => actions.push(CompiledAction::Click { code, delay_ms }),
              "hold" => actions.push(CompiledAction::Hold { code, delay_ms }),
              "release" => actions.push(CompiledAction::Release { code, delay_ms }),
              _ => {}
            }
          }
        }
        _ => {}
      }
    }
    if actions.is_empty() {
      continue;
    }
    compiled.push(CompiledMacro {
      trigger,
      mode,
      repeat_count: m.repeat_count.unwrap_or(3).max(1),
      cycle_pause_ms: m.cycle_pause.unwrap_or(0),
      actions,
    });
  }

  if let Ok(mut guard) = state_lock().lock() {
    for (_, flag) in guard.active_runs.drain() {
      flag.store(false, Ordering::SeqCst);
    }
    guard.held_triggers.clear();
    guard.macros = compiled;
  }
}

pub fn stop_all() {
  if let Ok(mut guard) = state_lock().lock() {
    for (_, flag) in guard.active_runs.drain() {
      flag.store(false, Ordering::SeqCst);
    }
    guard.held_triggers.clear();
  }
}

fn sleep_interruptible(ms: u64, running: &AtomicBool) -> bool {
  if ms == 0 {
    return running.load(Ordering::SeqCst);
  }
  let mut remaining = ms;
  while remaining > 0 {
    if !running.load(Ordering::SeqCst) {
      return false;
    }
    let step = remaining.min(10);
    thread::sleep(Duration::from_millis(step));
    remaining -= step;
  }
  running.load(Ordering::SeqCst)
}

fn run_actions_once(
  actions: &[CompiledAction],
  running: &AtomicBool,
  held_codes: &mut Vec<InputCode>,
) -> bool {
  for act in actions {
    if !running.load(Ordering::SeqCst) {
      return false;
    }
    match act {
      CompiledAction::Click { code, delay_ms } => {
        send_input_event(*code, true);
        thread::sleep(Duration::from_millis(12));
        send_input_event(*code, false);
        if !sleep_interruptible(*delay_ms, running) {
          return false;
        }
      }
      CompiledAction::Hold { code, delay_ms } => {
        send_input_event(*code, true);
        if !held_codes.contains(code) {
          held_codes.push(*code);
        }
        if !sleep_interruptible(*delay_ms, running) {
          return false;
        }
      }
      CompiledAction::Release { code, delay_ms } => {
        send_input_event(*code, false);
        held_codes.retain(|c| c != code);
        if !sleep_interruptible(*delay_ms, running) {
          return false;
        }
      }
      CompiledAction::Wait { ms } => {
        if !sleep_interruptible(*ms, running) {
          return false;
        }
      }
      CompiledAction::RandomWait { min_ms, max_ms } => {
        let span = max_ms.saturating_sub(*min_ms) + 1;
        let nanos = SystemTime::now()
          .duration_since(UNIX_EPOCH)
          .map(|d| d.subsec_nanos() as u64)
          .unwrap_or(0);
        let ms = *min_ms + (nanos % span);
        if !sleep_interruptible(ms, running) {
          return false;
        }
      }
      CompiledAction::Scroll { steps } => {
        send_mouse_scroll(*steps);
      }
      CompiledAction::MoveMouse {
        dx,
        dy,
        curve,
        duration_ms,
      } => {
        if *duration_ms == 0 {
          send_mouse_move(*dx, *dy);
        } else {
          let steps = ((*duration_ms / 4).max(4)).min(120) as i32;
          let step_sleep = (*duration_ms / steps as u64).max(1);
          let [_, y1, _, y2] = *curve;
          let mut sent_x = 0;
          let mut sent_y = 0;
          for i in 1..=steps {
            if !running.load(Ordering::SeqCst) {
              return false;
            }
            let t = i as f64 / steps as f64;
            let inv = 1.0 - t;
            let ease = 3.0 * inv * inv * t * y1 + 3.0 * inv * t * t * y2 + t * t * t;
            let target_x = ((*dx as f64) * ease).round() as i32;
            let target_y = ((*dy as f64) * ease).round() as i32;
            send_mouse_move(target_x - sent_x, target_y - sent_y);
            sent_x = target_x;
            sent_y = target_y;
            thread::sleep(Duration::from_millis(step_sleep));
          }
        }
      }
      CompiledAction::TypeText { text } => {
        send_unicode_text(text);
      }
    }
  }
  true
}

fn spawn_macro(m: CompiledMacro, running: Arc<AtomicBool>) {
  thread::spawn(move || {
    let mut held_codes: Vec<InputCode> = Vec::new();
    match m.mode {
      MacroMode::Once => {
        run_actions_once(&m.actions, &running, &mut held_codes);
      }
      MacroMode::Hold => {
        while running.load(Ordering::SeqCst) {
          if !run_actions_once(&m.actions, &running, &mut held_codes) {
            break;
          }
          if !sleep_interruptible(1, &running) {
            break;
          }
        }
      }
      MacroMode::Toggle => {
        while running.load(Ordering::SeqCst) {
          if !run_actions_once(&m.actions, &running, &mut held_codes) {
            break;
          }
          if !sleep_interruptible(m.cycle_pause_ms.max(1), &running) {
            break;
          }
        }
      }
      MacroMode::Repeat => {
        for i in 0..m.repeat_count {
          if !running.load(Ordering::SeqCst) {
            break;
          }
          if !run_actions_once(&m.actions, &running, &mut held_codes) {
            break;
          }
          if i + 1 < m.repeat_count && !sleep_interruptible(m.cycle_pause_ms, &running) {
            break;
          }
        }
      }
    }
    for code in held_codes {
      send_input_event(code, false);
    }
    running.store(false, Ordering::SeqCst);
  });
}

pub fn handle_input_event(code: InputCode, is_down: bool) -> bool {
  let Ok(mut guard) = state_lock().lock() else {
    return false;
  };

  let mut matched = false;
  let mut to_spawn: Vec<(CompiledMacro, Arc<AtomicBool>)> = Vec::new();

  for idx in 0..guard.macros.len() {
    if guard.macros[idx].trigger != code {
      continue;
    }
    matched = true;
    let mode = guard.macros[idx].mode.clone();

    if is_down {
      if *guard.held_triggers.get(&idx).unwrap_or(&false) {
        continue;
      }
      guard.held_triggers.insert(idx, true);

      match mode {
        MacroMode::Toggle => {
          if let Some(prev) = guard.active_runs.get(&idx) {
            if prev.load(Ordering::SeqCst) {
              prev.store(false, Ordering::SeqCst);
              guard.active_runs.remove(&idx);
              continue;
            }
          }
          let flag = Arc::new(AtomicBool::new(true));
          guard.active_runs.insert(idx, flag.clone());
          to_spawn.push((guard.macros[idx].clone(), flag));
        }
        MacroMode::Once | MacroMode::Hold | MacroMode::Repeat => {
          if let Some(prev) = guard.active_runs.remove(&idx) {
            prev.store(false, Ordering::SeqCst);
          }
          let flag = Arc::new(AtomicBool::new(true));
          guard.active_runs.insert(idx, flag.clone());
          to_spawn.push((guard.macros[idx].clone(), flag));
        }
      }
    } else {
      guard.held_triggers.insert(idx, false);
      if mode == MacroMode::Hold {
        if let Some(prev) = guard.active_runs.remove(&idx) {
          prev.store(false, Ordering::SeqCst);
        }
      }
    }
  }

  drop(guard);

  for (m, flag) in to_spawn {
    spawn_macro(m, flag);
  }

  matched
}

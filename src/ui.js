import '@fontsource/roboto/400.css';
import '@fontsource/roboto/500.css';
import '@fontsource/roboto/700.css';
import 'material-symbols/rounded.css';
import '@material/web/button/filled-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/iconbutton/icon-button.js';
import '@material/web/labs/segmentedbuttonset/outlined-segmented-button-set.js';
import '@material/web/labs/segmentedbutton/outlined-segmented-button.js';
import '@material/web/switch/switch.js';
import '@material/web/slider/slider.js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { load } from '@tauri-apps/plugin-store';
import './styles.css';

const appWindow = getCurrentWindow();

document.addEventListener('contextmenu', (e) => e.preventDefault());

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, md-filled-button, md-outlined-button, md-icon-button, md-outlined-segmented-button, md-outlined-segmented-button-set, md-switch, md-slider, .preset-card, .custom-macro-card, #macros-list, #macro-status-pill, .color-picker-popover, .custom-mode-menu, .custom-mode-option, [data-no-drag]';

document.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (e.target instanceof Element && e.target.closest(INTERACTIVE_SELECTOR)) {
    return;
  }
  appWindow.startDragging();
});

const pageMain = document.getElementById('page-main');
const pageSettings = document.getElementById('page-settings');
const tabPresets = document.getElementById('tab-presets');
const tabMacros = document.getElementById('tab-macros');
const modeSwitch = document.getElementById('mode-switch');
const btnSettings = document.getElementById('btn-settings');
let activeTab = 'presets';

function setModeSwitchSelection(tabName) {
  const pill = modeSwitch?.querySelector('.floating-dock-pill');
  let activeBtn = null;
  modeSwitch?.querySelectorAll('.floating-dock-btn').forEach((btn) => {
    const isMatch = tabName ? btn.dataset.tab === tabName : false;
    btn.classList.toggle('is-active', isMatch);
    if (isMatch) activeBtn = btn;
  });
  if (pill) {
    if (activeBtn) {
      pill.style.opacity = '1';
      pill.style.width = `${activeBtn.offsetWidth}px`;
      pill.style.transform = `translateX(${activeBtn.offsetLeft - 4}px)`;
    } else {
      pill.style.opacity = '0';
    }
  }
}

btnSettings?.addEventListener('click', () => {
  const isSettingsOpen = !pageSettings.hidden;
  const openSettings = !isSettingsOpen;
  pageSettings.hidden = !openSettings;
  pageMain.hidden = openSettings;
  btnSettings.classList.toggle('is-active', openSettings);
  setModeSwitchSelection(openSettings ? null : activeTab);
  const targetPage = openSettings ? pageSettings : pageMain;
  if (targetPage) {
    targetPage.classList.remove('page-entering');
    void targetPage.offsetWidth;
    targetPage.classList.add('page-entering');
  }
});

modeSwitch?.querySelectorAll('.floating-dock-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const prevTab = activeTab;
    const nextTabName = btn.dataset.tab || 'presets';
    if (prevTab === nextTabName && pageSettings.hidden) return;
    activeTab = nextTabName;
    pageSettings.hidden = true;
    pageMain.hidden = false;
    btnSettings?.classList.remove('is-active');
    setModeSwitchSelection(activeTab);
    closePresetDetail(true);
    const isPresets = activeTab === 'presets';
    const nextTab = isPresets ? tabPresets : tabMacros;
    if (tabPresets) tabPresets.hidden = !isPresets;
    if (tabMacros) tabMacros.hidden = isPresets;
    if (nextTab) {
      nextTab.classList.remove('tab-entering', 'tab-slide-left', 'tab-slide-right');
      void nextTab.offsetWidth;
      if (prevTab !== activeTab) {
        nextTab.classList.add(isPresets ? 'tab-slide-left' : 'tab-slide-right');
      } else {
        nextTab.classList.add('tab-entering');
      }
    }
  });
});

requestAnimationFrame(() => setModeSwitchSelection(activeTab));

if (modeSwitch) {
  const pill = modeSwitch.querySelector('.floating-dock-pill');
  const btns = Array.from(modeSwitch.querySelectorAll('.floating-dock-btn'));
  modeSwitch.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !pill || btns.length < 2) return;
    const startX = e.clientX;
    let moved = false;
    const dockRect = modeSwitch.getBoundingClientRect();
    const minLeft = btns[0].offsetLeft - 4;
    const maxLeft = btns[1].offsetLeft - 4;
    const curLeft = activeTab === 'macros' ? maxLeft : minLeft;

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      if (Math.abs(dx) > 5) moved = true;
      if (!moved) return;
      pill.style.transition = 'none';
      const nextX = Math.max(minLeft, Math.min(maxLeft, curLeft + dx));
      const ratio = (nextX - minLeft) / Math.max(1, maxLeft - minLeft);
      const w = btns[0].offsetWidth + (btns[1].offsetWidth - btns[0].offsetWidth) * ratio;
      pill.style.width = `${w}px`;
      pill.style.transform = `translateX(${nextX}px)`;
      pill.style.opacity = '1';
    };

    const onUp = (ev) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      pill.style.transition = '';
      if (!moved) return;
      const dx = ev.clientX - startX;
      const nextX = Math.max(minLeft, Math.min(maxLeft, curLeft + dx));
      const targetBtn = nextX - minLeft > (maxLeft - minLeft) / 2 ? btns[1] : btns[0];
      targetBtn.click();
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

document.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  const sw = e.target instanceof Element ? e.target.closest('md-switch') : null;
  if (!sw || sw.disabled) return;
  const startX = e.clientX;
  let swiped = false;

  const onMove = (ev) => {
    const dx = ev.clientX - startX;
    if (Math.abs(dx) > 10) {
      swiped = true;
      const wantSelected = dx > 0;
      if (sw.selected !== wantSelected) {
        sw.selected = wantSelected;
        sw.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  };

  const onUp = () => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    if (swiped) {
      const blockClick = (ce) => {
        ce.preventDefault();
        ce.stopPropagation();
      };
      sw.addEventListener('click', blockClick, { capture: true, once: true });
      setTimeout(() => sw.removeEventListener('click', blockClick, { capture: true }), 50);
    }
  };

  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
});

document.getElementById('btn-minimize')?.addEventListener('click', () => {
  appWindow.minimize();
});

document.getElementById('btn-close')?.addEventListener('click', () => {
  appWindow.close();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.querySelector('.confirm-overlay')) return;
  if (expandedCard) {
    closePresetDetail();
  } else if (pageSettings && !pageSettings.hidden) {
    btnSettings?.click();
  }
});

document.getElementById('btn-test')?.addEventListener('click', () => {
  console.log('Material Web works!');
});

const themeSwitch = document.getElementById('theme-switch');
const accentSwatches = document.querySelectorAll('#accent-swatches button.swatch');
const accentPicker = document.getElementById('accent-picker');
const accentCustomSwatch = document.getElementById('accent-custom-swatch');

let currentTheme = localStorage.getItem('lmacro-theme') || 'light';
let currentAccent = localStorage.getItem('lmacro-accent') || '#6750a4';
let isInitialized = false;

function hexToHsl(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
  };
}

function applyMd3Tokens(theme, hex) {
  const { h, s } = hexToHsl(hex);
  const isMono = s < 6;
  const sat = isMono ? 0 : s;
  const neutralSat = isMono ? 0 : Math.min(Math.round(sat * 0.16), 16);
  const root = document.documentElement.style;

  if (theme === 'dark') {
    const darkSat = isMono ? 0 : Math.min(Math.round(sat * 0.75), 58);
    const secSat = isMono ? 0 : Math.min(Math.round(sat * 0.5), 42);
    root.setProperty('--md-sys-color-primary', `hsl(${h}, ${darkSat}%, ${isMono ? 86 : 72}%)`);
    root.setProperty('--md-sys-color-on-primary', `hsl(${h}, ${darkSat}%, 20%)`);
    root.setProperty('--md-sys-color-primary-container', `hsl(${h}, ${secSat}%, 32%)`);
    root.setProperty('--md-sys-color-on-primary-container', `hsl(${h}, ${darkSat}%, 88%)`);
    root.setProperty('--md-sys-color-secondary', `hsl(${h}, ${secSat}%, 70%)`);
    root.setProperty('--md-focus-ring-color', `hsl(${h}, ${darkSat}%, ${isMono ? 86 : 72}%)`);
    root.setProperty('--md-sys-color-secondary-container', `hsl(${h}, ${secSat}%, 28%)`);
    root.setProperty('--md-sys-color-on-secondary-container', `hsl(${h}, ${darkSat}%, 90%)`);
    root.setProperty('--md-sys-color-surface', `hsl(${h}, ${neutralSat}%, 8%)`);
    root.setProperty('--md-sys-color-surface-container', `hsl(${h}, ${neutralSat}%, 13%)`);
    root.setProperty('--md-sys-color-surface-container-high', `hsl(${h}, ${neutralSat}%, 17%)`);
    root.setProperty('--md-sys-color-surface-container-highest', `hsl(${h}, ${neutralSat}%, 22%)`);
    root.setProperty('--md-sys-color-on-surface-variant', `hsl(${h}, ${neutralSat}%, 72%)`);
    root.setProperty('--md-sys-color-outline', `hsl(${h}, ${neutralSat}%, 58%)`);
    root.setProperty('--md-sys-color-outline-variant', `hsl(${h}, ${neutralSat}%, 30%)`);
  } else {
    const lightSat = isMono ? 0 : Math.min(Math.round(sat * 0.72), 62);
    const secSat = isMono ? 0 : Math.min(Math.round(sat * 0.55), 48);
    root.setProperty('--md-sys-color-primary', `hsl(${h}, ${lightSat}%, ${isMono ? 18 : 40}%)`);
    root.setProperty('--md-sys-color-on-primary', '#ffffff');
    root.setProperty('--md-sys-color-primary-container', `hsl(${h}, ${secSat}%, 90%)`);
    root.setProperty('--md-sys-color-on-primary-container', `hsl(${h}, ${lightSat}%, 15%)`);
    root.setProperty('--md-sys-color-secondary', `hsl(${h}, ${secSat}%, 40%)`);
    root.setProperty('--md-focus-ring-color', `hsl(${h}, ${lightSat}%, ${isMono ? 18 : 40}%)`);
    root.setProperty('--md-sys-color-secondary-container', `hsl(${h}, ${secSat}%, 90%)`);
    root.setProperty('--md-sys-color-on-secondary-container', `hsl(${h}, ${lightSat}%, 18%)`);
    root.setProperty('--md-sys-color-surface', `hsl(${h}, ${neutralSat}%, 98%)`);
    root.setProperty('--md-sys-color-surface-container', `hsl(${h}, ${neutralSat}%, 94%)`);
    root.setProperty('--md-sys-color-surface-container-high', `hsl(${h}, ${neutralSat}%, 90%)`);
    root.setProperty('--md-sys-color-surface-container-highest', `hsl(${h}, ${neutralSat}%, 86%)`);
    root.setProperty('--md-sys-color-on-surface-variant', `hsl(${h}, ${neutralSat}%, 34%)`);
    root.setProperty('--md-sys-color-outline', `hsl(${h}, ${neutralSat}%, 46%)`);
    root.setProperty('--md-sys-color-outline-variant', `hsl(${h}, ${neutralSat}%, 78%)`);
  }
}

function applyTheme(theme) {
  currentTheme = theme;
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('lmacro-theme', theme);
  themeSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
    btn.selected = btn.dataset.theme === theme;
  });
  applyMd3Tokens(currentTheme, currentAccent);
  if (isInitialized) syncEditMacro();
}

function applyAccent(color) {
  currentAccent = color;
  localStorage.setItem('lmacro-accent', color);
  if (accentPicker) accentPicker.value = color;
  let matchedPreset = false;
  accentSwatches.forEach((btn) => {
    const isMatch = btn.dataset.color?.toLowerCase() === color.toLowerCase();
    if (isMatch) matchedPreset = true;
    btn.classList.toggle('active', isMatch);
  });
  if (accentCustomSwatch) {
    accentCustomSwatch.classList.toggle('active', !matchedPreset);
    if (!matchedPreset) {
      accentCustomSwatch.style.setProperty('--swatch', color);
    }
  }
  applyMd3Tokens(currentTheme, currentAccent);
  if (isInitialized) syncEditMacro();
}

applyTheme(currentTheme);

themeSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.theme) {
      applyTheme(btn.dataset.theme);
    }
  });
});

accentSwatches.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.color) applyAccent(btn.dataset.color);
  });
});

let activeColorPicker = null;

function hsvToHex(h, s, v) {
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0, g = 0, b = 0;
  if (h < 60) { r = c; g = x; }
  else if (h < 120) { r = x; g = c; }
  else if (h < 180) { g = c; b = x; }
  else if (h < 240) { g = x; b = c; }
  else if (h < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToHsv(hex) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

function openCustomColorPicker(anchor) {
  if (activeColorPicker) {
    activeColorPicker.remove();
    activeColorPicker = null;
    return;
  }
  let { h, s, v } = hexToHsv(currentAccent.startsWith('#') && currentAccent.length === 7 ? currentAccent : '#6750a4');

  const pop = document.createElement('div');
  pop.className = 'color-picker-popover';
  pop.innerHTML = `
    <div class="cp-sv-box">
      <div class="cp-sv-thumb"></div>
    </div>
    <div class="cp-hue-bar">
      <div class="cp-hue-thumb"></div>
    </div>
    <div class="cp-footer">
      <div class="cp-preview"></div>
      <input class="cp-hex-input" type="text" maxlength="7" />
    </div>
  `;

  const rect = anchor.getBoundingClientRect();
  pop.style.top = `${Math.min(window.innerHeight - 260, rect.bottom + 10)}px`;
  pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 260, rect.right - 248))}px`;

  const svBox = pop.querySelector('.cp-sv-box');
  const svThumb = pop.querySelector('.cp-sv-thumb');
  const hueBar = pop.querySelector('.cp-hue-bar');
  const hueThumb = pop.querySelector('.cp-hue-thumb');
  const preview = pop.querySelector('.cp-preview');
  const hexInput = pop.querySelector('.cp-hex-input');

  const syncUI = (updateHex = true) => {
    const hex = hsvToHex(h, s, v);
    svBox.style.background = `linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent), hsl(${Math.round(h)}, 100%, 50%)`;
    svThumb.style.left = `${s * 100}%`;
    svThumb.style.top = `${(1 - v) * 100}%`;
    hueThumb.style.left = `${(h / 360) * 100}%`;
    preview.style.backgroundColor = hex;
    if (updateHex) hexInput.value = hex;
    if (accentPicker) accentPicker.value = hex;
    localStorage.setItem('lmacro-custom-accent', hex);
    if (accentCustomSwatch) accentCustomSwatch.style.setProperty('--swatch', hex);
    applyAccent(hex);
  };

  const bindDrag = (el, onDrag) => {
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const move = (ev) => {
        const r = el.getBoundingClientRect();
        const x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
        const y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
        onDrag(x, y);
      };
      move(e);
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  };

  bindDrag(svBox, (x, y) => {
    s = x;
    v = 1 - y;
    syncUI();
  });

  bindDrag(hueBar, (x) => {
    h = x * 360;
    syncUI();
  });

  hexInput.addEventListener('input', () => {
    const val = hexInput.value.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(val)) {
      ({ h, s, v } = hexToHsv(val));
      syncUI(false);
    }
  });

  const onDocClick = (e) => {
    if (!pop.contains(e.target) && !anchor.contains(e.target)) {
      pop.remove();
      activeColorPicker = null;
      document.removeEventListener('mousedown', onDocClick);
    }
  };
  setTimeout(() => document.addEventListener('mousedown', onDocClick), 0);

  document.body.appendChild(pop);
  activeColorPicker = pop;
  syncUI();
}

const savedCustomAccent = localStorage.getItem('lmacro-custom-accent') || '#6750a4';
if (accentCustomSwatch) accentCustomSwatch.style.setProperty('--swatch', savedCustomAccent);
if (accentPicker) accentPicker.value = savedCustomAccent;

accentCustomSwatch?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!accentCustomSwatch.classList.contains('active')) {
    const saved = localStorage.getItem('lmacro-custom-accent') || accentPicker?.value || '#6750a4';
    applyAccent(saved);
    accentCustomSwatch.classList.add('active');
  } else {
    openCustomColorPicker(accentCustomSwatch);
  }
});

const editCard = document.querySelector('.preset-card');
const editSwitch = editCard?.querySelector('md-switch');
const editSelectBtn = document.querySelector('.bind-btn[data-bind="edit-select"]');
const editKeyBtn = document.querySelector('.bind-btn[data-bind="edit-key"]');
const toggleHotkeyBtn = document.querySelector('.bind-btn[data-bind="toggle-hotkey"]');
const macroStatusPill = document.getElementById('macro-status-pill');
const macroStatusKey = document.getElementById('macro-status-key');
const macroToast = document.getElementById('macro-toast');
const macroToastText = document.getElementById('macro-toast-text');
const notificationsSwitch = document.getElementById('notifications-switch');
const overlayPosSwitch = document.getElementById('overlay-pos-switch');
const overlayAnimSwitch = document.getElementById('overlay-anim-switch');

let notificationsEnabled = localStorage.getItem('lmacro-notifications') !== '0';
let overlayPosition = localStorage.getItem('lmacro-overlay-pos') || 'bottom';
let overlayAnim = localStorage.getItem('lmacro-overlay-anim') || 'morph';
let toastTimer = null;

function applyOverlayPosUI(pos) {
  overlayPosition = pos;
  localStorage.setItem('lmacro-overlay-pos', pos);
  overlayPosSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
    btn.selected = btn.dataset.pos === pos;
  });
}

function applyOverlayAnimUI(anim) {
  overlayAnim = anim;
  localStorage.setItem('lmacro-overlay-anim', anim);
  overlayAnimSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
    btn.selected = btn.dataset.anim === anim;
  });
}

applyOverlayPosUI(overlayPosition);
applyOverlayAnimUI(overlayAnim);

overlayPosSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.pos) {
      applyOverlayPosUI(btn.dataset.pos);
      syncEditMacro();
    }
  });
});

overlayAnimSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.anim) {
      applyOverlayAnimUI(btn.dataset.anim);
      syncEditMacro();
    }
  });
});

if (notificationsSwitch) {
  notificationsSwitch.selected = notificationsEnabled;
  notificationsSwitch.addEventListener('change', () => {
    notificationsEnabled = notificationsSwitch.selected;
    localStorage.setItem('lmacro-notifications', notificationsEnabled ? '1' : '0');
    syncEditMacro();
  });
}

function showMacroToast(active) {
  if (!notificationsEnabled) return;
  invoke('trigger_overlay_toast', { active }).catch(() => {
    if (!macroToast) return;
    macroToast.classList.toggle('is-active', active);
    if (macroToastText) {
      macroToastText.textContent = active ? 'Макросы включены' : 'Макросы выключены';
    }
    macroToast.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      macroToast.classList.remove('is-visible');
    }, 1800);
  });
}

let masterEnabled = localStorage.getItem('lmacro-master-enabled') !== '0';

const langSwitch = document.getElementById('lang-switch');
const sysLang = (navigator.language || 'en').toLowerCase().startsWith('ru') ? 'ru' : 'en';
let currentLang = localStorage.getItem('lmacro-lang') || sysLang;

const I18N = {
  ru: {
    'settings-appearance': 'Внешний вид',
    'settings-lang': 'Язык',
    'settings-lang-desc': 'Язык интерфейса приложения',
    'settings-theme': 'Тема',
    'settings-theme-desc': 'Светлая или тёмная тема оформления',
    'settings-accent': 'Акцентный цвет',
    'settings-accent-desc': 'Основной цвет кнопок и активных элементов',
    'settings-anim': 'Анимация текста',
    'settings-anim-desc': 'Эффект смены текста в уведомлении',
    'settings-controls': 'Управление',
    'settings-toggle': 'Активация / деактивация',
    'settings-toggle-desc': 'Глобальная кнопка переключения макроса',
    'settings-notify': 'Уведомления',
    'settings-notify-desc': 'Показывать оверлей при вкл/выкл макросов',
    'settings-pos': 'Позиция оверлея',
    'settings-pos-desc': 'Расположение уведомления на экране',
    soon: 'Скоро',
    'soon-desc': 'В разработке',
    'preset-2-title': 'Пресет 2',
    'preset-3-title': 'Пресет 3',
    'preset-4-title': 'Пресет 4',
    'preset-5-title': 'Пресет 5',
    'preset-6-title': 'Пресет 6',
    'macros-title': 'Мои макросы',
    'macros-subtitle': 'Создавайте и настраивайте собственные бинды',
    'macros-add': 'Создать макрос',
    'macros-empty-title': 'Пока нет макросов',
    'macros-empty-desc': 'Нажмите «Создать макрос», чтобы добавить первый',
    'tab-presets': 'Пресеты',
    'tab-macros': 'Мои макросы',
    'preset-edit-desc': 'Зажали редакт, ведёте мышью, отпустили - готово.',
    'settings-about': 'О приложении',
    'settings-repo': 'Репозиторий GitHub',
    'settings-open': 'Открыть',
    'settings-bug': 'Сообщить об ошибке / предложить идею',
    'settings-bug-desc': 'Открыть страницу Issues на GitHub',
    'settings-bug-btn': 'Багрепорт',
    'settings-devtools-desc': 'Открыть консоль разработчика',
    'settings-game-filter': 'Только в игре',
    'settings-game-filter-desc': 'Автоотключение макросов вне выбранного приложения',
    'settings-game-app': 'Приложение',
    'settings-game-app-desc': 'Игры, в которых активны макросы',
    'settings-cal-step': 'Калибровка мыши',
    'settings-cal-step-desc': 'Настроить чувствительность под сетку редакта',
    'settings-cal-btn': 'Настроить',
    'edit-select-title': 'Выделение',
    'edit-select-desc': 'Кнопка выделения постройки',
    'edit-key-title': 'Редактирование',
    'edit-key-desc': 'Клавиша входа в редактирование',
    'edit-delay-title': 'Задержка',
    'edit-delay-desc': 'Пауза перед подтверждением',
    ms: 'мс',
  },
  en: {
    'settings-appearance': 'Appearance',
    'settings-lang': 'Language',
    'settings-lang-desc': 'Application interface language',
    'settings-theme': 'Theme',
    'settings-theme-desc': 'Light or dark color scheme',
    'settings-accent': 'Accent color',
    'settings-accent-desc': 'Primary color for buttons and active controls',
    'settings-anim': 'Text animation',
    'settings-anim-desc': 'Text transition effect in notification',
    'settings-controls': 'Controls',
    'settings-toggle': 'Toggle hotkey',
    'settings-toggle-desc': 'Global key to pause or resume macros',
    'settings-notify': 'Notifications',
    'settings-notify-desc': 'Show overlay when toggling macros',
    'settings-pos': 'Overlay position',
    'settings-pos-desc': 'Screen position for the notification',
    'settings-about': 'About',
    'settings-repo': 'GitHub Repository',
    'settings-open': 'Open',
    'settings-bug': 'Report a bug / suggest an idea',
    'settings-bug-desc': 'Open GitHub Issues page',
    'settings-bug-btn': 'Bug report',
    'settings-devtools-desc': 'Open developer console',
    'settings-game-filter': 'Only in game',
    'settings-game-filter-desc': 'Auto-disable macros outside selected apps',
    'settings-game-app': 'Application',
    'settings-game-app-desc': 'Games where macros stay active',
    'settings-cal-step': 'Mouse calibration',
    'settings-cal-step-desc': 'Adjust sensitivity for edit grid',
    'settings-cal-btn': 'Calibrate',
    soon: 'Soon',
    'soon-desc': 'In development',
    'preset-2-title': 'Preset 2',
    'preset-3-title': 'Preset 3',
    'preset-4-title': 'Preset 4',
    'preset-5-title': 'Preset 5',
    'preset-6-title': 'Preset 6',
    'macros-title': 'My macros',
    'macros-subtitle': 'Create and customize your own keybinds',
    'macros-add': 'New macro',
    'macros-empty-title': 'No macros yet',
    'macros-empty-desc': 'Click "New macro" to add your first one',
    'tab-presets': 'Presets',
    'tab-macros': 'My macros',
    'preset-edit-desc': 'Hold edit, drag mouse, release - done.',
    'edit-select-title': 'Select',
    'edit-select-desc': 'Building select key',
    'edit-key-title': 'Edit',
    'edit-key-desc': 'Key to enter edit mode',
    'edit-delay-title': 'Delay',
    'edit-delay-desc': 'Pause before confirm',
    ms: 'ms',
  },
};

function applyLanguage(lang) {
  currentLang = lang;
  localStorage.setItem('lmacro-lang', lang);
  document.documentElement.lang = lang;
  langSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
    btn.selected = btn.dataset.lang === lang;
  });

  const dict = I18N[lang] || I18N.ru;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (key && dict[key]) el.textContent = dict[key];
  });

  const isEn = lang === 'en';
  document.querySelectorAll('.bind-btn:not(.custom-mode-btn):not(.custom-scroll-dir)').forEach((btn) => {
    const val = btn.textContent?.trim();
    if (val) btn.textContent = formatKeyLabel(val, isEn);
  });
  if (typeof setModeSwitchSelection === 'function') {
    setModeSwitchSelection(pageSettings?.hidden ? activeTab : null);
  }
  if (typeof renderCustomMacros === 'function') {
    try {
      renderCustomMacros();
    } catch {}
  }
  if (typeof renderGameFilterMenu === 'function') {
    try {
      renderGameFilterMenu();
    } catch {}
  }
  const themeBtns = themeSwitch?.querySelectorAll('md-outlined-segmented-button');
  if (themeBtns && themeBtns.length >= 2) {
    themeBtns[0].label = isEn ? 'Light' : 'Светлая';
    themeBtns[1].label = isEn ? 'Dark' : 'Тёмная';
  }
  const posBtns = overlayPosSwitch?.querySelectorAll('md-outlined-segmented-button');
  if (posBtns && posBtns.length >= 2) {
    posBtns[0].label = isEn ? 'Top' : 'Сверху';
    posBtns[1].label = isEn ? 'Bottom' : 'Снизу';
  }
  const animBtns = overlayAnimSwitch?.querySelectorAll('md-outlined-segmented-button');
  if (animBtns && animBtns.length >= 3) {
    animBtns[0].label = isEn ? 'Blur' : 'Блюр';
    animBtns[1].label = isEn ? 'Scale' : 'Масштаб';
    animBtns[2].label = isEn ? 'None' : 'Нет';
  }

  document.querySelectorAll('.preset-card md-switch').forEach((sw) => {
    const status = sw.closest('.preset-card-footer')?.querySelector('.preset-card-status');
    if (status) {
      status.textContent = sw.selected ? (isEn ? 'Enabled' : 'Включено') : isEn ? 'Disabled' : 'Выключено';
    }
  });
  if (isInitialized) syncEditMacro();
}

langSwitch?.querySelectorAll('md-outlined-segmented-button').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.lang) applyLanguage(btn.dataset.lang);
  });
});

function applyMasterEnabledUI(active) {
  masterEnabled = active;
  localStorage.setItem('lmacro-master-enabled', active ? '1' : '0');
  tabPresets?.classList.toggle('is-master-paused', !active);
  macroStatusPill?.classList.toggle('is-active', active);
}

function applyEditEnabledUI(enabled) {
  if (!editSwitch) return;
  editSwitch.selected = enabled;
  localStorage.setItem('lmacro-edit-enabled', enabled ? '1' : '0');
  const status = editSwitch.closest('.preset-card-footer')?.querySelector('.preset-card-status');
  if (status) {
    status.textContent = enabled
      ? currentLang === 'en'
        ? 'Enabled'
        : 'Включено'
      : currentLang === 'en'
        ? 'Disabled'
        : 'Выключено';
  }
}

applyMasterEnabledUI(masterEnabled);
if (editSwitch && localStorage.getItem('lmacro-edit-enabled') === '1') {
  applyEditEnabledUI(true);
}

listen('master-macro-toggled', (event) => {
  const active = Boolean(event.payload);
  applyMasterEnabledUI(active);
});

macroStatusPill?.addEventListener('click', () => {
  const next = !masterEnabled;
  applyMasterEnabledUI(next);
  syncEditMacro();
  showMacroToast(next);
});

function syncEditMacro() {
  const enabled = Boolean(editSwitch?.selected);
  localStorage.setItem('lmacro-edit-enabled', enabled ? '1' : '0');
  const selectKey = editSelectBtn?.textContent?.trim() || 'ЛКМ';
  const editKey = editKeyBtn?.textContent?.trim() || 'G';
  const toggleKey = toggleHotkeyBtn?.textContent?.trim() || 'F8';
  const delayMs = Number(delayInput?.value || 10);
  if (macroStatusKey) macroStatusKey.textContent = toggleKey;
  invoke('update_edit_config', {
    masterEnabled,
    enabled,
    selectKey,
    editKey,
    toggleKey,
    delayMs,
    notificationsEnabled,
    overlayPosition,
    overlayAnim,
    lang: currentLang,
    theme: currentTheme,
    accent: currentAccent,
  }).catch((err) => {
    console.error('Failed to sync edit macro config:', err);
  });
}

document.querySelectorAll('.preset-card md-switch').forEach((sw) => {
  sw.addEventListener('change', () => {
    const status = sw.closest('.preset-card-footer')?.querySelector('.preset-card-status');
    if (status) {
      status.textContent = sw.selected ? 'Включено' : 'Выключено';
    }
    if (sw === editSwitch) {
      syncEditMacro();
    }
  });
});

let expandedCard = null;
let expandedGrid = null;
let cardPlaceholder = null;

function closePresetDetail(instant = false) {
  if (!expandedCard) return;
  const card = expandedCard;
  const grid = expandedGrid;
  const placeholder = cardPlaceholder;
  expandedCard = null;
  expandedGrid = null;
  cardPlaceholder = null;

  if (instant || !placeholder) {
    card.classList.remove('is-expanded', 'is-content-open');
    grid?.classList.remove('has-expanded');
    tabMacros?.classList.remove('macros-tab--expanded');
    card.style.cssText = '';
    placeholder?.remove();
    return;
  }

  card.classList.remove('is-content-open');
  const toRect = placeholder.getBoundingClientRect();
  card.style.transition =
    'left 0.28s cubic-bezier(0.2, 0, 0, 1), top 0.28s cubic-bezier(0.2, 0, 0, 1), width 0.28s cubic-bezier(0.2, 0, 0, 1), height 0.28s cubic-bezier(0.2, 0, 0, 1)';
  card.style.left = `${toRect.left}px`;
  card.style.top = `${toRect.top}px`;
  card.style.width = `${toRect.width}px`;
  card.style.height = `${toRect.height}px`;
  grid?.classList.remove('has-expanded');
  tabMacros?.classList.remove('macros-tab--expanded');

  const onEnd = (e) => {
    if (e.target !== card || e.propertyName !== 'width') return;
    card.removeEventListener('transitionend', onEnd);
    card.classList.remove('is-expanded');
    card.style.cssText = '';
    placeholder.remove();
  };
  card.addEventListener('transitionend', onEnd);
}

function openPresetDetail(card, grid = tabPresets) {
  if (expandedCard || !pageMain || !grid) return;
  expandedCard = card;
  expandedGrid = grid;
  if (grid === macrosList) tabMacros?.classList.add('macros-tab--expanded');

  card.style.transition = 'none';
  card.style.transform = '';
  const fromRect = card.getBoundingClientRect();
  const targetRect = (grid === macrosList && tabMacros ? tabMacros : grid).getBoundingClientRect();

  cardPlaceholder = document.createElement('div');
  cardPlaceholder.className = 'preset-card-placeholder';
  card.parentNode?.insertBefore(cardPlaceholder, card);

  card.classList.add('is-expanded');
  card.style.left = `${fromRect.left}px`;
  card.style.top = `${fromRect.top}px`;
  card.style.width = `${fromRect.width}px`;
  card.style.height = `${fromRect.height}px`;

  // Force layout before starting transition
  card.getBoundingClientRect();

  grid.classList.add('has-expanded');
  card.classList.add('is-content-open');
  card.style.transition =
    'left 0.3s cubic-bezier(0.2, 0, 0, 1), top 0.3s cubic-bezier(0.2, 0, 0, 1), width 0.3s cubic-bezier(0.2, 0, 0, 1), height 0.3s cubic-bezier(0.2, 0, 0, 1)';
  card.style.left = `${targetRect.left}px`;
  card.style.top = `${targetRect.top}px`;
  card.style.width = `${targetRect.width}px`;
  card.style.height = `${targetRect.height}px`;
}

function attachCardInteractions(card, grid) {
  card.querySelector('.btn-preset-back')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closePresetDetail(false);
  });

  card.addEventListener('click', (e) => {
    if (card.classList.contains('is-expanded') || card.classList.contains('preset-card--soon')) return;
    if (e.target instanceof Element && e.target.closest('.preset-card-footer, .btn-del-macro')) {
      return;
    }
    openPresetDetail(card, grid);
  });

  card.addEventListener('mousemove', (e) => {
    if (card.classList.contains('is-expanded') || card.classList.contains('preset-card--soon')) return;
    const rect = card.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    const rotateX = (-y * 3).toFixed(2);
    const rotateY = (x * 3).toFixed(2);
    card.style.transition = 'transform 0.08s ease-out';
    card.style.transform = `perspective(1200px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) scale(1.015)`;
  });

  card.addEventListener('mouseleave', () => {
    if (card.classList.contains('is-expanded') || card.classList.contains('preset-card--soon')) return;
    card.style.transition = 'transform 0.28s cubic-bezier(0.2, 0, 0, 1)';
    card.style.transform = '';
  });
}

document.querySelectorAll('.preset-card').forEach((card) => {
  attachCardInteractions(card, tabPresets);
});

const delaySlider = document.getElementById('edit-delay-slider');
const delayInput = document.getElementById('edit-delay-input');

function setDelay(val, fromInput = false) {
  const num = Math.max(0, Math.min(9999, Math.round(Number(val) || 0)));
  if (delaySlider) delaySlider.value = Math.min(100, num);
  if (delayInput && !fromInput) delayInput.value = String(num);
  localStorage.setItem('lmacro-edit-delay', String(num));
  syncEditMacro();
}

const savedDelay = localStorage.getItem('lmacro-edit-delay');
setDelay(savedDelay !== null ? savedDelay : 10);

delaySlider?.addEventListener('input', () => {
  setDelay(delaySlider.value);
});

delayInput?.addEventListener('input', () => {
  if (delayInput.value === '') return;
  setDelay(delayInput.value, true);
});

delayInput?.addEventListener('blur', () => {
  setDelay(delayInput.value);
});

const MOUSE_LABELS = {
  0: 'ЛКМ',
  1: 'СКМ',
  2: 'ПКМ',
  3: 'Mouse4',
  4: 'Mouse5',
};

let listeningBtn = null;

function stopListening() {
  if (!listeningBtn) return;
  const key = listeningBtn.dataset.bind;
  listeningBtn.textContent = localStorage.getItem(`lmacro-bind-${key}`) || listeningBtn.dataset.prevLabel || 'Не задано';
  listeningBtn.classList.remove('is-listening');
  listeningBtn = null;
}

function saveBind(btn, label) {
  const key = btn.dataset.bind;
  localStorage.setItem(`lmacro-bind-${key}`, label);
  btn.textContent = label;
  btn.classList.remove('is-listening');
  listeningBtn = null;
  syncEditMacro();
}

function setupBindButton(btn) {
  const key = btn.dataset.bind;
  const saved = localStorage.getItem(`lmacro-bind-${key}`);
  if (saved) btn.textContent = saved;

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (listeningBtn === btn) {
      stopListening();
      return;
    }
    stopListening();
    listeningBtn = btn;
    btn.dataset.prevLabel = btn.textContent;
    btn.textContent = '...';
    btn.classList.add('is-listening');
  });
}

document.querySelectorAll('.bind-btn').forEach(setupBindButton);

function formatKeyCode(e) {
  if (e.code.startsWith('Key')) return e.code.slice(3);
  if (e.code.startsWith('Digit')) return e.code.slice(5);
  if (e.code === 'Space') return 'Space';
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') return 'Shift';
  if (e.code === 'ControlLeft' || e.code === 'ControlRight') return 'Ctrl';
  if (e.code === 'AltLeft' || e.code === 'AltRight') return 'Alt';
  if (/^F\d{1,2}$/.test(e.code)) return e.code;
  const map = {
    Tab: 'Tab',
    Enter: 'Enter',
    CapsLock: 'CapsLock',
    Backspace: 'Backspace',
    Backquote: '`',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Backslash: '\\',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
  };
  return map[e.code] || e.code;
}

window.addEventListener(
  'keydown',
  (e) => {
    if (e.code === 'F10') {
      e.preventDefault();
    }
    if (!listeningBtn) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape' || e.code === 'Escape') {
      stopListening();
      return;
    }
    saveBind(listeningBtn, formatKeyCode(e));
  },
  true,
);

window.addEventListener(
  'mousedown',
  (e) => {
    if (!listeningBtn) return;
    if (e.target instanceof Element && e.target.closest('.bind-btn') === listeningBtn) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const label = MOUSE_LABELS[e.button] || `Mouse${e.button + 1}`;
    saveBind(listeningBtn, label);
  },
  true,
);

applyLanguage(currentLang);

const btnAddMacro = document.getElementById('btn-add-macro');
const macrosList = document.getElementById('macros-list');
const macrosEmptyState = document.getElementById('macros-empty-state');
let customMacros = JSON.parse(localStorage.getItem('lmacro-custom-macros') || '[]');

function formatKeyLabel(key) {
  if (!key || key === 'ЛКМ') return 'LMB';
  if (key === 'ПКМ') return 'RMB';
  if (key === 'СКМ') return 'MMB';
  return key;
}

let appStore = null;

function syncCustomMacrosToBackend() {
  localStorage.setItem('lmacro-custom-macros', JSON.stringify(customMacros));
  appStore?.set('customMacros', customMacros).catch(() => {});
  invoke('update_custom_macros', { macros: customMacros }).catch((e) => console.error('update_custom_macros:', e));
}

function showDeleteConfirm(macroName) {
  return new Promise((resolve) => {
    const isEn = currentLang === 'en';
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-dialog" role="dialog" aria-modal="true">
        <div class="confirm-title">${isEn ? 'Delete macro?' : 'Удалить макрос?'}</div>
        <div class="confirm-desc">${
          isEn
            ? `Are you sure you want to delete "${macroName}"?`
            : `Вы уверены, что хотите удалить «${macroName}»?`
        }</div>
        <div class="confirm-actions">
          <button type="button" class="confirm-btn confirm-btn-cancel">${isEn ? 'Cancel' : 'Отмена'}</button>
          <button type="button" class="confirm-btn confirm-btn-delete">${isEn ? 'Delete' : 'Удалить'}</button>
        </div>
      </div>
    `;

    const close = (result) => {
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 160);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };

    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter') {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener('keydown', onKey);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });
    overlay.querySelector('.confirm-btn-cancel')?.addEventListener('click', () => close(false));
    overlay.querySelector('.confirm-btn-delete')?.addEventListener('click', () => close(true));

    document.body.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('is-open'));
  });
}

function encodeMacroCode(macro) {
  const payload = {
    name: macro.name,
    desc: macro.desc || '',
    trigger: macro.trigger || 'F',
    mode: macro.mode || 'once',
    repeatCount: macro.repeatCount ?? 3,
    cyclePause: macro.cyclePause ?? 0,
    actions: Array.isArray(macro.actions) ? macro.actions : [],
  };
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return 'FMACRO1:' + btoa(bin);
}

function decodeMacroCode(raw) {
  const trimmed = (raw || '').trim();
  const base64 = trimmed.startsWith('FMACRO1:') ? trimmed.slice(8) : trimmed;
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const obj = JSON.parse(new TextDecoder().decode(bytes));
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.actions)) {
    throw new Error('Invalid macro');
  }
  return {
    name: String(obj.name || 'Macro'),
    desc: obj.desc ? String(obj.desc) : '',
    enabled: false,
    trigger: String(obj.trigger || 'F'),
    mode: ['once', 'hold', 'toggle', 'repeat'].includes(obj.mode) ? obj.mode : 'once',
    repeatCount: Math.max(1, Math.min(999, Number(obj.repeatCount) || 3)),
    cyclePause: Math.max(0, Math.min(9999, Number(obj.cyclePause) || 0)),
    actions: obj.actions,
  };
}

function showPasteMacroDialog() {
  return new Promise((resolve) => {
    const isEn = currentLang === 'en';
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-dialog" role="dialog" aria-modal="true">
        <div class="confirm-title">${isEn ? 'Paste macro' : 'Вставить макрос'}</div>
        <div class="confirm-desc">${isEn ? 'Paste the exported macro code below' : 'Вставьте скопированный код макроса'}</div>
        <input type="text" class="paste-code-input" placeholder="FMACRO1:..." />
        <div class="paste-code-error" hidden>${isEn ? 'Invalid macro code' : 'Неверный код макроса'}</div>
        <div class="confirm-actions">
          <button type="button" class="confirm-btn confirm-btn-cancel">${isEn ? 'Cancel' : 'Отмена'}</button>
          <button type="button" class="confirm-btn confirm-btn-primary">${isEn ? 'Import' : 'Вставить'}</button>
        </div>
      </div>
    `;

    const input = overlay.querySelector('.paste-code-input');
    const errEl = overlay.querySelector('.paste-code-error');

    const close = (result) => {
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 160);
      document.removeEventListener('keydown', onKey);
      resolve(result);
    };

    const submit = () => {
      try {
        const parsed = decodeMacroCode(input?.value || '');
        close(parsed);
      } catch {
        if (errEl) errEl.hidden = false;
      }
    };

    const onKey = (e) => {
      if (e.key === 'Escape') close(null);
      if (e.key === 'Enter') submit();
    };
    document.addEventListener('keydown', onKey);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(null);
    });
    overlay.querySelector('.add-game-browse')?.addEventListener('click', async () => {
      const picked = await invoke('pick_exe_file').catch(() => null);
      if (!picked) return;
      if (exeIn) exeIn.value = picked;
      if (nameIn && !nameIn.value.trim()) nameIn.value = picked.replace(/\.exe$/i, '');
    });
    overlay.querySelector('.confirm-btn-cancel:not(.add-game-browse)')?.addEventListener('click', () => close(null));
    overlay.querySelector('.add-game-submit')?.addEventListener('click', submit);

    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.classList.add('is-open');
      input?.focus();
    });
  });
}

function renderCustomMacros() {
  if (!macrosList || !macrosEmptyState) return;
  macrosList.querySelectorAll('.custom-macro-card, .add-macro-card').forEach((el) => el.remove());
  macrosEmptyState.hidden = true;
  const isEn = currentLang === 'en';

  customMacros.forEach((m, idx) => {
    const bindTrigger = m.trigger || '';
    const mode = m.mode || 'once';
    const repeatCount = m.repeatCount ?? 3;
    const cyclePause = m.cyclePause ?? 0;
    const descText = m.desc?.trim() || (isEn ? 'Custom macro' : 'Пользовательский макрос');
    const card = document.createElement('article');
    card.className = 'custom-macro-card';
    card.innerHTML = `
      <div class="preset-card-top">
        <div class="preset-back-wrap">
          <md-icon-button class="btn-preset-back" aria-label="Back">
            <span class="material-symbols-rounded">arrow_back</span>
          </md-icon-button>
        </div>
        <div class="preset-card-head">
          <div class="preset-card-title-row">
            <input class="preset-card-title custom-title-inline" type="text" value="${m.name.replace(/"/g, '&quot;')}" />
            <div class="custom-macro-top-actions">
              <md-icon-button class="btn-copy-macro" aria-label="Copy">
                <span class="material-symbols-rounded">content_copy</span>
              </md-icon-button>
              <md-icon-button class="btn-del-macro" aria-label="Delete">
                <span class="material-symbols-rounded">delete</span>
              </md-icon-button>
            </div>
          </div>
          <input class="preset-card-desc custom-desc-inline" type="text" placeholder="${isEn ? 'Custom macro' : 'Пользовательский макрос'}" value="${(m.desc ?? '').replace(/"/g, '&quot;') || (isEn ? 'Custom macro' : 'Пользовательский макрос')}" />
        </div>
      </div>
      <div class="preset-card-body">
        <div class="preset-settings">
          <div class="preset-setting-row custom-macro-main-row">
            <div class="custom-macro-controls">
              <div class="custom-control-group">
                <div class="custom-control-label">${isEn ? 'Trigger key' : 'Клавиша запуска'}</div>
                <md-outlined-button class="bind-btn custom-bind-trigger" data-bind="custom-${idx}-trigger">${bindTrigger ? formatKeyLabel(bindTrigger) : '—'}</md-outlined-button>
              </div>
              <div class="custom-control-group">
                <div class="custom-control-label">${isEn ? 'Mode' : 'Режим'}</div>
                <div class="custom-mode-wrap">
                  <div class="custom-mode-dropdown">
                    <md-outlined-button class="bind-btn custom-mode-btn" type="button">
                      <span class="custom-mode-btn-label">${
                        mode === 'hold'
                          ? isEn ? 'Hold' : 'Пока держишь'
                          : mode === 'toggle'
                          ? isEn ? 'Toggle' : 'Вкл/выкл по нажатию'
                          : mode === 'repeat'
                          ? isEn ? 'Repeat N times' : 'Повторить N раз'
                          : isEn ? 'Once' : 'Один раз'
                      }</span>
                    </md-outlined-button>
                    <div class="custom-mode-menu" hidden>
                      <button type="button" class="custom-mode-option ${mode === 'once' ? 'active' : ''}" data-value="once">${isEn ? 'Once' : 'Один раз'}</button>
                      <button type="button" class="custom-mode-option ${mode === 'hold' ? 'active' : ''}" data-value="hold">${isEn ? 'Hold' : 'Пока держишь'}</button>
                      <button type="button" class="custom-mode-option ${mode === 'toggle' ? 'active' : ''}" data-value="toggle">${isEn ? 'Toggle' : 'Вкл/выкл по нажатию'}</button>
                      <button type="button" class="custom-mode-option ${mode === 'repeat' ? 'active' : ''}" data-value="repeat">${isEn ? 'Repeat N times' : 'Повторить N раз'}</button>
                    </div>
                  </div>
                  <input class="custom-repeat-input ${mode === 'repeat' ? 'is-visible' : ''}" type="number" min="1" max="999" value="${repeatCount}" />
                </div>
              </div>
            </div>
          </div>
          <div class="custom-cycle-pause-wrap ${mode === 'toggle' || mode === 'repeat' ? 'is-visible' : ''}">
            <div class="preset-setting-divider"></div>
            <div class="preset-setting-row">
              <div class="settings-label">
                <div class="settings-label-title">${isEn ? 'Cycle pause' : 'Пауза между циклами'}</div>
                <div class="settings-label-desc">${isEn ? 'Delay between macro cycles' : 'Задержка между повторениями цикла'}</div>
              </div>
              <div class="delay-control">
                <md-slider class="custom-cycle-slider" min="0" max="1000" step="10" value="${Math.min(1000, cyclePause)}" labeled></md-slider>
                <label class="delay-input-box">
                  <input class="delay-input custom-cycle-input" type="number" min="0" max="9999" value="${cyclePause}" />
                  <span>${isEn ? 'ms' : 'мс'}</span>
                </label>
              </div>
            </div>
          </div>
        </div>
        <div class="custom-actions-section">
          <div class="custom-actions-header">
            <div class="settings-label-title">${isEn ? 'Actions' : 'Действия'}</div>
            <div class="custom-add-action-dropdown">
              <md-filled-button class="btn-add-action" type="button">
                <span class="material-symbols-rounded" slot="icon">add</span>
                ${isEn ? 'Add action' : 'Добавить действие'}
              </md-filled-button>
              <div class="custom-mode-menu custom-action-menu" hidden>
                <button type="button" class="custom-mode-option" data-action-type="click">${isEn ? 'Click' : 'Нажать'}</button>
                <button type="button" class="custom-mode-option" data-action-type="hold">${isEn ? 'Hold' : 'Зажать'}</button>
                <button type="button" class="custom-mode-option" data-action-type="release">${isEn ? 'Release' : 'Отпустить'}</button>
                <button type="button" class="custom-mode-option" data-action-type="wait">${isEn ? 'Wait' : 'Подождать'}</button>
                <button type="button" class="custom-mode-option" data-action-type="random_wait">${isEn ? 'Random wait' : 'Случайная пауза'}</button>
                <button type="button" class="custom-mode-option" data-action-type="scroll">${isEn ? 'Scroll' : 'Колесо мыши'}</button>
                <button type="button" class="custom-mode-option" data-action-type="move_mouse">${isEn ? 'Move mouse' : 'Сдвиг мыши'}</button>
                <button type="button" class="custom-mode-option" data-action-type="type_text">${isEn ? 'Type text' : 'Ввод текста'}</button>
              </div>
            </div>
          </div>
          <div class="custom-actions-field"></div>
        </div>
      </div>
      <div class="preset-card-footer">
        <span class="preset-card-status">${m.enabled ? (isEn ? 'Enabled' : 'Включено') : isEn ? 'Disabled' : 'Выключено'}</span>
        <md-switch ${m.enabled ? 'selected' : ''}></md-switch>
      </div>
    `;

    attachCardInteractions(card, macrosList);

    card.querySelector('.btn-copy-macro')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      const btn = e.currentTarget;
      const icon = btn.querySelector('.material-symbols-rounded');
      try {
        await navigator.clipboard.writeText(encodeMacroCode(m));
        if (icon) {
          icon.textContent = 'check';
          setTimeout(() => {
            icon.textContent = 'content_copy';
          }, 1500);
        }
      } catch (err) {
        console.error('Copy failed:', err);
      }
    });

    card.querySelector('.btn-del-macro')?.addEventListener('click', async (e) => {
      e.stopPropagation();
      e.currentTarget.blur();
      if (!(await showDeleteConfirm(m.name))) return;
      if (expandedCard === card) closePresetDetail(true);
      customMacros.splice(idx, 1);
      syncCustomMacrosToBackend();
      renderCustomMacros();
    });

    card.querySelector('md-switch')?.addEventListener('change', (e) => {
      customMacros[idx].enabled = e.target.selected;
      syncCustomMacrosToBackend();
      const st = card.querySelector('.preset-card-status');
      if (st) st.textContent = e.target.selected ? (isEn ? 'Enabled' : 'Включено') : isEn ? 'Disabled' : 'Выключено';
    });

    const titleInput = card.querySelector('.custom-title-inline');
    titleInput?.addEventListener('click', (e) => e.stopPropagation());
    titleInput?.addEventListener('input', () => {
      customMacros[idx].name = titleInput.value || (isEn ? `Macro ${idx + 1}` : `Макрос ${idx + 1}`);
      syncCustomMacrosToBackend();
    });

    const descInput = card.querySelector('.custom-desc-inline');
    descInput?.addEventListener('click', (e) => e.stopPropagation());
    descInput?.addEventListener('input', () => {
      const def = isEn ? 'Custom macro' : 'Пользовательский макрос';
      customMacros[idx].desc = descInput.value === def ? '' : descInput.value;
      syncCustomMacrosToBackend();
    });

    card.querySelectorAll('.custom-bind-trigger').forEach((btn) => {
      setupBindButton(btn);
      const curTrigger = bindTrigger ? formatKeyLabel(bindTrigger) : '—';
      btn.textContent = curTrigger;
      localStorage.setItem(`lmacro-bind-${btn.dataset.bind}`, curTrigger);
      new MutationObserver(() => {
        const val = btn.textContent?.trim();
        if (!val || val === '...' || val === '—' || val.includes('...')) return;
        const formatted = formatKeyLabel(val);
        if (formatted !== val) {
          btn.textContent = formatted;
          return;
        }
        customMacros[idx].trigger = val;
        syncCustomMacrosToBackend();
      }).observe(btn, { childList: true, characterData: true, subtree: true });
    });

    const modeDropdown = card.querySelector('.custom-mode-dropdown');
    const modeBtn = card.querySelector('.custom-mode-btn');
    const modeBtnLabel = card.querySelector('.custom-mode-btn-label');
    const modeMenu = card.querySelector('.custom-mode-menu');
    const repeatInput = card.querySelector('.custom-repeat-input');
    const cyclePauseWrap = card.querySelector('.custom-cycle-pause-wrap');
    const cycleSlider = card.querySelector('.custom-cycle-slider');
    const cycleInput = card.querySelector('.custom-cycle-input');

    modeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = modeMenu?.hidden;
      document.querySelectorAll('.custom-mode-menu').forEach((m) => {
        m.hidden = true;
      });
      if (modeMenu) modeMenu.hidden = !willOpen;
    });

    modeMenu?.querySelectorAll('.custom-mode-option').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value;
        customMacros[idx].mode = val;
        syncCustomMacrosToBackend();

        if (modeBtn && modeBtnLabel) {
          const prevWidth = modeBtn.getBoundingClientRect().width;
          modeBtn.style.width = `${prevWidth}px`;
          modeBtnLabel.textContent = opt.textContent;
          modeBtn.style.width = 'auto';
          const targetWidth = modeBtn.getBoundingClientRect().width;
          modeBtn.style.width = `${prevWidth}px`;
          void modeBtn.offsetWidth;
          requestAnimationFrame(() => {
            modeBtn.style.width = `${targetWidth}px`;
          });
        }

        modeMenu.querySelectorAll('.custom-mode-option').forEach((o) => o.classList.toggle('active', o === opt));
        modeMenu.hidden = true;
        if (repeatInput) repeatInput.classList.toggle('is-visible', val === 'repeat');
        if (cyclePauseWrap) cyclePauseWrap.classList.toggle('is-visible', val === 'toggle' || val === 'repeat');
      });
    });

    const updateCyclePause = (val, fromInput = false) => {
      const num = Math.max(0, Math.min(9999, Math.round(Number(val) || 0)));
      customMacros[idx].cyclePause = num;
      syncCustomMacrosToBackend();
      if (cycleSlider) cycleSlider.value = Math.min(1000, num);
      if (cycleInput && !fromInput) cycleInput.value = String(num);
    };
    cycleSlider?.addEventListener('input', () => updateCyclePause(cycleSlider.value));
    cycleInput?.addEventListener('input', () => {
      if (cycleInput.value !== '') updateCyclePause(cycleInput.value, true);
    });
    cycleInput?.addEventListener('blur', () => updateCyclePause(cycleInput.value));

    document.addEventListener('click', (e) => {
      if (modeMenu && !modeMenu.hidden && modeDropdown && !modeDropdown.contains(e.target)) {
        modeMenu.hidden = true;
      }
    });

    const addActionDropdown = card.querySelector('.custom-add-action-dropdown');
    const addActionBtn = card.querySelector('.btn-add-action');
    const actionMenu = card.querySelector('.custom-action-menu');
    const actionsField = card.querySelector('.custom-actions-field');

    const actionTypeLabels = {
      click: isEn ? 'Click' : 'Нажать',
      hold: isEn ? 'Hold' : 'Зажать',
      release: isEn ? 'Release' : 'Отпустить',
      wait: isEn ? 'Wait' : 'Подождать',
      random_wait: isEn ? 'Random wait' : 'Случайная пауза',
      scroll: isEn ? 'Scroll' : 'Колесо мыши',
      move_mouse: isEn ? 'Move mouse' : 'Сдвиг мыши',
      type_text: isEn ? 'Type text' : 'Ввод текста',
    };

    const renderMacroActions = () => {
      if (!actionsField) return;
      const actions = m.actions || [];
      actionsField.innerHTML = '';
      if (actions.length === 0) {
        actionsField.innerHTML = `<div class="custom-actions-empty">${isEn ? 'No actions yet' : 'Пока нет действий'}</div>`;
        return;
      }

      actions.forEach((act, aIdx) => {
        const row = document.createElement('div');
        row.className = 'custom-action-item';
        const controlHtml =
          act.type === 'wait'
            ? `<label class="delay-input-box">
                <input class="delay-input custom-action-wait" type="number" min="0" max="99999" value="${act.ms ?? 50}" />
                <span>${isEn ? 'ms' : 'мс'}</span>
              </label>`
            : act.type === 'random_wait'
            ? `<label class="delay-input-box">
                <input class="delay-input custom-action-min" type="number" min="0" max="99999" value="${act.minMs ?? 20}" />
                <span>–</span>
                <input class="delay-input custom-action-max" type="number" min="0" max="99999" value="${act.maxMs ?? 60}" />
                <span>${isEn ? 'ms' : 'мс'}</span>
              </label>`
            : act.type === 'scroll'
            ? `<md-outlined-button class="bind-btn custom-scroll-dir" type="button">${
                act.dir === 'down' ? (isEn ? 'Down' : 'Вниз') : isEn ? 'Up' : 'Вверх'
              }</md-outlined-button>
              <label class="delay-input-box">
                <input class="delay-input custom-action-steps" type="number" min="1" max="99" value="${act.steps ?? 1}" />
              </label>`
            : act.type === 'move_mouse'
            ? `<md-outlined-button class="bind-btn custom-curve-btn" type="button">${isEn ? 'Settings' : 'Настройки'}</md-outlined-button>
              <label class="delay-input-box">
                <span>X</span>
                <input class="delay-input custom-action-dx" type="number" min="-5000" max="5000" value="${act.dx ?? 0}" />
              </label>
              <label class="delay-input-box">
                <span>Y</span>
                <input class="delay-input custom-action-dy" type="number" min="-5000" max="5000" value="${act.dy ?? 0}" />
              </label>`
            : act.type === 'type_text'
            ? `<input class="custom-action-text" type="text" placeholder="${isEn ? 'Text...' : 'Текст...'}" value="${(act.text || '').replace(/"/g, '&quot;')}" />`
            : `<md-outlined-button class="bind-btn custom-action-bind" data-bind="custom-${idx}-act-${aIdx}">${formatKeyLabel(act.key || 'ЛКМ', isEn)}</md-outlined-button>`;

        row.innerHTML = `
          <span class="custom-action-type">${actionTypeLabels[act.type] || act.type}</span>
          <div class="custom-action-right">
            ${controlHtml}
            <md-icon-button class="btn-del-action" aria-label="Delete action">
              <span class="material-symbols-rounded">close</span>
            </md-icon-button>
          </div>
        `;

        row.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          if (e.target instanceof Element && e.target.closest('button, input, label, md-outlined-button, md-icon-button')) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();

          const items = Array.from(actionsField.querySelectorAll('.custom-action-item'));
          const rowHeight = row.getBoundingClientRect().height;
          const startY = e.clientY;
          let hoverIdx = aIdx;

          row.classList.add('is-dragging');
          document.body.style.cursor = 'grabbing';

          const onMove = (ev) => {
            const dy = ev.clientY - startY;
            row.style.transition = 'box-shadow 0.18s ease';
            row.style.transform = `translateY(${dy}px)`;
            hoverIdx = Math.max(0, Math.min(items.length - 1, aIdx + Math.round(dy / rowHeight)));

            items.forEach((el, i) => {
              if (i === aIdx) return;
              if (aIdx < hoverIdx && i > aIdx && i <= hoverIdx) {
                el.style.transform = `translateY(-${rowHeight}px)`;
              } else if (aIdx > hoverIdx && i < aIdx && i >= hoverIdx) {
                el.style.transform = `translateY(${rowHeight}px)`;
              } else {
                el.style.transform = '';
              }
            });
          };

          const onUp = () => {
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            document.body.style.cursor = '';

            const targetOffset = (hoverIdx - aIdx) * rowHeight;
            row.style.transition =
              'transform 0.2s cubic-bezier(0.2, 0, 0, 1), border-radius 0.2s ease, background-color 0.2s ease, box-shadow 0.2s ease';
            row.style.transform = `translateY(${targetOffset}px)`;
            row.classList.remove('is-dragging');

            setTimeout(() => {
              items.forEach((el) => {
                el.style.transition = '';
                el.style.transform = '';
              });
              if (hoverIdx !== aIdx) {
                const [moved] = actions.splice(aIdx, 1);
                actions.splice(hoverIdx, 0, moved);
                syncCustomMacrosToBackend();
                renderMacroActions();
              }
            }, 200);
          };

          document.addEventListener('mousemove', onMove);
          document.addEventListener('mouseup', onUp);
        });

        if (act.type === 'wait') {
          const waitInput = row.querySelector('.custom-action-wait');
          waitInput?.addEventListener('input', () => {
            act.ms = Math.max(0, Math.min(99999, Math.round(Number(waitInput.value) || 0)));
            syncCustomMacrosToBackend();
          });
        } else if (act.type === 'random_wait') {
          const minInput = row.querySelector('.custom-action-min');
          const maxInput = row.querySelector('.custom-action-max');
          minInput?.addEventListener('input', () => {
            act.minMs = Math.max(0, Math.min(99999, Math.round(Number(minInput.value) || 0)));
            syncCustomMacrosToBackend();
          });
          maxInput?.addEventListener('input', () => {
            act.maxMs = Math.max(0, Math.min(99999, Math.round(Number(maxInput.value) || 0)));
            syncCustomMacrosToBackend();
          });
        } else if (act.type === 'scroll') {
          const dirBtn = row.querySelector('.custom-scroll-dir');
          const stepsInput = row.querySelector('.custom-action-steps');
          dirBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            act.dir = act.dir === 'down' ? 'up' : 'down';
            dirBtn.textContent = act.dir === 'down' ? (isEn ? 'Down' : 'Вниз') : isEn ? 'Up' : 'Вверх';
            syncCustomMacrosToBackend();
          });
          stepsInput?.addEventListener('input', () => {
            act.steps = Math.max(1, Math.min(99, Math.round(Number(stepsInput.value) || 1)));
            syncCustomMacrosToBackend();
          });
        } else if (act.type === 'move_mouse') {
          const curveBtn = row.querySelector('.custom-curve-btn');
          curveBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            openCurveEditor(curveBtn, act);
          });
          const dxInput = row.querySelector('.custom-action-dx');
          const dyInput = row.querySelector('.custom-action-dy');
          dxInput?.addEventListener('input', () => {
            if (dxInput.value === '' || dxInput.value === '-') return;
            act.dx = Math.max(-5000, Math.min(5000, Math.round(Number(dxInput.value) || 0)));
            syncCustomMacrosToBackend();
          });
          dyInput?.addEventListener('input', () => {
            if (dyInput.value === '' || dyInput.value === '-') return;
            act.dy = Math.max(-5000, Math.min(5000, Math.round(Number(dyInput.value) || 0)));
            syncCustomMacrosToBackend();
          });
        } else if (act.type === 'type_text') {
          const textInput = row.querySelector('.custom-action-text');
          textInput?.addEventListener('input', () => {
            act.text = textInput.value;
            syncCustomMacrosToBackend();
          });
        } else {
          const bindBtn = row.querySelector('.custom-action-bind');
          if (bindBtn) {
            setupBindButton(bindBtn);
            const curKey = formatKeyLabel(act.key || 'LMB');
            bindBtn.textContent = curKey;
            localStorage.setItem(`lmacro-bind-${bindBtn.dataset.bind}`, curKey);
            new MutationObserver(() => {
              const val = bindBtn.textContent?.trim();
              if (!val || val === '...' || val.includes('...')) return;
              const formatted = formatKeyLabel(val, currentLang === 'en');
              if (formatted !== val) {
                bindBtn.textContent = formatted;
                return;
              }
              act.key = val;
              syncCustomMacrosToBackend();
            }).observe(bindBtn, { childList: true, characterData: true, subtree: true });
          }
        }

        row.querySelector('.btn-del-action')?.addEventListener('click', (e) => {
          e.stopPropagation();
          actions.splice(aIdx, 1);
          syncCustomMacrosToBackend();
          renderMacroActions();
        });

        actionsField.appendChild(row);
      });
    };

    renderMacroActions();

    addActionBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = actionMenu?.hidden;
      document.querySelectorAll('.custom-mode-menu').forEach((menu) => {
        menu.hidden = true;
      });
      if (actionMenu) actionMenu.hidden = !willOpen;
    });

    actionMenu?.querySelectorAll('.custom-mode-option').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const type = opt.dataset.actionType;
        if (!Array.isArray(m.actions)) m.actions = [];
        if (type === 'wait') {
          m.actions.push({ type: 'wait', ms: 50 });
        } else if (type === 'random_wait') {
          m.actions.push({ type: 'random_wait', minMs: 20, maxMs: 60 });
        } else if (type === 'scroll') {
          m.actions.push({ type: 'scroll', dir: 'down', steps: 1 });
        } else if (type === 'move_mouse') {
          m.actions.push({ type: 'move_mouse', dx: 0, dy: 0 });
        } else if (type === 'type_text') {
          m.actions.push({ type: 'type_text', text: '' });
        } else {
          m.actions.push({ type, key: 'LMB' });
        }
        syncCustomMacrosToBackend();
        actionMenu.hidden = true;
        renderMacroActions();
      });
    });

    document.addEventListener('click', (e) => {
      if (actionMenu && !actionMenu.hidden && addActionDropdown && !addActionDropdown.contains(e.target)) {
        actionMenu.hidden = true;
      }
    });

    const updateRepeat = () => {
      const num = Math.max(1, Math.min(999, Math.round(Number(repeatInput?.value) || 1)));
      customMacros[idx].repeatCount = num;
      if (repeatInput) repeatInput.value = String(num);
      syncCustomMacrosToBackend();
    };
    repeatInput?.addEventListener('input', () => {
      if (repeatInput.value !== '') {
        customMacros[idx].repeatCount = Math.max(1, Math.min(999, Math.round(Number(repeatInput.value) || 1)));
        syncCustomMacrosToBackend();
      }
    });
    repeatInput?.addEventListener('blur', updateRepeat);
    repeatInput?.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const cur = Math.max(1, Math.min(999, Math.round(Number(repeatInput.value) || 1)));
        const next = Math.max(1, Math.min(999, cur + (e.deltaY < 0 ? 1 : -1)));
        repeatInput.value = String(next);
        customMacros[idx].repeatCount = next;
        syncCustomMacrosToBackend();
      },
      { passive: false },
    );

    macrosList.appendChild(card);
  });

  const addCard = document.createElement('div');
  addCard.className = 'add-macro-card add-macro-split';
  addCard.innerHTML = `
    <button type="button" class="add-macro-half add-macro-new">
      <span class="material-symbols-rounded add-macro-card-icon">add</span>
      <span class="add-macro-card-label">${isEn ? 'New macro' : 'Новый макрос'}</span>
    </button>
    <div class="add-macro-divider"></div>
    <button type="button" class="add-macro-half add-macro-paste">
      <span class="material-symbols-rounded add-macro-card-icon">content_paste</span>
      <span class="add-macro-card-label">${isEn ? 'Paste macro' : 'Вставить'}</span>
    </button>
  `;
  addCard.querySelector('.add-macro-new')?.addEventListener('click', () => {
    const num = customMacros.length + 1;
    customMacros.push({
      name: currentLang === 'en' ? `Macro ${num}` : `Макрос ${num}`,
      enabled: false,
      trigger: '',
    });
    syncCustomMacrosToBackend();
    renderCustomMacros();
  });
  addCard.querySelector('.add-macro-paste')?.addEventListener('click', async () => {
    const imported = await showPasteMacroDialog();
    if (!imported) return;
    customMacros.push(imported);
    syncCustomMacrosToBackend();
    renderCustomMacros();
  });
  macrosList.appendChild(addCard);
}

renderCustomMacros();
syncCustomMacrosToBackend();

load('fmacro-store.json', { autoSave: true })
  .then(async (store) => {
    appStore = store;
    const saved = await store.get('customMacros');
    if (Array.isArray(saved) && saved.length > 0) {
      customMacros = saved;
      renderCustomMacros();
      syncCustomMacrosToBackend();
    } else if (customMacros.length > 0) {
      await store.set('customMacros', customMacros);
    }
  })
  .catch(() => {});

document.querySelectorAll('.settings-link-btn').forEach((link) => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const url = link.getAttribute('href');
    if (url) invoke('open_external_url', { url }).catch((err) => console.error('open_external_url:', err));
  });
});

const gameFilterSwitch = document.getElementById('game-filter-switch');
const gameFilterDropdown = document.getElementById('game-filter-dropdown');
const gameFilterBtn = document.getElementById('game-filter-btn');
const gameFilterBtnLabel = document.getElementById('game-filter-btn-label');
const gameFilterMenu = document.getElementById('game-filter-menu');

let gameFilterEnabled = localStorage.getItem('lmacro-game-filter') === '1';
let gameApps = JSON.parse(localStorage.getItem('lmacro-game-apps') || 'null') || [
  { name: 'Fortnite', exe: 'FortniteClient-Win64-Shipping.exe', selected: true, builtIn: true },
];

function syncGameFilterToBackend() {
  localStorage.setItem('lmacro-game-filter', gameFilterEnabled ? '1' : '0');
  localStorage.setItem('lmacro-game-apps', JSON.stringify(gameApps));
  const activeProcesses = gameApps.filter((g) => g.selected).map((g) => g.exe);
  invoke('update_game_filter', { enabled: gameFilterEnabled, processes: activeProcesses }).catch(() => {});
}

function showAddGameDialog() {
  return new Promise((resolve) => {
    const isEn = currentLang === 'en';
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-dialog" role="dialog" aria-modal="true">
        <div class="confirm-title">${isEn ? 'Add application' : 'Добавить приложение'}</div>
        <div class="confirm-desc">${isEn ? 'Enter game name and .exe process' : 'Введите название и имя процесса (.exe)'}</div>
        <input type="text" class="paste-code-input add-game-name" placeholder="${isEn ? 'Name (e.g. CS2)' : 'Название (напр. CS2)'}" />
        <div class="add-game-exe-row">
          <input type="text" class="paste-code-input add-game-exe" placeholder="cs2.exe" />
          <button type="button" class="confirm-btn confirm-btn-primary add-game-browse">${isEn ? 'Browse' : 'Выбрать'}</button>
        </div>
        <div class="confirm-actions">
          <button type="button" class="confirm-btn confirm-btn-cancel">${isEn ? 'Cancel' : 'Отмена'}</button>
          <button type="button" class="confirm-btn confirm-btn-primary add-game-submit">${isEn ? 'Add' : 'Добавить'}</button>
        </div>
      </div>
    `;
    const nameIn = overlay.querySelector('.add-game-name');
    const exeIn = overlay.querySelector('.add-game-exe');
    const close = (res) => {
      overlay.classList.remove('is-open');
      setTimeout(() => overlay.remove(), 160);
      document.removeEventListener('keydown', onKey);
      resolve(res);
    };
    const submit = () => {
      const exe = (exeIn?.value || '').trim();
      if (!exe) return;
      const name = (nameIn?.value || '').trim() || exe.replace(/\.exe$/i, '');
      close({ name, exe: exe.toLowerCase().endsWith('.exe') ? exe : `${exe}.exe`, selected: true });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(null);
      if (e.key === 'Enter') submit();
    };
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(null);
    });
    overlay.querySelector('.add-game-browse')?.addEventListener('click', async () => {
      const picked = await invoke('pick_exe_file').catch(() => null);
      if (!picked) return;
      if (exeIn) exeIn.value = picked;
      if (nameIn && !nameIn.value.trim()) nameIn.value = picked.replace(/\.exe$/i, '');
    });
    overlay.querySelector('.confirm-btn-cancel:not(.add-game-browse)')?.addEventListener('click', () => close(null));
    overlay.querySelector('.add-game-submit')?.addEventListener('click', submit);
    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.classList.add('is-open');
      nameIn?.focus();
    });
  });
}

function renderGameFilterMenu() {
  if (!gameFilterMenu || !gameFilterBtnLabel) return;
  const isEn = currentLang === 'en';
  const selectedList = gameApps.filter((g) => g.selected);
  if (selectedList.length === 0) {
    gameFilterBtnLabel.textContent = isEn ? 'None' : 'Не выбрано';
  } else if (selectedList.length === 1) {
    gameFilterBtnLabel.textContent = selectedList[0].name;
  } else {
    gameFilterBtnLabel.textContent = `${selectedList[0].name} +${selectedList.length - 1}`;
  }

  gameFilterMenu.innerHTML = '';
  gameApps.forEach((appItem, idx) => {
    const opt = document.createElement('div');
    opt.className = `custom-mode-option game-app-option ${appItem.selected ? 'active' : ''}`;
    opt.innerHTML = `<span class="game-app-name">${appItem.name}</span>${
      appItem.builtIn ? '' : '<button type="button" class="game-app-del" aria-label="Delete">×</button>'
    }`;
    opt.addEventListener('click', (e) => {
      e.stopPropagation();
      gameApps.forEach((g, i) => {
        g.selected = i === idx;
      });
      gameFilterMenu.hidden = true;
      syncGameFilterToBackend();
      renderGameFilterMenu();
    });
    opt.querySelector('.game-app-del')?.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasSelected = gameApps[idx].selected;
      gameApps.splice(idx, 1);
      if (wasSelected && gameApps.length > 0) gameApps[0].selected = true;
      syncGameFilterToBackend();
      renderGameFilterMenu();
    });
    gameFilterMenu.appendChild(opt);
  });

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'custom-mode-option';
  addBtn.textContent = isEn ? '+ Add' : '+ Добавить';
  addBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    gameFilterMenu.hidden = true;
    const added = await showAddGameDialog();
    if (!added) return;
    gameApps.forEach((g) => {
      g.selected = false;
    });
    gameApps.push(added);
    syncGameFilterToBackend();
    renderGameFilterMenu();
  });
  gameFilterMenu.appendChild(addBtn);
}

if (gameFilterSwitch) {
  gameFilterSwitch.selected = gameFilterEnabled;
  gameFilterSwitch.addEventListener('change', () => {
    gameFilterEnabled = gameFilterSwitch.selected;
    syncGameFilterToBackend();
  });
}

gameFilterBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  const willOpen = gameFilterMenu?.hidden;
  document.querySelectorAll('.custom-mode-menu').forEach((m) => {
    m.hidden = true;
  });
  if (gameFilterMenu) gameFilterMenu.hidden = !willOpen;
});

document.addEventListener('mousedown', (e) => {
  if (gameFilterMenu && !gameFilterMenu.hidden && gameFilterDropdown && !gameFilterDropdown.contains(e.target)) {
    gameFilterMenu.hidden = true;
  }
});

renderGameFilterMenu();
syncGameFilterToBackend();

let activeCurveEditor = null;

function openCurveEditor(anchor, act) {
  if (activeCurveEditor) {
    activeCurveEditor.remove();
    activeCurveEditor = null;
    return;
  }
  const isEn = currentLang === 'en';
  if (!Array.isArray(act.curve) || act.curve.length !== 4) {
    act.curve = [0.2, 0.0, 0.0, 1.0];
  }
  if (typeof act.durationMs !== 'number') act.durationMs = 120;

  const pop = document.createElement('div');
  pop.className = 'color-picker-popover curve-editor-popover';
  pop.innerHTML = `
    <div class="curve-title">${isEn ? 'Mouse curve' : 'Кривая сдвига'}</div>
    <div class="curve-canvas-wrap">
      <svg class="curve-svg" viewBox="0 0 180 140">
        <line x1="15" y1="125" x2="165" y2="15" stroke="currentColor" stroke-opacity="0.15" stroke-dasharray="4 4" />
        <line class="curve-handle-line-1" x1="15" y1="125" x2="45" y2="125" stroke="currentColor" stroke-opacity="0.4" />
        <line class="curve-handle-line-2" x1="165" y1="15" x2="135" y2="15" stroke="currentColor" stroke-opacity="0.4" />
        <path class="curve-path" d="" fill="none" stroke="var(--md-sys-color-primary)" stroke-width="3" stroke-linecap="round" />
        <circle class="curve-pt curve-pt-1" r="7" fill="var(--md-sys-color-primary)" stroke="#fff" stroke-width="2" />
        <circle class="curve-pt curve-pt-2" r="7" fill="var(--md-sys-color-primary)" stroke="#fff" stroke-width="2" />
      </svg>
    </div>
    <div class="curve-presets">
      <button type="button" class="curve-preset-btn" data-c="0,0,1,1">Linear</button>
      <button type="button" class="curve-preset-btn" data-c="0.2,0,0,1">Ease</button>
      <button type="button" class="curve-preset-btn" data-c="0.42,0,1,1">In</button>
      <button type="button" class="curve-preset-btn" data-c="0,0,0.58,1">Out</button>
    </div>
    <div class="cp-footer">
      <span class="curve-dur-label">${isEn ? 'Time' : 'Время'}</span>
      <label class="delay-input-box curve-dur-box">
        <input class="delay-input curve-dur-input" type="number" min="0" max="5000" value="${act.durationMs}" />
        <span>${isEn ? 'ms' : 'мс'}</span>
      </label>
    </div>
  `;

  const rect = anchor.getBoundingClientRect();
  pop.style.top = `${Math.max(12, Math.min(window.innerHeight - 290, rect.bottom + 8))}px`;
  pop.style.left = `${Math.max(12, Math.min(window.innerWidth - 260, rect.left - 80))}px`;

  const svg = pop.querySelector('.curve-svg');
  const pathEl = pop.querySelector('.curve-path');
  const l1 = pop.querySelector('.curve-handle-line-1');
  const l2 = pop.querySelector('.curve-handle-line-2');
  const pt1 = pop.querySelector('.curve-pt-1');
  const pt2 = pop.querySelector('.curve-pt-2');
  const durIn = pop.querySelector('.curve-dur-input');

  const toSvg = (nx, ny) => [15 + nx * 150, 125 - ny * 110];
  const syncCurveUI = () => {
    const [x1, y1, x2, y2] = act.curve;
    const [sx1, sy1] = toSvg(x1, y1);
    const [sx2, sy2] = toSvg(x2, y2);
    pathEl.setAttribute('d', `M 15 125 C ${sx1} ${sy1}, ${sx2} ${sy2}, 165 15`);
    l1.setAttribute('x2', sx1);
    l1.setAttribute('y2', sy1);
    l2.setAttribute('x2', sx2);
    l2.setAttribute('y2', sy2);
    pt1.setAttribute('cx', sx1);
    pt1.setAttribute('cy', sy1);
    pt2.setAttribute('cx', sx2);
    pt2.setAttribute('cy', sy2);
    syncCustomMacrosToBackend();
  };

  const bindPt = (el, isFirst) => {
    el.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const move = (ev) => {
        const r = svg.getBoundingClientRect();
        const nx = Math.max(0, Math.min(1, ((ev.clientX - r.left) / r.width * 180 - 15) / 150));
        const ny = Math.max(0, Math.min(1, (125 - (ev.clientY - r.top) / r.height * 140) / 110));
        if (isFirst) {
          act.curve[0] = Number(nx.toFixed(2));
          act.curve[1] = Number(ny.toFixed(2));
        } else {
          act.curve[2] = Number(nx.toFixed(2));
          act.curve[3] = Number(ny.toFixed(2));
        }
        syncCurveUI();
      };
      const up = () => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  };

  bindPt(pt1, true);
  bindPt(pt2, false);

  pop.querySelectorAll('.curve-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      act.curve = btn.dataset.c.split(',').map(Number);
      syncCurveUI();
    });
  });

  durIn?.addEventListener('input', () => {
    act.durationMs = Math.max(0, Math.min(5000, Math.round(Number(durIn.value) || 0)));
    syncCustomMacrosToBackend();
  });

  const onDocClick = (e) => {
    if (!pop.contains(e.target) && !anchor.contains(e.target)) {
      pop.remove();
      activeCurveEditor = null;
      document.removeEventListener('mousedown', onDocClick);
    }
  };
  setTimeout(() => document.addEventListener('mousedown', onDocClick), 0);

  document.body.appendChild(pop);
  activeCurveEditor = pop;
  syncCurveUI();
}

requestAnimationFrame(async () => {
  await appWindow.unminimize().catch(() => {});
  await appWindow.show().catch(() => {});
  await appWindow.setFocus().catch(() => {});
  document.body.classList.add('app-ready');
});

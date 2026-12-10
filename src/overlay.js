import '@fontsource/roboto/500.css';
import { listen } from '@tauri-apps/api/event';

const pill = document.getElementById('overlay-pill');
const textWrap = document.getElementById('overlay-text-wrap');
const text = document.getElementById('overlay-text');
const stateText = document.getElementById('overlay-state');

function hexToHsl(hex) {
  const clean = (hex || '#6750a4').replace('#', '');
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
  return { h: Math.round(h * 360), s: Math.round(s * 100) };
}

listen('overlay-update', (event) => {
  const { active, position, anim, lang, theme, accent } = event.payload || {};
  const { h, s } = hexToHsl(accent);
  const sat = Math.max(s, 35);
  const neutralSat = Math.min(sat, 12);
  const root = document.documentElement.style;

  if (theme === 'light') {
    root.setProperty('--ov-bg', `hsl(${h}, ${neutralSat}%, 92%)`);
    root.setProperty('--ov-fg', '#1d1b20');
    root.setProperty('--ov-outline', `hsl(${h}, ${neutralSat}%, 78%)`);
    root.setProperty('--ov-accent', `hsl(${h}, ${sat}%, 42%)`);
    root.setProperty('--ov-dot-off', `hsl(${h}, ${neutralSat}%, 46%)`);
  } else {
    const darkSat = Math.min(sat, 48);
    root.setProperty('--ov-bg', `hsl(${h}, ${neutralSat}%, 17%)`);
    root.setProperty('--ov-fg', '#e6e0e9');
    root.setProperty('--ov-outline', `hsl(${h}, ${neutralSat}%, 30%)`);
    root.setProperty('--ov-accent', `hsl(${h}, ${darkSat}%, 72%)`);
    root.setProperty('--ov-dot-off', `hsl(${h}, ${neutralSat}%, 58%)`);
  }

  const wasVisible = pill?.classList.contains('is-visible');
  const isEn = lang === 'en';
  if (text && stateText) {
    const prefixNode = text.firstChild;
    if (prefixNode && prefixNode.nodeType === Node.TEXT_NODE) {
      prefixNode.textContent = isEn ? 'Macros\u00a0' : 'Макросы\u00a0';
    }
  }
  const nextState = isEn ? (active ? 'enabled' : 'disabled') : active ? 'включены' : 'выключены';
  pill?.classList.toggle('is-top', position === 'top');
  pill?.classList.toggle('is-active', Boolean(active));

  if (wasVisible && text && textWrap && stateText) {
    const oldWidth = text.getBoundingClientRect().width;
    textWrap.style.width = `${oldWidth}px`;
    stateText.textContent = nextState;
    text.classList.remove('is-anim-morph', 'is-anim-pop');
    void text.offsetWidth;
    const newWidth = text.scrollWidth;
    textWrap.style.width = `${newWidth}px`;
    if (anim === 'pop') text.classList.add('is-anim-pop');
    else if (anim !== 'none') text.classList.add('is-anim-morph');
  } else {
    if (textWrap) textWrap.style.width = '';
    if (stateText) stateText.textContent = nextState;
    text?.classList.remove('is-anim-morph', 'is-anim-pop');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        pill?.classList.add('is-visible');
      });
    });
  }
});

listen('overlay-hide', () => {
  pill?.classList.remove('is-visible');
  if (textWrap) textWrap.style.width = '';
  text?.classList.remove('is-anim-morph', 'is-anim-pop');
});

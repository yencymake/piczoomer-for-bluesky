function applyLocalization() {
  const i18n = typeof chrome !== 'undefined' ? chrome.i18n : null;
  if (!i18n || typeof i18n.getMessage !== 'function') return;

  if (typeof i18n.getUILanguage === 'function') {
    const uiLang = i18n.getUILanguage();
    if (uiLang) {
      document.documentElement.lang = uiLang;
    }
  }

  const nodes = document.querySelectorAll('[data-i18n]');
  for (const node of nodes) {
    const key = node.dataset.i18n;
    if (!key) continue;

    const localized = i18n.getMessage(key);
    if (localized) {
      node.textContent = localized;
    }
  }
}

document.addEventListener('DOMContentLoaded', applyLocalization);

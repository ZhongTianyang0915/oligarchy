import traditional from './traditional.js';
import english from './english.js';
import simplified from './simplified.js';

export const locale = ['zh-TW', 'zh-CN', 'en'].includes(localStorage.getItem('ui-language')) ?
  localStorage.getItem('ui-language') : 'zh-TW';
const dictionary = locale === 'en' ? english : locale === 'zh-CN' ? simplified : traditional;
export function tr(value, params) {
  if (typeof value === 'string' && value.includes('同步服務回應錯誤（HTTP ')) {
    const match = value.match(/同步服務回應錯誤（HTTP (\d+)）。$/);
    if (match) return tr('同步服務回應錯誤（HTTP {code}）。',{ code:match[1] });
  }
  const result = Object.hasOwn(dictionary, value) ? dictionary[value] : value;
  if (!params || typeof params !== 'object' || typeof result !== 'string') return result;
  return result.replace(/\{(\w+)\}/g, (token,key) => Object.hasOwn(params, key) ? String(params[key]) : token);
}

export function translateMarkup() {
  document.documentElement.lang = locale;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const value = node.data.trim();
    if (value && tr(value) !== value) node.data = node.data.replace(value, tr(value));
  }
  for (const element of document.querySelectorAll('[title], [aria-label], [placeholder]')) {
    for (const name of ['title', 'aria-label', 'placeholder']) {
      if (element.hasAttribute(name)) element.setAttribute(name, tr(element.getAttribute(name)));
    }
  }
}

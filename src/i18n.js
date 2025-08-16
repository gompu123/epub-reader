// Simple i18n for UI strings with English and Korean locales.

const locales = {
  en: {
    'app.title': 'EPUB Reader',
    'btn.open': 'Open EPUB',
    'btn.toc': 'TOC',
    'btn.pagination.page': 'Page',
    'btn.pagination.scroll': 'Scroll',
    'label.theme': 'Theme',
    'theme.dark': 'Dark',
    'theme.sepia': 'Sepia',
    'theme.light': 'Light',
    'label.font': 'Font',
    'font.publisher': 'Publisher',
    'font.serif': 'Serif',
    'font.sans': 'Sans-serif',
    'font.dyslexic': 'Dyslexic-friendly',
    'font.mono': 'Monospace',
    'btn.line.dec': 'LH-',
    'btn.line.inc': 'LH+',
    'btn.margin.dec': 'M-',
    'btn.margin.inc': 'M+',
    'btn.font.dec': 'A-',
    'btn.font.inc': 'A+',
    'btn.prev': '◀ Prev',
    'btn.next': 'Next ▶',
    'label.language': 'Language',
    'lang.en': 'English',
    'lang.ko': 'Korean',
    'label.addFont': 'Add Font',
    'label.translateEnable': 'Translate Content',
    'label.contentLang': 'Content Language',
    'label.glossary': 'Load Glossary',
    'label.provider': 'Provider',
    'provider.glossary': 'Glossary Only',
    'provider.openai': 'OpenAI (gpt-5-mini)',
    'provider.gemini': 'Gemini (2.5-flash-lite)',
    'label.openaiKey': 'OpenAI API Key',
    'label.openaiBase': 'OpenAI Base URL',
    'label.geminiKey': 'Gemini API Key',
    'toc.title': 'Table of contents',
    'footer.support': 'Supports EPUB 2.0 & 3.x (reflowable and basic fixed-layout)',
    'position.chapter': 'Chapter {n} of {total}',
    'position.page': 'Page {n} of {total}',
    'error.openFailed': 'Failed to open EPUB',
  },
  ko: {
    'app.title': 'EPUB 리더',
    'btn.open': 'EPUB 열기',
    'btn.toc': '목차',
    'btn.pagination.page': '페이지',
    'btn.pagination.scroll': '스크롤',
    'label.theme': '테마',
    'theme.dark': '다크',
    'theme.sepia': '세피아',
    'theme.light': '라이트',
    'label.font': '글꼴',
    'font.publisher': '퍼블리셔',
    'font.serif': '세리프',
    'font.sans': '산세리프',
    'font.dyslexic': '난독증 친화',
    'font.mono': '모노스페이스',
    'btn.line.dec': '줄간 -',
    'btn.line.inc': '줄간 +',
    'btn.margin.dec': '여백 -',
    'btn.margin.inc': '여백 +',
    'btn.font.dec': '글자 -',
    'btn.font.inc': '글자 +',
    'btn.prev': '◀ 이전',
    'btn.next': '다음 ▶',
    'label.language': '언어',
    'lang.en': '영어',
    'lang.ko': '한국어',
    'label.addFont': '글꼴 추가',
    'label.translateEnable': '콘텐츠 번역',
    'label.contentLang': '콘텐츠 언어',
    'label.glossary': '용어집 불러오기',
    'label.provider': '번역 제공자',
    'provider.glossary': '용어집만',
    'provider.openai': '오픈AI (gpt-5-mini)',
    'provider.gemini': '지멤니 (2.5-flash-lite)',
    'label.openaiKey': '오픈AI API 키',
    'label.openaiBase': '오픈AI 기본 URL',
    'label.geminiKey': '지멤니 API 키',
    'toc.title': '목차',
    'footer.support': 'EPUB 2.0 & 3.x 지원 (리플로어블 및 기본 고정 레이아웃)',
    'position.chapter': '{total}장 중 {n}장',
    'position.page': '{total}페이지 중 {n}페이지',
    'error.openFailed': 'EPUB 열기에 실패했습니다',
  }
};

let currentLang = detectLanguage();

function detectLanguage() {
  try {
    const saved = localStorage.getItem('epubReader:lang');
    if (saved && locales[saved]) return saved;
  } catch {}
  const nav = (navigator.language || 'en').slice(0, 2);
  return locales[nav] ? nav : 'en';
}

export function setLanguage(lang) {
  currentLang = locales[lang] ? lang : 'en';
  try { localStorage.setItem('epubReader:lang', currentLang); } catch {}
}

export function getLanguage() { return currentLang; }

export function t(key, vars) {
  const dict = locales[currentLang] || locales.en;
  const base = (dict[key] ?? locales.en[key] ?? key);
  if (!vars) return base;
  return base.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? `{${k}}`));
}

export function availableLanguages() {
  return Object.keys(locales);
}

import { useEffect, useSyncExternalStore } from 'react';

export type AppLanguage = 'ru' | 'en';
const storageKey = 'whoisit.language';
const changedEvent = 'whoisit:legal-language';

function readLanguage(): AppLanguage {
  const requested = new URLSearchParams(window.location.search).get('lang');
  if (requested === 'ru' || requested === 'en') return requested;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === 'ru' || saved === 'en') return saved;
  } catch { /* Private browsing may disable storage. */ }
  return window.navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

function subscribe(notify: () => void) {
  window.addEventListener(changedEvent, notify);
  window.addEventListener('storage', notify);
  window.addEventListener('popstate', notify);
  return () => {
    window.removeEventListener(changedEvent, notify);
    window.removeEventListener('storage', notify);
    window.removeEventListener('popstate', notify);
  };
}

function setLanguage(language: AppLanguage) {
  try { window.localStorage.setItem(storageKey, language); } catch { /* URL remains usable. */ }
  const url = new URL(window.location.href);
  url.searchParams.set('lang', language);
  window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(changedEvent));
}

export function useLanguage() {
  const language = useSyncExternalStore(subscribe, readLanguage, () => 'en' as AppLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    try { window.localStorage.setItem(storageKey, language); } catch { /* Storage is optional. */ }
  }, [language]);
  return { language, setLanguage };
}

export function LanguageSwitch() {
  const { language } = useLanguage();
  return <span role="group" aria-label={language === 'ru' ? 'Язык' : 'Language'} style={{ display: 'inline-flex', gap: 4 }}>
    {(['ru', 'en'] as const).map(value => <button key={value} type="button" aria-pressed={value === language}
      onClick={() => setLanguage(value)} aria-label={value === 'ru' ? 'Русский' : 'English'}
      style={{ color: value === language ? '#fff' : '#a7abad', background: value === language ? '#ffffff18' : 'transparent', border: '1px solid #ffffff30', borderRadius: 9, padding: '7px 10px', font: 'inherit', cursor: 'pointer' }}>
      {value.toUpperCase()}
    </button>)}
  </span>;
}

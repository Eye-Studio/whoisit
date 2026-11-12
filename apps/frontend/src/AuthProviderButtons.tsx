import { useEffect, useState } from 'react';
import AppleIcon from '@mui/icons-material/Apple';
import { useLanguage } from './i18n';
import googleLogo from './assets/auth/google-g.png';
import './auth-provider-buttons.css';

type Provider = { id: 'apple' | 'google' | 'vk' | 'yandex'; label: string };
type Props = { providers: readonly Provider[]; onSelect: (provider: Provider['id']) => void; linking?: boolean };
const names = { apple: 'Apple', google: 'Google', yandex: 'Яндекс ID', vk: 'VK ID' };

export function AuthProviderButtons({ providers, onSelect, linking = false }: Props) {
  const { language } = useLanguage();
  const ru = language === 'ru';
  const [pending, setPending] = useState<Provider['id'] | null>(null);
  useEffect(() => {
    // The browser may restore this very component from bfcache after OAuth/back.
    const reset = () => setPending(null);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  function select(id: Provider['id']) {
    if (pending) return;
    setPending(id);
    try { onSelect(id); } catch { setPending(null); }
  }
  return <div className={`identityOptions ${linking ? 'identityOptions--linking' : ''}`}>
    {!linking && <p className="identityIntro">{ru ? 'Войти или создать аккаунт' : 'Sign in or create an account'}</p>}
    <div className="identityButtons" aria-label={ru ? 'Способы входа' : 'Sign-in options'} aria-busy={pending != null}>
      {providers.map(provider => {
        const brand = !ru && provider.id === 'yandex' ? 'Yandex ID' : names[provider.id];
        const label = `${ru ? 'Продолжить с' : 'Continue with'} ${brand}`;
        return <button key={provider.id} type="button" className={`identityButton identityButton--${provider.id}`}
          disabled={pending != null} aria-label={linking ? `${ru ? 'Привязать' : 'Link'} ${brand}` : label}
          onClick={() => select(provider.id)}>
          <span className="identityIcon" aria-hidden="true"><ProviderLogo id={provider.id} /></span>
          <span className="identityLabel">{pending === provider.id ? (ru ? 'Подключаем…' : 'Connecting…') : label}</span>
          <span className="identityTrailing" aria-hidden="true">{pending === provider.id && <span className="identitySpinner" />}</span>
        </button>;
      })}
    </div>
    {!linking && <div className="identityDivider"><span>{ru ? 'или по номеру телефона' : 'or use your phone number'}</span></div>}
  </div>;
}

function ProviderLogo({ id }: { id: Provider['id'] }) {
  if (id === 'apple') return <AppleIcon />;
  if (id === 'google') return <img src={googleLogo} alt="" width="20" height="20" draggable={false} />;
  if (id === 'yandex') return <svg viewBox="0 0 40 40" focusable="false">
    <rect width="40" height="40" fill="#FC3F1D" rx="10" />
    <path fill="#fff" d="M22.776 31.5h4.178v-24h-6.078c-6.112 0-9.324 3.142-9.324 7.77 0 3.695 1.762 5.87 4.904 8.115L11 31.5h4.524l6.077-9.082-2.106-1.416c-2.555-1.726-3.799-3.073-3.799-5.974 0-2.555 1.796-4.282 5.215-4.282h1.864V31.5Z" />
  </svg>;
  return <svg viewBox="0 0 24 24" focusable="false">
    <rect width="24" height="24" rx="6" fill="#0077FF" />
    <path fill="#fff" d="M6.79 7.3H4.05c.13 6.24 3.25 9.99 8.72 9.99h.31v-3.57c2.01.2 3.53 1.67 4.14 3.57h2.84c-.78-2.84-2.83-4.41-4.11-5.01 1.28-.74 3.08-2.54 3.51-4.98h-2.58c-.56 1.98-2.22 3.78-3.8 3.95V7.3H10.5v6.92c-1.6-.4-3.62-2.34-3.71-6.92Z" />
  </svg>;
}

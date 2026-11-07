import { CSSProperties, useEffect } from 'react';
import './landing.css';
import { LanguageSwitch, useLanguage } from './i18n';

function StoreLinks({ language }: { language: 'ru' | 'en' }) {
  return (
    <div className="landingStores" aria-label={language === 'ru' ? 'Скачать приложение' : 'Download the app'}>
      <a className="landingStore" href="#download" aria-label={language === 'ru' ? 'Скачать Кто Там в App Store' : 'Download Whoisit on the App Store'}>
        <img src="/landing/app-store-badge.svg" alt={language === 'ru' ? 'Загрузите в App Store' : 'Download on the App Store'} />
      </a>
      <a className="landingStore" href="https://play.google.com/store/apps/details?id=ru.net.whoisit" target="_blank" rel="noreferrer" aria-label={language === 'ru' ? 'Скачать Кто Там в Google Play' : 'Get Whoisit on Google Play'}>
        <img src="/landing/google-play-badge.png" alt={language === 'ru' ? 'Доступно в Google Play' : 'Get it on Google Play'} />
      </a>
    </div>
  );
}

export function LandingPage() {
  const { language } = useLanguage();
  const ru = language === 'ru';
  useEffect(() => {
    document.body.classList.add('landingBody');
    document.documentElement.classList.add('landingRoot');
    const page = document.querySelector<HTMLElement>('.landingPage');
    const revealTargets = document.querySelectorAll<HTMLElement>('[data-reveal]');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('isVisible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.13, rootMargin: '0px 0px -7% 0px' });
    revealTargets.forEach((target) => observer.observe(target));

    let frame = 0;
    const updateScroll = () => {
      frame = 0;
      page?.style.setProperty('--landing-scroll', `${window.scrollY}`);
    };
    const onScroll = () => {
      if (!frame && !reduceMotion) frame = window.requestAnimationFrame(updateScroll);
    };
    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      document.body.classList.remove('landingBody');
      document.documentElement.classList.remove('landingRoot');
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <main className="landingPage">
      <div className="landingAtmosphere" aria-hidden="true">
        <div className="landingOrbLayer landingOrbLayerBack">
          <i style={{ '--x': '5%', '--y': '3%', '--size': '3px' } as CSSProperties} /><i style={{ '--x': '23%', '--y': '8%', '--size': '5px' } as CSSProperties} /><i style={{ '--x': '47%', '--y': '5%', '--size': '3px' } as CSSProperties} /><i style={{ '--x': '81%', '--y': '10%', '--size': '6px' } as CSSProperties} /><i style={{ '--x': '64%', '--y': '16%', '--size': '4px' } as CSSProperties} /><i style={{ '--x': '14%', '--y': '22%', '--size': '5px' } as CSSProperties} /><i style={{ '--x': '93%', '--y': '27%', '--size': '3px' } as CSSProperties} /><i style={{ '--x': '36%', '--y': '33%', '--size': '6px' } as CSSProperties} /><i style={{ '--x': '72%', '--y': '39%', '--size': '4px' } as CSSProperties} /><i style={{ '--x': '8%', '--y': '46%', '--size': '3px' } as CSSProperties} /><i style={{ '--x': '55%', '--y': '52%', '--size': '5px' } as CSSProperties} /><i style={{ '--x': '88%', '--y': '59%', '--size': '4px' } as CSSProperties} /><i style={{ '--x': '27%', '--y': '66%', '--size': '6px' } as CSSProperties} /><i style={{ '--x': '69%', '--y': '73%', '--size': '3px' } as CSSProperties} /><i style={{ '--x': '11%', '--y': '81%', '--size': '5px' } as CSSProperties} /><i style={{ '--x': '44%', '--y': '87%', '--size': '4px' } as CSSProperties} /><i style={{ '--x': '92%', '--y': '91%', '--size': '6px' } as CSSProperties} /><i style={{ '--x': '31%', '--y': '97%', '--size': '3px' } as CSSProperties} />
          {Array.from({ length: 30 }, (_, index) => <i key={`back-${index}`} style={{ '--x': `${(index * 37 + 11) % 97}%`, '--y': `${(index * 23 + 4) % 99}%`, '--size': `${2 + (index % 5)}px` } as CSSProperties} />)}
        </div>
        <div className="landingOrbLayer landingOrbLayerMid">
          <i style={{ '--x': '18%', '--y': '6%', '--size': '9px' } as CSSProperties} /><i style={{ '--x': '52%', '--y': '12%', '--size': '13px' } as CSSProperties} /><i style={{ '--x': '82%', '--y': '18%', '--size': '8px' } as CSSProperties} /><i style={{ '--x': '7%', '--y': '29%', '--size': '15px' } as CSSProperties} /><i style={{ '--x': '69%', '--y': '35%', '--size': '11px' } as CSSProperties} /><i style={{ '--x': '31%', '--y': '43%', '--size': '8px' } as CSSProperties} /><i style={{ '--x': '91%', '--y': '49%', '--size': '14px' } as CSSProperties} /><i style={{ '--x': '48%', '--y': '58%', '--size': '10px' } as CSSProperties} /><i style={{ '--x': '13%', '--y': '68%', '--size': '12px' } as CSSProperties} /><i style={{ '--x': '76%', '--y': '76%', '--size': '9px' } as CSSProperties} /><i style={{ '--x': '37%', '--y': '85%', '--size': '15px' } as CSSProperties} /><i style={{ '--x': '94%', '--y': '93%', '--size': '11px' } as CSSProperties} />
          {Array.from({ length: 22 }, (_, index) => <i key={`mid-${index}`} style={{ '--x': `${(index * 43 + 6) % 98}%`, '--y': `${(index * 29 + 9) % 99}%`, '--size': `${7 + (index * 3) % 10}px` } as CSSProperties} />)}
        </div>
        <div className="landingOrbLayer landingOrbLayerFront">
          <i style={{ '--x': '91%', '--y': '9%', '--size': '27px' } as CSSProperties} /><i style={{ '--x': '9%', '--y': '24%', '--size': '19px' } as CSSProperties} /><i style={{ '--x': '58%', '--y': '39%', '--size': '34px' } as CSSProperties} /><i style={{ '--x': '86%', '--y': '57%', '--size': '22px' } as CSSProperties} /><i style={{ '--x': '25%', '--y': '73%', '--size': '29px' } as CSSProperties} /><i style={{ '--x': '71%', '--y': '89%', '--size': '18px' } as CSSProperties} />
          {Array.from({ length: 12 }, (_, index) => <i key={`front-${index}`} style={{ '--x': `${(index * 47 + 3) % 96}%`, '--y': `${(index * 31 + 14) % 98}%`, '--size': `${17 + (index * 7) % 22}px` } as CSSProperties} />)}
        </div>
      </div>
      <header className="landingHeader">
        <a className="landingBrand" href="/" aria-label={ru ? 'Кто Там — главная' : 'Whoisit — home'}><img src="/landing/logo-kto-tam.png" alt="Кто Там" /></a>
        <nav aria-label={ru ? 'Основная навигация' : 'Main navigation'}>
          <a href="#calls">{ru ? 'Видеозвонки' : 'Video calls'}</a>
          <a href="#nearby">{ru ? 'Люди рядом' : 'Friends nearby'}</a>
          <a href="#privacy">{ru ? 'Приватность' : 'Privacy'}</a>
        </nav>
        <LanguageSwitch />
        <a className="landingWebLink" href="/web?login=1">{ru ? 'Войти' : 'Sign in'} <span>↗</span></a>
      </header>

      <section className="landingHero" data-reveal>
        <div className="landingHeroCopy landingRevealCopy">
          <span className="landingEyebrow">{ru ? 'Свои становятся ближе' : 'Your people feel closer'}</span>
          <h1>{ru ? <>Увиделись.<br />Нашлись.<br />Встретились.</> : <>See each other.<br />Find each other.<br />Meet up.</>}</h1>
          <p>{ru ? 'Видеозвонки и живая геопозиция для тех, кому есть что сказать друг другу не только в чате.' : 'Video calls and live location sharing for people who want to connect beyond text messages.'}</p>
          <StoreLinks language={language} />
          <a className="landingInlineWeb" href="/web">{ru ? 'или открыть в браузере' : 'or open in your browser'} <span>→</span></a>
        </div>
        <div className="landingArt landingHeroArt"><img src="/landing/hero-meeting.jpg" alt="Двое друзей выходят из экранов телефонов навстречу друг другу" /></div>
      </section>

      <section className="landingFeature landingFeatureCalls" id="calls" data-reveal>
        <div className="landingFeatureCopy landingRevealCopy">
          <span className="landingIndex">01 — {ru ? 'Видеозвонки' : 'Video calls'}</span>
          <h2>{ru ? <>Не переписывайся.<br />Позвони.</> : <>Less typing.<br />More talking.</>}</h2>
          <p>{ru ? 'Сразу видно настроение и слышно голос. Звонок остаётся с тобой в PiP и автоматически восстанавливается при нестабильной связи.' : 'See their mood and hear their voice. Calls stay with you in Picture in Picture and reconnect when the network becomes unstable.'}</p>
          <a href="/web">{ru ? 'Попробовать в веб‑версии' : 'Try the web app'} <span>→</span></a>
        </div>
        <div className="landingArt landingRevealArt"><img src="/landing/hero-calls.jpg" alt="Мультяшные друзья разговаривают по видеосвязи" /></div>
      </section>

      <section className="landingFeature landingFeatureNearby" id="nearby" data-reveal>
        <div className="landingFeatureCopy landingRevealCopy">
          <span className="landingIndex">02 — {ru ? 'Геовстречалка' : 'Meet nearby'}</span>
          <h2>{ru ? <>Вы рядом.<br />Пора увидеться.</> : <>You’re nearby.<br />Time to meet.</>}</h2>
          <p>{ru ? 'Карта показывает друзей неподалёку и помогает встретиться. Последнее место не теряется, а доступ к нему всегда контролируешь ты.' : 'The map shows nearby friends and helps you meet. Their last shared location stays useful, and you always control who can see yours.'}</p>
        </div>
        <div className="landingArt landingRevealArt"><img src="/landing/hero-nearby.jpg" alt="Двое друзей встречаются у общей точки на карте" /></div>
      </section>

      <section className="landingPrivacy" id="privacy" data-reveal>
        <p>{ru ? <>Не карта людей.<br /><b>Карта твоих людей.</b></> : <>Not a map of people.<br /><b>A map of your people.</b></>}</p>
        <div><span>{ru ? 'Только друзья' : 'Friends only'}</span><span>{ru ? 'Choose who can see you' : 'Selective visibility'}</span><span>{ru ? 'Можно выключить в любой момент' : 'Turn it off at any time'}</span></div>
      </section>

      <section className="landingFeedback" data-reveal>
        <span className="landingEyebrow">{ru ? 'Обратная связь' : 'Feedback'}</span>
        <h2>{ru ? <>Есть вопрос<br />или идея?</> : <>A question<br />or an idea?</>}</h2>
        <p>{ru ? 'Напиши нам о проблеме, предложении или просто расскажи, чего не хватает в «Кто Там».' : 'Tell us about a problem, share an idea, or let us know what Whoisit is missing.'}</p>
        <a href="/support">{ru ? 'Написать нам' : 'Contact us'} <span>→</span></a>
      </section>

      <section className="landingDownload" id="download" data-reveal>
        <div><span className="landingEyebrow">{ru ? 'Кто там?' : 'Who’s there?'}</span><h2>{ru ? 'Давай узнаем.' : 'Let’s find out.'}</h2></div>
        <StoreLinks language={language} />
        <a className="landingDownloadWeb" href="/web">{ru ? 'Открыть веб‑версию' : 'Open web app'}</a>
      </section>

      <footer className="landingFooter">
        <img src="/landing/logo-kto-tam.png" alt="Кто Там" />
        <div><a href="/privacy">{ru ? 'Конфиденциальность' : 'Privacy'}</a><a href="/terms">{ru ? 'Условия' : 'Terms'}</a><a href="/support">{ru ? 'Поддержка' : 'Support'}</a><a href="/account-deletion">{ru ? 'Удаление аккаунта' : 'Delete account'}</a></div>
        <small>© {new Date().getFullYear()} Кто Там</small>
      </footer>
    </main>
  );
}

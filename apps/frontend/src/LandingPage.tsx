import { CSSProperties, useEffect } from 'react';
import './landing.css';

function StoreLinks() {
  return (
    <div className="landingStores" aria-label="Скачать приложение">
      <a className="landingStore" href="#download" aria-label="Скачать Кто Там в App Store">
        <img src="/landing/app-store-badge.svg" alt="Загрузите в App Store" />
      </a>
      <a className="landingStore" href="https://play.google.com/store/apps/details?id=ru.net.whoisit" target="_blank" rel="noreferrer" aria-label="Скачать Кто Там в Google Play">
        <img src="/landing/google-play-badge.png" alt="Доступно в Google Play" />
      </a>
    </div>
  );
}

export function LandingPage() {
  useEffect(() => {
    document.body.classList.add('landingBody');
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
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <main className="landingPage">
      <div className="landingAtmosphere" aria-hidden="true">
        <div className="landingOrbLayer landingOrbLayerBack">
          <i style={{ '--x': '8%', '--y': '4%', '--size': '5px' } as CSSProperties} /><i style={{ '--x': '81%', '--y': '9%', '--size': '7px' } as CSSProperties} /><i style={{ '--x': '62%', '--y': '17%', '--size': '4px' } as CSSProperties} /><i style={{ '--x': '17%', '--y': '25%', '--size': '8px' } as CSSProperties} /><i style={{ '--x': '91%', '--y': '34%', '--size': '5px' } as CSSProperties} /><i style={{ '--x': '38%', '--y': '43%', '--size': '6px' } as CSSProperties} /><i style={{ '--x': '72%', '--y': '52%', '--size': '5px' } as CSSProperties} /><i style={{ '--x': '11%', '--y': '63%', '--size': '7px' } as CSSProperties} /><i style={{ '--x': '54%', '--y': '74%', '--size': '4px' } as CSSProperties} /><i style={{ '--x': '87%', '--y': '86%', '--size': '6px' } as CSSProperties} /><i style={{ '--x': '28%', '--y': '95%', '--size': '5px' } as CSSProperties} />
        </div>
        <div className="landingOrbLayer landingOrbLayerMid">
          <i style={{ '--x': '25%', '--y': '7%', '--size': '10px' } as CSSProperties} /><i style={{ '--x': '73%', '--y': '15%', '--size': '8px' } as CSSProperties} /><i style={{ '--x': '6%', '--y': '28%', '--size': '12px' } as CSSProperties} /><i style={{ '--x': '86%', '--y': '39%', '--size': '9px' } as CSSProperties} /><i style={{ '--x': '42%', '--y': '49%', '--size': '11px' } as CSSProperties} /><i style={{ '--x': '68%', '--y': '61%', '--size': '8px' } as CSSProperties} /><i style={{ '--x': '19%', '--y': '72%', '--size': '10px' } as CSSProperties} /><i style={{ '--x': '94%', '--y': '82%', '--size': '9px' } as CSSProperties} /><i style={{ '--x': '48%', '--y': '92%', '--size': '12px' } as CSSProperties} />
        </div>
        <div className="landingOrbLayer landingOrbLayerFront">
          <i style={{ '--x': '94%', '--y': '12%', '--size': '18px' } as CSSProperties} /><i style={{ '--x': '12%', '--y': '32%', '--size': '15px' } as CSSProperties} /><i style={{ '--x': '67%', '--y': '55%', '--size': '19px' } as CSSProperties} /><i style={{ '--x': '29%', '--y': '76%', '--size': '16px' } as CSSProperties} /><i style={{ '--x': '82%', '--y': '94%', '--size': '14px' } as CSSProperties} />
        </div>
      </div>
      <header className="landingHeader">
        <a className="landingBrand" href="/" aria-label="Кто Там — главная"><img src="/landing/logo-kto-tam.png" alt="Кто Там" /></a>
        <nav aria-label="Основная навигация">
          <a href="#calls">Видеозвонки</a>
          <a href="#nearby">Люди рядом</a>
          <a href="#privacy">Приватность</a>
        </nav>
        <a className="landingWebLink" href="/web">Открыть веб‑версию <span>↗</span></a>
      </header>

      <section className="landingHero" data-reveal>
        <div className="landingHeroCopy landingRevealCopy">
          <span className="landingEyebrow">Свои становятся ближе</span>
          <h1>Увиделись.<br />Нашлись.<br />Встретились.</h1>
          <p>Видеозвонки и живая геопозиция для тех, кому есть что сказать друг другу не только в чате.</p>
          <StoreLinks />
          <a className="landingInlineWeb" href="/web">или открыть в браузере <span>→</span></a>
        </div>
        <div className="landingArt landingHeroArt"><img src="/landing/hero-meeting.jpg" alt="Двое друзей выходят из экранов телефонов навстречу друг другу" /></div>
      </section>

      <section className="landingFeature landingFeatureCalls" id="calls" data-reveal>
        <div className="landingFeatureCopy landingRevealCopy">
          <span className="landingIndex">01 — Видеозвонки</span>
          <h2>Не переписывайся.<br />Позвони.</h2>
          <p>Сразу видно настроение и слышно голос. Звонок остаётся с тобой в PiP и восстанавливается, если сеть решила пошутить.</p>
          <a href="/web">Попробовать в веб‑версии <span>→</span></a>
        </div>
        <div className="landingArt landingRevealArt"><img src="/landing/hero-calls.jpg" alt="Мультяшные друзья разговаривают по видеосвязи" /></div>
      </section>

      <section className="landingFeature landingFeatureNearby" id="nearby" data-reveal>
        <div className="landingFeatureCopy landingRevealCopy">
          <span className="landingIndex">02 — Геовстречалка</span>
          <h2>Вы рядом.<br />Пора увидеться.</h2>
          <p>Карта показывает друзей неподалёку и помогает встретиться. Последнее место не теряется, а доступ к нему всегда контролируешь ты.</p>
        </div>
        <div className="landingArt landingRevealArt"><img src="/landing/hero-nearby.jpg" alt="Двое друзей встречаются у общей точки на карте" /></div>
      </section>

      <section className="landingPrivacy" id="privacy" data-reveal>
        <p>Не карта людей.<br /><b>Карта твоих людей.</b></p>
        <div><span>Только друзья</span><span>Выборочная видимость</span><span>Можно выключить в любой момент</span></div>
      </section>

      <section className="landingDownload" id="download" data-reveal>
        <div><span className="landingEyebrow">Кто там?</span><h2>Давай узнаем.</h2></div>
        <StoreLinks />
        <a className="landingDownloadWeb" href="/web">Открыть веб‑версию</a>
      </section>

      <footer className="landingFooter">
        <img src="/landing/logo-kto-tam.png" alt="Кто Там" />
        <div><a href="/privacy">Конфиденциальность</a><a href="/terms">Условия</a><a href="/support">Поддержка</a><a href="/account-deletion">Удаление аккаунта</a></div>
        <small>© {new Date().getFullYear()} Кто Там</small>
      </footer>
    </main>
  );
}

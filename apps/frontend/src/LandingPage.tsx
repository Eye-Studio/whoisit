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

      <section className="landingFeedback" data-reveal>
        <span className="landingEyebrow">Обратная связь</span>
        <h2>Есть вопрос<br />или идея?</h2>
        <p>Напиши нам о проблеме, предложении или просто расскажи, чего не хватает в «Кто Там».</p>
        <a href="/support">Написать нам <span>→</span></a>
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

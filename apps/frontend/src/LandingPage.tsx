import { useEffect } from 'react';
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
    return () => document.body.classList.remove('landingBody');
  }, []);

  return (
    <main className="landingPage">
      <header className="landingHeader">
        <a className="landingBrand" href="/" aria-label="Кто Там — главная"><img src="/landing/logo-kto-tam.png" alt="Кто Там" /></a>
        <nav aria-label="Основная навигация">
          <a href="#calls">Видеозвонки</a>
          <a href="#nearby">Люди рядом</a>
          <a href="#privacy">Приватность</a>
        </nav>
        <a className="landingWebLink" href="/web">Открыть веб‑версию <span>↗</span></a>
      </header>

      <section className="landingHero">
        <div className="landingHeroCopy">
          <span className="landingEyebrow">Свои становятся ближе</span>
          <h1>Увиделись.<br />Нашлись.<br />Встретились.</h1>
          <p>Видеозвонки и живая геопозиция для тех, кому есть что сказать друг другу не только в чате.</p>
          <StoreLinks />
          <a className="landingInlineWeb" href="/web">или открыть в браузере <span>→</span></a>
        </div>
        <img className="landingHeroArt" src="/landing/hero-meeting.jpg" alt="Двое друзей выходят из экранов телефонов навстречу друг другу" />
      </section>

      <section className="landingFeature landingFeatureCalls" id="calls">
        <div className="landingFeatureCopy">
          <span className="landingIndex">01 — Видеозвонки</span>
          <h2>Не переписывайся.<br />Позвони.</h2>
          <p>Сразу видно настроение и слышно голос. Звонок остаётся с тобой в PiP и восстанавливается, если сеть решила пошутить.</p>
          <a href="/web">Попробовать в веб‑версии <span>→</span></a>
        </div>
        <img src="/landing/hero-calls.jpg" alt="Мультяшные друзья разговаривают по видеосвязи" />
      </section>

      <section className="landingFeature landingFeatureNearby" id="nearby">
        <div className="landingFeatureCopy">
          <span className="landingIndex">02 — Геовстречалка</span>
          <h2>Вы рядом.<br />Пора увидеться.</h2>
          <p>Карта показывает друзей неподалёку и помогает встретиться. Последнее место не теряется, а доступ к нему всегда контролируешь ты.</p>
        </div>
        <img src="/landing/hero-nearby.jpg" alt="Двое друзей встречаются у общей точки на карте" />
      </section>

      <section className="landingPrivacy" id="privacy">
        <p>Не карта людей.<br /><b>Карта твоих людей.</b></p>
        <div><span>Только друзья</span><span>Выборочная видимость</span><span>Можно выключить в любой момент</span></div>
      </section>

      <section className="landingDownload" id="download">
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

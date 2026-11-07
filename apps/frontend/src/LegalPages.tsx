import { CSSProperties, FormEvent, useEffect, useState } from 'react';
import { AppLanguage, LanguageSwitch, useLanguage } from './LegalLanguage';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || window.location.origin;

export type LegalPageKind = 'privacy' | 'terms' | 'support' | 'account-deletion';

const updated = { ru: '5 августа 2026 года', en: 'August 5, 2026' };
const privacyUpdated = { ru: '8 сентября 2026 года', en: 'September 8, 2026' };

export function LegalPage({ kind }: { kind: LegalPageKind }) {
  const { language } = useLanguage();
  const ru = language === 'ru';
  return <main className="legalPage">
    <div className="legalAtmosphere" aria-hidden="true">
      {Array.from({ length: 28 }, (_, index) => <i key={index} style={{ '--x': `${(index * 37 + 7) % 97}%`, '--y': `${(index * 23 + 5) % 96}%`, '--size': `${3 + (index * 5) % 15}px`, '--opacity': `${.05 + (index % 5) * .025}` } as CSSProperties} />)}
    </div>
    <nav className="legalNav">
      <a className="legalBrand" href="/" aria-label={ru ? 'Кто Там — главная' : 'Whoisit — home'}><img src="/landing/logo-kto-tam.png" alt="Кто Там" /></a>
      <div><a href="/privacy">{ru ? 'Конфиденциальность' : 'Privacy'}</a><a href="/terms">{ru ? 'Условия' : 'Terms'}</a><a href="/support">{ru ? 'Поддержка' : 'Support'}</a><LanguageSwitch /></div>
    </nav>
    {kind === 'privacy' && <Privacy language={language} />}
    {kind === 'terms' && <Terms language={language} />}
    {kind === 'support' && <SupportForm language={language} />}
    {kind === 'account-deletion' && <AccountDeletion language={language} />}
    <footer className="legalFooter"><span>© {new Date().getFullYear()} Кто Там</span><a href="/web">{ru ? 'Открыть веб‑версию' : 'Open web app'} →</a></footer>
  </main>;
}

function FeedbackCallout({ language }: { language: AppLanguage }) {
  const ru = language === 'ru';
  return <aside className="legalFeedback">
    <span>{ru ? 'Обратная связь' : 'Feedback'}</span>
    <h2>{ru ? 'Остался вопрос?' : 'Still have a question?'}</h2>
    <p>{ru ? 'Расскажи, что непонятно или что можно сделать лучше. Мы читаем каждое обращение.' : 'Tell us what is unclear or what we can improve. We read every message.'}</p>
    <a href="/support">{ru ? 'Написать нам' : 'Contact us'} <b>→</b></a>
  </aside>;
}

function Privacy({ language }: { language: AppLanguage }) {
  if (language === 'en') return <article className="legalCard">
    <h1>Privacy Policy</h1><p className="legalUpdated">Updated: {privacyUpdated.en}</p>
    <p>This policy explains how Whoisit, operated by the developer freefaint, processes data. You can contact us through the <a href="/support">support form</a>.</p>
    <h2>Data we process</h2>
    <ul>
      <li>Account data received from your chosen sign-in provider: provider identifier, name, email address, and profile photo when provided.</li>
      <li>Your profile, friend relationships and requests, blocks, reports, and call event history. The service does not record or store call audio or video.</li>
      <li>When you voluntarily search contacts, phone numbers are sent securely for matching, normalized, and compared using a one-way hash. We do not retain your full address book.</li>
      <li>APNs, PushKit, or Firebase Cloud Messaging tokens used to deliver notifications and incoming calls.</li>
      <li>Technical data required for security and operation, including IP address, device type, diagnostics, requests, and connection logs.</li>
      <li>Precise location only after you separately opt in. You choose whether all friends or selected friends can see it. Turning sharing off stops transmission and removes your stored coordinate from the server.</li>
      <li>Your email address and message if you contact support.</li>
    </ul>
    <h2>Location and enhanced location mode</h2>
    <p>Location sharing is always optional and requires your explicit consent plus the relevant system permission. “Refine my location” is a separate opt-in mode for more frequent background updates. The app asks for “Always” or “Allow all the time” access only after you enable this feature. It may use more battery and the operating system may show a persistent location indicator or notification. You can disable the mode or all sharing at any time. Location updates cannot be guaranteed after force quit, power off, permission withdrawal, loss of precise-location access, or loss of network connectivity.</p>
    <h2>Camera, microphone, and calls</h2>
    <p>Access is requested when needed for a call. Media is encrypted and sent to the other participant using WebRTC; when a direct connection is unavailable, traffic may be relayed through a TURN server. We do not use camera or microphone data for advertising and do not record call contents.</p>
    <p>On iOS, after camera permission has been granted, ARKit may also use the camera while the animated dot background is visible, to track your phone's movement. These AR camera images are processed locally, are not stored by the service, and are not transmitted to other users. The system camera indicator may therefore appear outside a call. AR tracking pauses when the app displays incoming video or is no longer active.</p>
    <h2>Purposes and recipients</h2>
    <p>We use data for sign-in, profiles, finding known contacts, calls, the friends map, notifications, security, blocking, reports, and support. These functions rely on hosting and TURN infrastructure, Apple APNs/PushKit, Google Firebase Cloud Messaging, and your selected sign-in providers. Maps use Apple MapKit on iOS and Yandex MapKit on Android; the provider may process map requests, IP address, device information, and location under its own privacy terms. We do not sell personal data or use it for cross-service advertising tracking.</p>
    <p>When you choose VK ID sign-in on iOS, the VK ID SDK processes the profile details you authorize and a device identifier needed for authentication. VK also receives interactions with the sign-in interface for login analytics. These SDK interactions are separate from call contents: Whoisit does not send call audio, video, or friends' locations to VK ID. Other sign-in methods remain available.</p>
    <h2>Retention and deletion</h2>
    <p>Account data is retained while the account exists. You can delete your account and associated personal data inside the app or submit a <a href="/account-deletion">web deletion request</a>. Limited records may be retained where required for security, support, or legal compliance.</p>
    <h2>Your choices and security</h2>
    <p>You can revoke system permissions, block or report another user, and request deletion. App-server traffic uses HTTPS and WebRTC media is encrypted. No safeguard eliminates all risk.</p>
    <h2>Age</h2><p>The service is for people aged 18 or older and is not intended for children. If you believe a child submitted data, contact support so we can remove it.</p>
    <FeedbackCallout language={language} />
  </article>;
  return <article className="legalCard">
    <h1>Политика конфиденциальности</h1><p className="legalUpdated">Обновлено: {privacyUpdated.ru}</p>
    <p>Эта политика описывает обработку данных сервисом «Кто Там» (Whoisit), которым управляет разработчик freefaint. Вопросы о данных можно отправить через <a href="/support">форму поддержки</a>.</p>
    <h2>Какие данные обрабатываются</h2>
    <ul>
      <li>Данные аккаунта от выбранного способа входа: идентификатор провайдера, имя, email и аватар, если провайдер их передал.</li>
      <li>Профиль, связи между друзьями, заявки, блокировки, жалобы и история факта звонков. Аудио и видео звонков не записываются и не сохраняются сервисом.</li>
      <li>При добровольном поиске друзей по контактам номера передаются защищённому серверу для сопоставления, нормализуются и сравниваются по необратимому хэшу. Адресная книга целиком не сохраняется.</li>
      <li>Токены APNs, PushKit или Firebase Cloud Messaging для доставки уведомлений и входящих звонков.</li>
      <li>Технические данные, необходимые для безопасности и работы сервиса: IP-адрес, тип устройства, диагностические записи запросов и сетевого соединения.</li>
      <li>Точная геопозиция — только после отдельного добровольного включения функции. Координата показывается всем друзьям либо выбранным пользователем друзьям и удаляется с сервера при выключении трансляции.</li>
      <li>Email и текст обращения, если пользователь сам отправил запрос в поддержку.</li>
    </ul>
    <h2>Геопозиция и режим «Уточнять моё положение»</h2>
    <p>Трансляция геопозиции всегда добровольна и включается только с явного согласия пользователя и после выдачи системного разрешения. «Уточнять моё положение» — отдельный добровольный режим более частого обновления в фоне. Разрешение «Всегда» или «Разрешить в любом режиме» запрашивается только после включения этой функции. Режим может сильнее расходовать батарею, а система может показывать постоянный индикатор или уведомление геолокации. Его и всю трансляцию можно выключить в любой момент. Обновления не гарантируются после принудительного закрытия приложения, выключения телефона, отзыва разрешения или точной геопозиции и при отсутствии сети.</p>
    <h2>Камера, микрофон и звонки</h2>
    <p>Доступ запрашивается непосредственно для звонка. Медиа передаётся собеседнику по защищённому WebRTC-соединению; когда прямое соединение невозможно, трафик может проходить через TURN-сервер. Сервис не использует камеру или микрофон для рекламы и не записывает содержание звонков.</p>
    <p>В iOS после выдачи разрешения ARKit также может использовать камеру, пока виден анимированный фон с точками, для отслеживания движения телефона. Эти изображения обрабатываются только на устройстве, не сохраняются сервисом и не передаются другим пользователям. Поэтому системный индикатор камеры может появляться вне звонка. AR-слежение приостанавливается при показе входящего видео и когда приложение неактивно.</p>
    <h2>Цели и получатели</h2>
    <p>Данные используются для входа, профиля, поиска знакомых, звонков, карты друзей, уведомлений, безопасности, блокировок, рассмотрения жалоб и поддержки. Для этих функций задействуются инфраструктура хостинга и TURN, Apple APNs/PushKit, Google Firebase Cloud Messaging и выбранные пользователем провайдеры входа. Карты используют Apple MapKit в iOS и Yandex MapKit в Android; поставщик карты может обрабатывать запросы карт, IP-адрес, сведения об устройстве и геолокацию согласно своей политике конфиденциальности. Данные не продаются и не используются для межсервисного рекламного отслеживания.</p>
    <p>При выборе входа через VK ID в iOS пакет VK ID SDK обрабатывает разрешённые вами данные профиля и идентификатор устройства, необходимый для авторизации. VK также получает сведения о взаимодействии с интерфейсом входа для аналитики авторизации. Эти события не являются содержимым звонков: «Кто Там» не передаёт в VK ID аудио, видео звонков или местоположение друзей. Можно выбрать другой доступный способ входа.</p>
    <h2>Хранение и удаление</h2>
    <p>Данные аккаунта хранятся, пока аккаунт существует. Пользователь может удалить аккаунт и связанные персональные данные внутри приложения. Доступен также <a href="/account-deletion">веб-запрос на удаление</a>. Ограниченные записи могут сохраняться, когда это необходимо для безопасности, обработки обращения или исполнения закона.</p>
    <h2>Права и безопасность</h2>
    <p>Пользователь может отозвать системные разрешения, заблокировать другого пользователя, отправить жалобу и запросить удаление. Передача между приложением и сервером защищена HTTPS; медиасоединения WebRTC шифруются. Ни один способ защиты не исключает риск полностью.</p>
    <h2>Возраст</h2>
    <p>Сервис предназначен только для лиц 18 лет и старше и не предназначен для детей. Если стало известно, что ребёнок передал данные, сообщите через поддержку для их удаления.</p>
    <FeedbackCallout language={language} />
  </article>;
}

function Terms({ language }: { language: AppLanguage }) {
  if (language === 'en') return <article className="legalCard">
    <h1>Terms of Use</h1><p className="legalUpdated">Version dated {updated.en}</p>
    <p>By using Whoisit, you confirm that you are at least 18 years old and accept these terms and the <a href="/privacy">Privacy Policy</a>.</p>
    <h2>Purpose</h2><p>The mobile apps provide audio and video calls between identified users who have mutually added each other as friends, plus optional friend location sharing. You are responsible for whom you add and for your conduct.</p>
    <h2>Prohibited conduct and content</h2>
    <ul><li>Nudity, sexual content, or exploitation or sexualization of minors.</li><li>Threats, bullying, harassment, hate, violence, or dangerous acts.</li><li>Fraud, spam, impersonation, or illegal goods or services.</li><li>Privacy, copyright, or other rights violations; recording or distributing a call without required consent.</li><li>Attempts to bypass blocks, restrictions, security controls, or disrupt the service.</li></ul>
    <h2>Moderation</h2><p>Use the separate Report and Block actions. Administrators review reports and may restrict access to protect users or comply with law. Contact local emergency services if there is immediate danger.</p>
    <h2>Location sharing</h2><p>Sharing location is voluntary. You control whether all friends or selected friends can see it and may disable it at any time. Enhanced background location requires separate consent and system permission and may increase battery use.</p>
    <h2>Account and availability</h2><p>Do not share account access. The service is provided as available; network, notification, and WebRTC operation may be interrupted. You may stop using the service and delete your account in the app.</p>
    <h2>Changes</h2><p>When terms change materially, the app may request fresh acceptance. Continuing after accepting a new version means you agree to it.</p>
    <FeedbackCallout language={language} />
  </article>;
  return <article className="legalCard">
    <h1>Условия использования</h1><p className="legalUpdated">Версия от {updated.ru}</p>
    <p>Используя «Кто Там», пользователь подтверждает возраст не менее 18 лет и принимает эти условия и <a href="/privacy">политику конфиденциальности</a>.</p>
    <h2>Назначение сервиса</h2>
    <p>Мобильные приложения предназначены для аудио- и видеозвонков между идентифицированными пользователями, которые добавили друг друга в друзья. Пользователь отвечает за людей, которых добавляет, и за своё поведение во время общения.</p>
    <h2>Запрещённое поведение и материалы</h2>
    <ul>
      <li>Нагота, сексуальные материалы, эксплуатация или сексуализация несовершеннолетних.</li>
      <li>Угрозы, травля, преследование, ненависть, насилие и демонстрация опасных действий.</li>
      <li>Мошенничество, спам, выдача себя за другого человека и незаконные товары или услуги.</li>
      <li>Нарушение частной жизни, авторских и иных прав; запись или распространение звонка без необходимых согласий.</li>
      <li>Попытки обойти блокировки, ограничения, безопасность или вмешаться в работу сервиса.</li>
    </ul>
    <h2>Модерация</h2>
    <p>Используйте отдельные действия «Пожаловаться» и «Заблокировать». Жалобы рассматриваются администратором; доступ к сервису или функциям может быть ограничен без предварительного уведомления ради безопасности пользователей и соблюдения закона. При непосредственной опасности обращайтесь в местные экстренные службы.</p>
    <h2>Аккаунт и доступность</h2>
    <p>Трансляция геопозиции добровольна. Пользователь выбирает, каким друзьям она видна, и может выключить её в любой момент. Режим уточнения положения в фоне требует отдельного согласия и системного разрешения и может сильнее расходовать батарею.</p>
    <p>Не передавайте доступ к аккаунту другим людям. Сервис предоставляется по мере доступности; работа сети, уведомлений и WebRTC не гарантируется без перебоев. Пользователь может прекратить использование и удалить аккаунт в приложении.</p>
    <h2>Изменения</h2>
    <p>При существенном обновлении условий приложение может запросить новое согласие. Продолжение использования после принятия новой версии означает согласие с ней.</p>
    <FeedbackCallout language={language} />
  </article>;
}

function SupportForm({ deletion = false, language }: { deletion?: boolean; language: AppLanguage }) {
  const ru = language === 'ru';
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState(deletion ? (ru ? 'Удаление аккаунта' : 'Account deletion') : '');
  const [message, setMessage] = useState(deletion ? (ru ? 'Прошу удалить мой аккаунт и связанные данные. Способ входа и данные для идентификации аккаунта: ' : 'Please delete my account and associated data. Sign-in method and details needed to identify my account: ') : '');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  useEffect(() => {
    if (!deletion) return;
    const subjects = ['Удаление аккаунта', 'Account deletion'];
    const messages = ['Прошу удалить мой аккаунт и связанные данные. Способ входа и данные для идентификации аккаунта: ', 'Please delete my account and associated data. Sign-in method and details needed to identify my account: '];
    setSubject(previous => subjects.includes(previous) ? subjects[ru ? 0 : 1] : previous);
    setMessage(previous => messages.includes(previous) ? messages[ru ? 0 : 1] : previous);
  }, [deletion, ru]);

  async function submit(event: FormEvent) {
    event.preventDefault(); setState('sending');
    try {
      const res = await fetch(`${BACKEND_URL}/api/support`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ email, subject, message, website: '' }),
      });
      setState(res.ok ? 'sent' : 'error');
    } catch { setState('error'); }
  }

  return <article className="legalCard">
    <span className="legalEyebrow">{deletion ? (ru ? 'Управление данными' : 'Data management') : (ru ? 'Обратная связь' : 'Feedback')}</span>
    <h1>{deletion ? (ru ? 'Запрос на удаление аккаунта' : 'Account deletion request') : (ru ? 'Поддержка' : 'Support')}</h1>
    <p>{deletion ? (ru ? 'Быстрее всего удалить аккаунт внутри приложения: Профиль → Удалить аккаунт. Если доступа к приложению нет, отправьте запрос ниже.' : 'The fastest way to delete your account is in the app: Profile → Delete account. If you cannot access the app, submit the request below.') : (ru ? 'Опишите проблему или вопрос. Для ответа укажите действующий email.' : 'Describe your issue or question and provide a working email address for our reply.')}</p>
    {state === 'sent' ? <div className="supportSuccess">{ru ? 'Запрос отправлен. Сохраните страницу и ожидайте ответ на указанный email.' : 'Request sent. Please keep this page and wait for a reply at the email address provided.'}</div> : <form className="supportForm" onSubmit={submit}>
      <label>Email<input type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <label>{ru ? 'Тема' : 'Subject'}<input required minLength={3} maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label>{ru ? 'Сообщение' : 'Message'}<textarea required minLength={10} maxLength={4000} rows={8} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <label className="supportHoneypot" aria-hidden="true">{ru ? 'Сайт' : 'Website'}<input tabIndex={-1} autoComplete="off" name="website" /></label>
      {state === 'error' && <div className="authError">{ru ? 'Не удалось отправить. Проверьте поля и попробуйте ещё раз.' : 'Could not send your request. Check the fields and try again.'}</div>}
      <button type="submit" disabled={state === 'sending'}>{state === 'sending' ? (ru ? 'Отправляем…' : 'Sending…') : (ru ? 'Отправить' : 'Send')}</button>
    </form>}
    {!deletion && <p><a href="/account-deletion">{ru ? 'Удаление аккаунта и данных' : 'Delete account and data'}</a></p>}
  </article>;
}

function AccountDeletion({ language }: { language: AppLanguage }) { return <SupportForm deletion language={language} />; }

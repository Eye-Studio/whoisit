import { CSSProperties, FormEvent, useState } from 'react';

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL || window.location.origin;

export type LegalPageKind = 'privacy' | 'terms' | 'support' | 'account-deletion';

const updated = '5 августа 2026 года';

export function LegalPage({ kind }: { kind: LegalPageKind }) {
  return <main className="legalPage">
    <div className="legalAtmosphere" aria-hidden="true">
      {Array.from({ length: 28 }, (_, index) => <i key={index} style={{ '--x': `${(index * 37 + 7) % 97}%`, '--y': `${(index * 23 + 5) % 96}%`, '--size': `${3 + (index * 5) % 15}px`, '--opacity': `${.05 + (index % 5) * .025}` } as CSSProperties} />)}
    </div>
    <nav className="legalNav">
      <a className="legalBrand" href="/" aria-label="Кто Там — главная"><img src="/landing/logo-kto-tam.png" alt="Кто Там" /></a>
      <div><a href="/privacy">Конфиденциальность</a><a href="/terms">Условия</a><a href="/support">Поддержка</a></div>
    </nav>
    {kind === 'privacy' && <Privacy />}
    {kind === 'terms' && <Terms />}
    {kind === 'support' && <SupportForm />}
    {kind === 'account-deletion' && <AccountDeletion />}
    <footer className="legalFooter"><span>© {new Date().getFullYear()} Кто Там</span><a href="/web">Открыть веб‑версию →</a></footer>
  </main>;
}

function FeedbackCallout() {
  return <aside className="legalFeedback">
    <span>Обратная связь</span>
    <h2>Остался вопрос?</h2>
    <p>Расскажи, что непонятно или что можно сделать лучше. Мы читаем каждое обращение.</p>
    <a href="/support">Написать нам <b>→</b></a>
  </aside>;
}

function Privacy() {
  return <article className="legalCard">
    <h1>Политика конфиденциальности</h1><p className="legalUpdated">Обновлено: {updated}</p>
    <p>Эта политика описывает обработку данных сервисом «Кто Там» (Whoisit), которым управляет разработчик freefaint. Вопросы о данных можно отправить через <a href="/support">форму поддержки</a>.</p>
    <h2>Какие данные обрабатываются</h2>
    <ul>
      <li>Данные аккаунта от выбранного способа входа: идентификатор провайдера, имя, email и аватар, если провайдер их передал.</li>
      <li>Профиль, связи между друзьями, заявки, блокировки, жалобы и история факта звонков. Аудио и видео звонков не записываются и не сохраняются сервисом.</li>
      <li>При добровольном поиске друзей по контактам номера передаются защищённому серверу для сопоставления, нормализуются и сравниваются по необратимому хэшу. Адресная книга целиком не сохраняется.</li>
      <li>Токены APNs, PushKit или Firebase Cloud Messaging для доставки уведомлений и входящих звонков.</li>
      <li>Технические данные, необходимые для безопасности и работы сервиса: IP-адрес, тип устройства, диагностические записи запросов и сетевого соединения.</li>
      <li>Точная геопозиция — только после отдельного добровольного включения функции. Координата показывается всем друзьям либо выбранным пользователем друзьям в радиусе 3 км и удаляется с сервера при выключении трансляции.</li>
      <li>Email и текст обращения, если пользователь сам отправил запрос в поддержку.</li>
    </ul>
    <h2>Камера, микрофон и звонки</h2>
    <p>Доступ запрашивается непосредственно для звонка. Медиа передаётся собеседнику по защищённому WebRTC-соединению; когда прямое соединение невозможно, трафик может проходить через TURN-сервер. Сервис не использует камеру или микрофон для рекламы и не записывает содержание звонков.</p>
    <h2>Цели и получатели</h2>
    <p>Данные используются для входа, профиля, поиска знакомых, звонков, карты друзей, уведомлений, безопасности, блокировок, рассмотрения жалоб и поддержки. Для этих функций задействуются инфраструктура хостинга и TURN, Apple APNs/PushKit, Google Firebase Cloud Messaging, Yandex MapKit и выбранные пользователем провайдеры входа. При открытии карты Яндекс может обрабатывать IP-адрес, идентификатор устройства и геолокацию согласно своим условиям. Данные не продаются и не используются для межсервисного рекламного отслеживания.</p>
    <h2>Хранение и удаление</h2>
    <p>Данные аккаунта хранятся, пока аккаунт существует. Пользователь может удалить аккаунт и связанные персональные данные внутри приложения. Доступен также <a href="/account-deletion">веб-запрос на удаление</a>. Ограниченные записи могут сохраняться, когда это необходимо для безопасности, обработки обращения или исполнения закона.</p>
    <h2>Права и безопасность</h2>
    <p>Пользователь может отозвать системные разрешения, заблокировать другого пользователя, отправить жалобу и запросить удаление. Передача между приложением и сервером защищена HTTPS; медиасоединения WebRTC шифруются. Ни один способ защиты не исключает риск полностью.</p>
    <h2>Возраст</h2>
    <p>Сервис предназначен только для лиц 18 лет и старше и не предназначен для детей. Если стало известно, что ребёнок передал данные, сообщите через поддержку для их удаления.</p>
    <FeedbackCallout />
  </article>;
}

function Terms() {
  return <article className="legalCard">
    <h1>Условия использования</h1><p className="legalUpdated">Версия от {updated}</p>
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
    <p>Не передавайте доступ к аккаунту другим людям. Сервис предоставляется по мере доступности; работа сети, уведомлений и WebRTC не гарантируется без перебоев. Пользователь может прекратить использование и удалить аккаунт в приложении.</p>
    <h2>Изменения</h2>
    <p>При существенном обновлении условий приложение может запросить новое согласие. Продолжение использования после принятия новой версии означает согласие с ней.</p>
    <FeedbackCallout />
  </article>;
}

function SupportForm({ deletion = false }: { deletion?: boolean }) {
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState(deletion ? 'Удаление аккаунта' : '');
  const [message, setMessage] = useState(deletion ? 'Прошу удалить мой аккаунт и связанные данные. Способ входа и данные для идентификации аккаунта: ' : '');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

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
    <span className="legalEyebrow">{deletion ? 'Управление данными' : 'Обратная связь'}</span>
    <h1>{deletion ? 'Запрос на удаление аккаунта' : 'Поддержка'}</h1>
    <p>{deletion ? 'Быстрее всего удалить аккаунт внутри приложения: Профиль → Удалить аккаунт. Если доступа к приложению нет, отправьте запрос ниже.' : 'Опишите проблему или вопрос. Для ответа укажите действующий email.'}</p>
    {state === 'sent' ? <div className="supportSuccess">Запрос отправлен. Сохраните страницу и ожидайте ответ на указанный email.</div> : <form className="supportForm" onSubmit={submit}>
      <label>Email<input type="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <label>Тема<input required minLength={3} maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label>Сообщение<textarea required minLength={10} maxLength={4000} rows={8} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
      <label className="supportHoneypot" aria-hidden="true">Сайт<input tabIndex={-1} autoComplete="off" name="website" /></label>
      {state === 'error' && <div className="authError">Не удалось отправить. Проверьте поля и попробуйте ещё раз.</div>}
      <button type="submit" disabled={state === 'sending'}>{state === 'sending' ? 'Отправляем…' : 'Отправить'}</button>
    </form>}
    {!deletion && <p><a href="/account-deletion">Удаление аккаунта и данных</a></p>}
  </article>;
}

function AccountDeletion() { return <SupportForm deletion />; }

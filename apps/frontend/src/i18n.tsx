import { createContext, PropsWithChildren, useContext, useEffect, useMemo, useState } from 'react';

export type AppLanguage = 'ru' | 'en';

const STORAGE_KEY = 'whoisit.language';

function initialLanguage(): AppLanguage {
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved === 'ru' || saved === 'en') return saved;
  return window.navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

const LanguageContext = createContext<{ language: AppLanguage; setLanguage: (value: AppLanguage) => void }>({
  language: 'ru',
  setLanguage: () => undefined,
});

const en: Record<string, string> = {
  'Вход не завершён. Попробуйте ещё раз.': 'Sign-in was not completed. Please try again.',
  'Правила Кто Там · 18+': 'Whoisit rules · 18+',
  'Соглашаюсь на обработку персональных данных': 'I consent to the processing of my personal data',
  'Соглашаюсь на маркетинговые коммуникации': 'I agree to receive marketing communications',
  'Необязательно. Отказ не ограничивает использование приложения.': 'Optional. Declining does not restrict access to the app.',
  'Мне исполнилось 18 лет': 'I am 18 or older',
  'Нажимая «Принять и продолжить», вы принимаете условия': 'By tapping Accept and continue, you agree to the',
  'пользовательского соглашения': 'Terms of Use',
  'Принять и продолжить': 'Accept and continue',
  'Не удалось сохранить согласия. Попробуйте ещё раз.': 'Could not save your choices. Please try again.',
  'Войти': 'Sign in', 'Вход': 'Sign in', 'Профиль': 'Profile', 'Друзья': 'Friends', 'Мои друзья': 'My friends',
  'Аккаунт': 'Account', 'Готово': 'Done', 'Закрыть': 'Close', 'Отмена': 'Cancel', 'Удалить': 'Delete', 'Выйти': 'Sign out',
  'Сохранить': 'Save', 'Сохранить профиль': 'Save profile', 'Личные данные': 'Personal details', 'Имя': 'First name', 'Фамилия': 'Last name',
  'Фото профиля': 'Profile photo', 'Загрузить фото': 'Upload photo', 'Поделиться': 'Share', 'Скопировать ссылку': 'Copy link',
  'Телефон': 'Phone', 'Привязать номер': 'Link phone number', 'Войти по номеру': 'Sign in with phone', 'Получить код': 'Get code',
  'Другие способы входа': 'Other sign-in methods', 'Вход выполнен': 'Signed in', 'Вход для проверки магазина': 'Store review sign in',
  'Друзей пока нет': 'No friends yet', 'Добавь первого по ссылке': 'Share your link to add your first friend', 'Друг': 'Friend',
  'Заявки': 'Requests', 'Отправленные': 'Sent', 'Ждем подтверждения': 'Waiting for confirmation', 'Заблокированные': 'Blocked users',
  'Список пуст': 'The list is empty', 'Заблокирован': 'Blocked', 'Разблокировать': 'Unblock', 'Добавить в друзья': 'Add friend',
  'Принять встречную заявку': 'Accept request', 'Уже в друзьях': 'Already friends', 'Удалить из друзей': 'Remove friend',
  'Пожаловаться': 'Report', 'Заблокировать': 'Block', 'Причина жалобы': 'Reason for report', 'Подробности (необязательно)': 'Details (optional)',
  'Оскорбления': 'Harassment', 'Спам': 'Spam', 'Поддельный профиль': 'Fake profile', 'Отправить': 'Send',
  'Звоним': 'Calling', 'Звонит тебе': 'Calling you', 'Ждем ответа': 'Waiting for answer', 'Принять': 'Answer', 'Отклонить': 'Decline',
  'Отменить': 'Cancel', 'Завершить звонок': 'End call', 'Соединение еще не готово': 'Connection is not ready yet',
  'Последние вызовы': 'Recent calls', 'Сегодня': 'Today', 'Вчера': 'Yesterday', 'Позавчера': 'Two days ago',
  'Входящий': 'Incoming', 'Исходящий': 'Outgoing', 'Входящий · принятый': 'Incoming · answered',
  'Входящий · пропущенный': 'Incoming · missed', 'Входящий · отклонённый': 'Incoming · declined',
  'Исходящий · принятый': 'Outgoing · answered', 'Исходящий · без ответа': 'Outgoing · no answer',
  'Исходящий · отменённый': 'Outgoing · cancelled', 'Карта друзей': 'Friends map', 'Список друзей': 'Friends list',
  'Геопозиция': 'Location', 'Транслировать всегда': 'Always share location', 'Уточнять моё положение': 'Refine my location',
  'Всем друзьям': 'All friends', 'Конкретным': 'Selected friends', 'Кому видна': 'Visible to',
  'Конфиденциальность': 'Privacy', 'Условия': 'Terms', 'Поддержка': 'Support', 'Удаление аккаунта': 'Delete account',
  'Удалить аккаунт': 'Delete account', 'Пользователь Кто Там': 'Whoisit user', 'Контакт Кто Там': 'Whoisit contact',
  'Это твой профиль': 'This is your profile', 'Профиль Кто Там': 'Whoisit profile', 'Заявка отправлена': 'Request sent',
  'Жалоба отправлена': 'Report sent', 'Пользователь заблокирован': 'User blocked', 'Ссылка на профиль скопирована': 'Profile link copied',
  'Не удалось открыть профиль': 'Could not open profile', 'Не удалось отправить заявку': 'Could not send request',
  'Не удалось создать сессию': 'Could not create session', 'Неверный логин или пароль': 'Incorrect login or password',
  'Чтобы открыть контакт, нужно войти.': 'Sign in to open this contact.', 'Загружаю...': 'Loading…',
  'Просмотрено': 'Mark as reviewed', 'Обратная связь': 'Feedback', 'Введи номер телефона': 'Enter your phone number',
  'Код истек, запусти вход заново': 'The code expired. Start signing in again.', 'Друг отклонил звонок': 'Your friend declined the call',
  'Друг сейчас недоступен для звонка': 'Your friend is currently unavailable', 'Вернуть': 'Restore',
};

function translateText(value: string) {
  const leading = value.match(/^\s*/)?.[0] ?? '';
  const trailing = value.match(/\s*$/)?.[0] ?? '';
  const core = value.trim();
  return en[core] ? `${leading}${en[core]}${trailing}` : value;
}

export function LanguageProvider({ children }: PropsWithChildren) {
  const [language, setLanguageState] = useState<AppLanguage>(initialLanguage);
  const value = useMemo(() => ({
    language,
    setLanguage: (next: AppLanguage) => {
      window.localStorage.setItem(STORAGE_KEY, next);
      document.documentElement.lang = next;
      setLanguageState(next);
    },
  }), [language]);
  document.documentElement.lang = language;
  useEffect(() => {
    const originals = new WeakMap<Node, string>();
    const translateTree = (root: Node) => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node: Node | null = root.nodeType === Node.TEXT_NODE ? root : walker.nextNode();
      while (node) {
        const text = originals.get(node) ?? node.nodeValue ?? '';
        if (!originals.has(node)) originals.set(node, text);
        node.nodeValue = language === 'en' ? translateText(text) : text;
        node = walker.nextNode();
      }
      if (root instanceof Element || root instanceof Document) {
        const elements = root instanceof Element ? [root, ...root.querySelectorAll('*')] : [...root.querySelectorAll('*')];
        elements.forEach((element) => ['title', 'aria-label', 'placeholder'].forEach((name) => {
          const key = `data-i18n-${name}`;
          const original = element.getAttribute(key) ?? element.getAttribute(name);
          if (!original) return;
          if (!element.hasAttribute(key)) element.setAttribute(key, original);
          element.setAttribute(name, language === 'en' ? translateText(original) : original);
        }));
      }
    };
    translateTree(document.body);
    const observer = new MutationObserver((records) => records.forEach((record) => {
      record.addedNodes.forEach(translateTree);
      if (record.type === 'characterData') translateTree(record.target);
    }));
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [language]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}

export function LanguageSwitch({ className = '' }: { className?: string }) {
  const { language, setLanguage } = useLanguage();
  return <div className={`languageSwitch ${className}`} role="group" aria-label={language === 'ru' ? 'Язык' : 'Language'}>
    <button type="button" className={language === 'ru' ? 'active' : ''} onClick={() => setLanguage('ru')}>RU</button>
    <button type="button" className={language === 'en' ? 'active' : ''} onClick={() => setLanguage('en')}>EN</button>
  </div>;
}

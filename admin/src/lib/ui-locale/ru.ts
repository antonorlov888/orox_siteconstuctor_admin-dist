import type { UIStrings } from './types';

const ru: UIStrings = {
  brand: 'SPV Админ',
  nav: {
    dashboard: 'Панель',
    hosts: 'Хост-ВМ',
    sites: 'Сайты',
    domains: 'Домены',
    audit: 'Аудит',
    users: 'Пользователи',
    twofa: '2FA',
    password: 'Пароль',
    license: 'Лицензия',
  },
  sidebar: {
    signedInAs: 'Вход выполнен',
    signOut: 'Выйти',
    language: 'Язык',
  },
  locales: {
    en: 'English',
    ru: 'Русский',
  },
  login: {
    subtitle: 'Войдите, чтобы управлять своим флотом.',
    email: 'Электронная почта',
    password: 'Пароль',
    submit: 'Войти',
    submitting: 'Вход…',
    tooManyAttempts:
      'Слишком много попыток. Подождите минуту и попробуйте снова.',
    invalidCreds: 'Неверная почта или пароль',
    signInCodeFailed:
      'Не удалось отправить код входа. Попробуйте через минуту.',
    postTwofaFailure:
      'Вход не удался после 2FA — начните заново.',
    lastLogin: 'Последний вход',
    unfamiliarIp: 'незнакомый IP',
    from: 'с',
  },
  users: {
    title: 'Администраторы',
    subtitle:
      'Создавайте дополнительные учётные записи администраторов. У всех новых пользователей — роль admin (пер-сайтовые права появятся в Sprint C).',
    seatsInUse: 'Мест использовано',
    seatsUnlimited: 'без лимита — лицензия не прочитана',
    licenseLabel: 'лицензия',
    colEmail: 'Почта',
    colRole: 'Роль',
    colCreated: 'Создан',
    colStatus: 'Статус',
    statusActive: 'активен',
    statusLocked: 'заблокирован',
    you: '(вы)',
    addTitle: 'Добавить администратора',
    capReached:
      'Достигнут лимит лицензии. Обратитесь к лицензиару для увеличения или удалите пользователя.',
    fieldEmail: 'Почта',
    fieldPassword: 'Пароль (минимум 12 символов)',
    fieldConfirm: 'Подтвердите пароль',
    create: 'Создать',
    creating: 'Создание…',
    delete: 'Удалить',
    deleteConfirm: 'Удалить {email}? Это действие необратимо.',
    errPasswordMin: 'Пароль должен быть не короче 12 символов.',
    errPasswordMismatch: 'Пароли не совпадают.',
    errCreate: 'Не удалось создать пользователя.',
    errDelete: 'Не удалось удалить пользователя.',
    noteCreated: 'Пользователь {email} создан и может войти.',
    titleSelf: 'Нельзя удалить свою учётную запись',
    titleDelete: 'Удалить пользователя',
  },
  sites: {
    languagesChipPrefix: 'Языки:',
    openDesignLanguages: 'Открыть Дизайн → Языки',
    singleLangCallout: 'Сайт на одном языке.',
    addLanguage: 'Добавить ещё один язык',
  },
};

export default ru;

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
    branding: 'Брендинг',
    adminDomain: 'Домен админки',
    customers: 'Клиенты',
    updates: 'Обновления',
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
    forgot: 'Забыли пароль?',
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
  pages: {
    dashboard: 'Панель',
    hostsList: 'Хост-VM',
    hostsAdd: 'Добавить хост',
    sitesList: 'Сайты',
    sitesNew: 'Новый сайт',
    sitesImport: 'Импорт сайта (.orxsite)',
    domainsList: 'Домены',
    domainsAttach: 'Привязать домен',
    audit: 'Журнал аудита',
    settingsAdminDomain: 'Домен админки',
    settingsBranding: 'Оформление',
    settingsCustomers: 'Клиенты',
    settingsPassword: 'Смена пароля',
    settingsTwofa: 'Двухфакторная аутентификация',
    systemUpdates: 'Обновления',
    systemLicense: 'Лицензия',
    grants: 'Права',
    notFoundTitle: 'Страница не найдена',
    notFoundBody:
      'Страница, которую вы открыли, не существует или была перемещена.',
    notFoundBack: 'Вернуться на панель',
    auditDescription:
      'Журнал действий администраторов с защитой целостности (HMAC-цепочка). Проверяйте подпись через встроенный CLI.',
    auditFilterAll: 'Все',
    auditFilterLogins: 'Только входы',
    auditEmpty: 'Событий аудита пока нет.',
    auditExportCsv: 'Экспорт в CSV ↓',
    customersIntroP1Label: 'Что это:',
    customersIntroP1Body:
      'личная записная книжка оператора, а НЕ то, что видит клиент. Хранит факты, которые иначе вы держали бы в таблице — IP-адреса ВМ, URL-ы панели хостинга, пароли краевого роутера, всё, что вы хотите помнить по каждому клиенту.',
    customersIntroP2Label: 'Чем отличается от «Хост-ВМ» и «Пользователи»:',
    customersIntroP2Hosts:
      'Хост-ВМ (левая навигация) — хосты, на которые админ активно развёртывает сайты: bearer-токены, SSH-ключи, одна строка на каждый работающий хост.',
    customersIntroP2Users:
      'Пользователи (Настройки → Пользователи) — люди, которые входят в эту админку.',
    customersIntroP2Customers:
      'Клиенты (эта страница) — произвольные метаданные о развёртывании вокруг хоста. Ничего отсюда не влияет на работу системы — это ваш справочник.',
    customersIntroP3:
      'Учётные данные шифруются AES-256-GCM в покое с AAD, привязанным к row.id; читать их могут только суперадмины.',
    brandingNoChanges: 'Изменений нет.',
    brandingUpdated: 'Оформление обновлено.',
    attachAdminBusyHint: 'Подключение… (~30 с, не закрывайте вкладку)',
    confirmCancel: 'Отмена',
    confirmRemoveHostBtn: 'Удалить',
    confirmRemoveHostTitle: 'Удалить этот хост?',
    confirmRemoveHostBody:
      'Это самое разрушительное действие в админке.\n\n' +
      '• Запись хоста (зашифрованные SSH-учётные данные, bearer-токен, аудит) удаляется из БД админки.\n' +
      '• Все привязки доменов и история развёртываний для этого хоста удаляются.\n' +
      '• Файлы сайтов на самой ВМ хоста НЕ трогаются. ВМ продолжает работать и обслуживать свои сайты, пока вы её не остановите отдельно.\n\n' +
      'Чтобы админка снова могла управлять этим хостом, потребуется повторная установка.',
    confirmRemoveHostConfirm: 'Удалить хост',
    confirmDetachDomainBtn: 'Отвязать',
    confirmDetachDomainTitleTpl: 'Отвязать {fqdn}?',
    confirmDetachDomainBodyTpl:
      'Это удаляет запись админки о {fqdn} и прекращает маршрутизацию запросов через хост. ' +
      'Файлы сайта на ВМ хоста НЕ удаляются.\n\n' +
      'Важно: посетители, у которых в закладках https://{fqdn}/, после отвязки увидят ошибку сертификата в браузере (блок nginx удаляется и срабатывает self-signed bootstrap-сертификат). Сам Let\'s Encrypt-сертификат сохраняется на диске, чтобы повторная привязка прошла без нового certbot, но ошибка сертификата на время отвязки неизбежна.',
    confirmDetachDomainConfirm: 'Отвязать',
    confirmResetTwofaBtn: 'Сбросить 2FA',
    confirmResetTwofaTitleTpl: 'Сбросить 2FA для {email}?',
    confirmResetTwofaBody:
      'Используйте, только когда пользователь потерял устройство аутентификатора И коды восстановления. ' +
      'После сброса он сможет войти по почте и паролю и заново привязать 2FA в /settings/twofa. ' +
      'Действие фиксируется в журнале аудита.',
    confirmResetTwofaConfirm: 'Сбросить 2FA',
    confirmDeleteUserBody:
      'Это безвозвратно удаляет пользователя из админки. Он больше не сможет войти, ' +
      'история аудита сохраняется, но отвязывается от учётной записи. Это действие необратимо.',
    dashboardCardHosts: 'Хосты',
    dashboardCardDomains: 'Домены',
    dashboardCardDeploys: 'Развёртывания',
    dashboardCardDeploysAllTime: 'всего',
    dashboardRecentDeploys: 'Недавние развёртывания',
    dashboardColWhen: 'Когда',
    dashboardColHost: 'Хост',
    dashboardColSlug: 'Слаг',
    dashboardColStatus: 'Статус',
    dashboardColMessage: 'Сообщение',
    dashboardAllSites: 'Все сайты',
    dashboardActiveTotal: 'активные / всего',
    dashboardHostVitals: 'Состояние хостов',
    dashboardHostVitalsHint: 'Диск, RAM, нагрузка и uptime по каждому активному хосту. Обновляется при загрузке страницы.',
    dashboardVitalsDisk: 'Диск',
    dashboardVitalsRam: 'RAM',
    dashboardVitalsLoad: 'Нагрузка (1м)',
    dashboardVitalsUptime: 'Uptime',
    dashboardVitalsCpus: 'CPU',
    dashboardVitalsLoading: 'Загрузка…',
    dashboardVitalsUnreachable: 'недоступен',
    dashboardActivity: 'Активность операторов',
    dashboardActivityHint: 'Последние действия: деплои, изменения хостов, входы, ротация лицензии.',
    dashboardActivityNone: 'Нет недавней активности.',
    dashboardActivityColAction: 'Действие',
    dashboardActivityColActor: 'Оператор',
    dashboardActivityColIp: 'IP',
    dashboardActivityColTarget: 'Объект',
    hostDetailDetails: 'Сведения',
    hostDetailIp: 'IP',
    hostDetailSshPort: 'SSH-порт',
    hostDetailBootstrap: 'Установка',
    hostDetailRendererVersion: 'Версия рендерера',
    hostDetailSupportedSchemas: 'Поддерживаемые схемы',
    hostDetailCreated: 'Создан',
    hostDetailCredentials: 'Учётные данные',
    hostDetailCredentialsValue: 'зашифрованы в покое (AES-256-GCM, ключ v{version})',
    hostDetailSshHostKey: 'Отпечаток хост-ключа SSH',
    hostDetailPinnedCommit: 'Зафиксированный коммит',
    hostDetailNotYetCaptured: '— (ещё не зафиксирован)',
    hostDetailNotYetSet: '— (ещё не задан)',
    hostDetailBootstrapSteps: 'Шаги установки',
    hostDetailColStep: 'Шаг',
    hostDetailColStatus: 'Статус',
    hostDetailColDetails: 'Подробности',
    hostDetailNoSteps: 'Журнал шагов пуст.',
    hostDetailDomainsOn: 'Домены на этом хосте',
    hostDetailNoDomains: 'Доменов не привязано.',
    hostDetailColFqdn: 'Домен (FQDN)',
    hostDetailColSlug: 'Слаг',
    hostDetailColTls: 'TLS-сертификат',
    hostDetailColYes: 'да',
    hostDetailColNo: 'нет',
    hostDetailRecentDeploys: 'Недавние развёртывания',
    hostDetailNoDeploys: 'Нет.',
    hostDetailResumeBootstrap: 'Возобновить установку',
    auditColWhen: 'Когда',
    auditColActor: 'Актор',
    auditColIp: 'IP',
    auditColAction: 'Действие',
    auditColTarget: 'Цель',
    auditColMeta: 'Мета',
    customersAddBtn: '+ Добавить клиента',
    customersEmpty: 'Клиентов пока нет — нажмите «+ Добавить клиента».',
    loginForgot: 'Забыли пароль?',
    siteHttpWarning:
      'К этому сайту не привязан HTTPS-домен. Инвесторы заходят по обычному HTTP по IP хоста — содержимое передаётся без шифрования, и нет HSTS, который бы защитил от понижения протокола. Для развёртывания фондового уровня привяжите домен с TLS перед тем, как делиться ссылкой наружу.',
    siteHttpWarningCta: 'Привязать домен →',
    hostsEmpty: 'Хостов пока нет.',
    hostsEmptyAddOne: 'Добавить',
    hostsColLabel: 'Метка',
    hostsColIp: 'IP',
    hostsColStatus: 'Статус',
    hostsColBootstrap: 'Установка',
    hostsColRenderer: 'Рендерер',
    hostsColSchemas: 'Схемы',
    hostsColView: 'Открыть',
    domainsEmpty: 'Доменов пока нет.',
    resetTwofaShort: 'Сбросить 2FA',
    resetTwofaTooltip:
      'Сбросить 2FA пользователя, чтобы он заново привязал устройство при следующем входе. Используйте только после проверки личности.',

    // /system/updates page
    systemUpdatesDescription:
      'ВМ админки опрашивает GitHub каждую минуту на предмет новых релизов. На этой странице можно проверить текущую и последнюю версию или запустить обновление вручную, не дожидаясь таймера.',
    systemUpdatesVersionsHeading: 'Версии',
    systemUpdatesAutoUpdateHeading: 'Автообновление',
    systemUpdatesWhatRunDoesHeading: 'Что делает «Запустить обновление»',
    systemUpdatesInstalled: 'Установлена',
    systemUpdatesLatestPublished: 'Последняя опубликованная',
    systemUpdatesAutoPollCadence: 'Период автопроверки',
    systemUpdatesAutoPollCadenceValue: 'каждые {seconds} с (ff-admin-update.timer)',
    systemUpdatesUnknownReleaseTagMissing: 'неизвестно (файл с тегом релиза отсутствует)',
    systemUpdatesCouldNotReachGithub: 'не удалось связаться с GitHub',
    systemUpdatesWatchdogHeading: 'Watchdog авто-обновлений',
    systemUpdatesWatchdogIntro:
      'Watchdog тикает каждую минуту и подсвечивает проблемы, блокирующие авто-обновление. Может потребоваться вмешательство оператора.',
    systemUpdatesUpdateAvailable: 'Доступно обновление',
    systemUpdatesAutoUpdateOffHint:
      'Автообновление ВЫКЛ. Нажмите «Запустить обновление», чтобы установить вручную.',
    systemUpdatesAutoUpdateOnHint:
      'Таймер автообновления подтянет это в течение {seconds} с. Или нажмите ниже, чтобы запустить сразу.',
    systemUpdatesUpToDate: '✓ Версия актуальна.',
    systemUpdatesCheckForUpdates: 'Проверить обновления',
    systemUpdatesChecking: 'Проверка…',
    systemUpdatesRunUpdateNow: 'Запустить обновление',
    systemUpdatesTriggering: 'Запуск…',
    systemUpdatesTooltipAlreadyRunning: 'Обновление уже выполняется.',
    systemUpdatesTooltipPullNow: 'Подтянуть последний релиз и перезапустить ff-admin.',
    systemUpdatesTooltipNoUpdate: 'Нет доступных обновлений; подтягивать нечего.',
    systemUpdatesConfirmRunNow:
      'Запустить обновление прямо сейчас?\n\nАдминка подтянет последний релиз, установит его и перезапустит ff-admin. Текущая сессия может прерваться примерно на 10 секунд.',
    systemUpdatesUpdateTriggered: 'Обновление запущено.',
    systemUpdatesConnectionDropped:
      'Обновление запущено. Соединение оборвано — обновите страницу через 10 секунд.',
    systemUpdatesPhaseQueued: 'В очереди',
    systemUpdatesPhaseInstalling: 'Установка',
    systemUpdatesPhaseDone: 'Готово',
    systemUpdatesUpdateCompleted: 'завершено',
    systemUpdatesUpdateFailed: 'не удалось',
    systemUpdatesUpdateInProgress: 'выполняется',
    systemUpdatesActiveRunHeadingPrefix: 'Обновление',
    systemUpdatesSourceLabel: 'источник',
    systemUpdatesElapsedLabel: 'прошло',
    systemUpdatesAutoStatusLabel: 'Статус',
    systemUpdatesAutoStatusOn: 'ВКЛ',
    systemUpdatesAutoStatusOff: 'ВЫКЛ',
    systemUpdatesAutoOnDescription:
      'Оба таймера активны. Новые релизы устанавливаются автоматически.',
    systemUpdatesAutoOffDescription:
      'Оба таймера остановлены. Админка не будет обновляться автоматически — работает только ручная кнопка.',
    systemUpdatesStopAutoUpdate: 'Остановить автообновление',
    systemUpdatesStopping: 'Остановка…',
    systemUpdatesResumeAutoUpdate: 'Возобновить автообновление',
    systemUpdatesStarting: 'Запуск…',
    systemUpdatesTooltipStop:
      'Остановить оба таймера автообновления. Ручные обновления остаются доступны.',
    systemUpdatesTooltipResume: 'Заново включить оба таймера автообновления.',
    systemUpdatesLoading: 'Загрузка…',
    systemUpdatesWhatBullet1:
      'Ставит в очередь задачу опроса-и-запуска через ff-admin-poll.service (возвращается мгновенно).',
    systemUpdatesWhatBullet2:
      'Юнит вызывает update-poll-fallback (постановка в очередь), затем update-runner.sh → update-worker.js.',
    systemUpdatesWhatBullet3:
      'Воркер переключается на новый тег, выполняет prisma migrate deploy, npm ci + next build, перезапускает ff-admin и раскатывает новый коммит на каждый хост.',
    systemUpdatesWhatBullet4:
      'Общее время: ~2 минуты. Сессия ненадолго прервётся при перезапуске; войдите заново по тому же URL.',

    // /hosts list — status localised values
    hostsStatusPending: 'ожидание',
    hostsStatusActive: 'активен',
    hostsStatusError: 'ошибка',
    hostsStatusProvisioning: 'настройка',
    hostsBootstrapStatePending: 'ожидание',
    hostsBootstrapStateOk: 'ok',

    // /hosts/[id] — host stats + fail2ban
    hostStatsHeading: 'Статистика хоста',
    hostStatsRefresh: 'Обновить',
    hostStatsRefreshing: 'Обновление…',
    hostStatsDiskLabel: 'диск /var/sites',
    hostStatsRamLabel: 'RAM использовано',
    hostStatsLoadAvgLabel: 'Load avg (1/5/15)',
    hostStatsCpuSuffix: 'CPU',
    hostStatsCpuSuffixPlural: 'CPU',
    hostStatsUptimeLabel: 'Аптайм',
    hostStatsFailedPrefix: 'Ошибка',
    fail2banHeading: 'fail2ban',
    fail2banBannedSuffix: 'забанено',
    fail2banRefresh: 'Обновить',
    fail2banColIp: 'IP',
    fail2banColJail: 'Jail',
    fail2banColAction: 'Действие',
    fail2banUnban: 'Разбанить',
    fail2banBan: 'Забанить',
    fail2banNoActiveBans: 'Активных банов нет.',
    fail2banUnbanError: 'Не удалось разбанить',
    fail2banBanError: 'Не удалось забанить',
    fail2banFailedPrefix: 'Ошибка',
    fail2banJailSshLabel: 'Защита SSH от brute-force',
    fail2banJailSshDesc: 'Блокирует IP, неудачно входящие в SSH 3 раза за 10 минут. Авто-блок на 1 час.',
    fail2banJailDocsLabel: 'Защита просмотра документов',
    fail2banJailDocsDesc: 'Блокирует IP, обходящие токен-доступ к PDF (перебор токенов, отсутствие Referer, истёкший токен). 3 неудачных запроса за 5 минут — блок на 1 час.',
    fail2banJailSiteLabel: 'Защита публичного сайта',
    fail2banJailSiteDesc: 'Блокирует IP, получающие 401/403 на сайте клиента. 5 ошибок за 10 минут — блок на 1 час.',
    fail2banIpPlaceholder: '91.234.56.78',
    fail2banAddBan: 'Забанить этот IP',
    fail2banJailNotRunning: 'Jail не запущен на хосте (фильтр не загружен). Запустите «Resume bootstrap» на странице хоста, чтобы (пере)установить конфигурацию fail2ban.',
    fail2banCounterCurrentlyBanned: 'сейчас в бане',
    fail2banCounterCurrentlyBannedTitle: 'IP, находящиеся в активном списке банов fail2ban',
    fail2banCounterTotalBanned: 'всего банов',
    fail2banCounterTotalBannedTitle: 'Накопительное число банов с момента (пере)запуска fail2ban',
    fail2banCounterCurrentlyFailed: 'попыток в окне',
    fail2banCounterCurrentlyFailedTitle: 'Неудачные попытки, накопленные в текущем окне до порога maxretry',
    fail2banCounterTotalFailed: 'всего попыток',
    fail2banCounterTotalFailedTitle: 'Накопительное число совпадений фильтра с момента (пере)запуска fail2ban',
    fail2banEventsHeading: 'Недавние события банов',
    fail2banEventsLastNTpl: 'последние {n}',
    fail2banEventsHelpHtml: 'Из <code>/var/log/fail2ban.log</code> на хосте. Включает записи, которые уже истекли и не отображаются в активном списке банов.',
    fail2banEventsColWhen: 'Когда',
    fail2banEventsColJail: 'Jail',
    fail2banEventsColAction: 'Действие',
    fail2banEventsColIp: 'IP',
    fail2banEventsEmpty: 'Недавних банов на этом хосте нет.',

    hostVisitorsHeading: 'Посетители',
    hostVisitorsGeneratedAtTpl: 'обновлено в {time}',
    hostVisitorsRefresh: 'Обновить',
    hostVisitorsLoading: 'Загрузка…',
    hostVisitorsStatVisits24h: 'Визиты (24 ч)',
    hostVisitorsStatUniques24h: 'Уникальных (24 ч)',
    hostVisitorsStatVisits7d: 'Визиты (7 дн)',
    hostVisitorsStatUniques7d: 'Уникальных (7 дн)',
    hostVisitorsSitesHeading: 'Сайты на этом хосте (последние 24 ч)',
    hostVisitorsSitesColSlug: 'Слаг',
    hostVisitorsSitesColVisits24h: 'Визитов 24 ч',
    hostVisitorsSitesColUniques24h: 'Уникальных 24 ч',
    hostVisitorsSitesColVisits7d: 'Визитов 7 дн',
    hostVisitorsTopPathsHeading: 'Топ страниц (последние 24 ч)',
    hostVisitorsTopPathsColSlug: 'Слаг',
    hostVisitorsTopPathsColPath: 'Путь',
    hostVisitorsTopPathsColVisits: 'Визиты',
    hostVisitorsTopDocsHeading: 'Топ документов (последние 24 ч)',
    hostVisitorsTopDocsColSlug: 'Слаг',
    hostVisitorsTopDocsColDoc: 'Документ',
    hostVisitorsTopDocsColSessions: 'Сессии',
    hostVisitorsTopDocsColSessionsTitle: 'Запросы mint-token (один на каждое открытие просмотрщика)',
    hostVisitorsTopDocsColStreams: 'Стримы',
    hostVisitorsTopDocsColStreamsTitle: 'Запросы /pdf-stream (один на каждую отрендеренную страницу)',
    hostVisitorsRecentHeading: 'Недавняя активность',
    hostVisitorsRecentIntro: 'Сначала свежие. Идентификаторы посетителей маскируются — IP-адреса не сохраняются (только HMAC).',
    hostVisitorsRecentColWhen: 'Когда',
    hostVisitorsRecentColSlug: 'Слаг',
    hostVisitorsRecentColPath: 'Путь',
    hostVisitorsRecentColVisitor: 'Посетитель',
    hostVisitorsRecentColReferer: 'Реферер',
    hostVisitorsEmpty: 'Визитов пока нет. Аналитика начнёт заполняться, когда публичный сайт получит трафик.',

    // /hosts/new
    hostsNewHeading: 'Добавить хост',
    hostsNewDescription:
      'Админка подключится по SSH, загрузит исходники рантайма и запустит bootstrap.sh. Прогресс по фазам отображается ниже в реальном времени.',
    hostsNewFieldLabel: 'Метка',
    hostsNewLabelPlaceholder: 'eu-frankfurt-01',
    hostsNewFieldIp: 'IP-адрес',
    hostsNewIpPlaceholder: '203.0.113.4',
    hostsNewFieldSshPort: 'SSH-порт',
    hostsNewFieldSshUser: 'SSH-пользователь',
    hostsNewSshAuthMethod: 'Метод аутентификации SSH',
    hostsNewAuthKey: 'Приватный ключ SSH (рекомендуется)',
    hostsNewAuthPassword: 'Пароль',
    hostsNewAuthHelp:
      'Используйте «Пароль» только если краевой роутер клиента (например, VyOS-NAT) блокирует вход по ключу или требует нестандартный порт. Пароли хранятся в покое в шифре AES-256-GCM, в той же оболочке, что и ключи.',
    hostsNewKeyLabel: 'Приватный ключ SSH (PEM) — хранится в шифре AES-256-GCM',
    hostsNewKeyHelp:
      'Принимает OpenSSH (BEGIN OPENSSH PRIVATE KEY) или PEM RSA/EC (BEGIN RSA PRIVATE KEY). Ключи с парольной фразой не поддерживаются — используйте незашифрованный ключ.',
    hostsNewKeyPlaceholder:
      '-----BEGIN OPENSSH PRIVATE KEY-----\n...\n-----END OPENSSH PRIVATE KEY-----\n\nИли загрузите файл ключа выше.',
    hostsNewPasswordLabel: 'Пароль SSH — хранится в шифре AES-256-GCM',
    hostsNewPasswordShow: 'Показать',
    hostsNewPasswordHide: 'Скрыть',
    hostsNewPasswordHelp:
      'Пароль передаётся прямо в опцию connect библиотеки ssh2 — никогда не подставляется в shell-команду. Для усиленных конфигураций sshd включён keyboard-interactive fallback.',
    hostsNewSshPreviewIntro: 'Админка выполнит подключение (эквивалентно):',
    hostsNewSshPreviewSuffix: '# затем введёт пароль',
    hostsNewSubmit: 'Добавить хост и запустить установку',
    hostsNewCancel: 'Отмена',
    hostsNewBootstrapInProgress: 'Установка хоста',
    hostsNewBootstrapComplete: 'Установка завершена',
    hostsNewBootstrapFailed: 'Установка не удалась',
    hostsNewElapsedLabel: 'прошло',
    hostsNewHostCreated: 'Хост создан:',
    hostsNewHideDetails: 'Скрыть подробности',
    hostsNewShowDetails: 'Показать подробности',
    hostsNewBackToHosts: 'К списку хостов',
    hostsNewTryAgain: 'Попробовать снова',
    hostsNewPhaseConnect: 'Подключение',
    hostsNewPhaseSystem: 'Подготовка системы',
    hostsNewPhaseBuild: 'Сборка host-api + рендерера',
    hostsNewPhaseTls: 'TLS + nginx',
    hostsNewPhaseService: 'Сервис + усиление',
    hostsNewPhaseVerify: 'Проверка',

    // /sites list
    sitesEmptyState:
      'Сайтов пока нет. Нужен хотя бы один активный хост, после чего можно создать сайт.',

    // /sites/new
    sitesNewDescription:
      'Создаёт минимальный SiteConfig на выбранном хосте. host-api доступен через SSH-туннель; запросы к публичному IP не отправляются.',
    sitesNewNoActiveHosts: 'Нет доступных активных хостов.',
    sitesNewAddOneFirst: 'Добавьте',
    sitesNewHostLabel: 'Хост-ВМ',
    sitesNewHostEmptySuffix: '(пусто)',
    sitesNewHostHelp: 'Целевой хост. Должен быть активен.',
    sitesNewSlugLabel: 'URL-слаг',
    sitesNewSlugSuggestion: '(необязательно — по умолчанию {slug} на пустом хосте)',
    sitesNewSlugUrlLabel: 'URL зависит от того, что уже есть на этом хосте:',
    sitesNewSlugUrlFirst: 'Первый сайт на хосте:',
    sitesNewSlugUrlAlsoReachable: 'автоматически становится сайтом по умолчанию — также доступен по',
    sitesNewSlugUrlAdditional: 'Дополнительные сайты:',
    sitesNewSlugUrlDomain: 'С привязанным доменом:',
    sitesNewSlugUrlPattern: 'Строчные буквы, цифры, дефис. 2–50 символов.',
    sitesNewSlugTitle: '2–50 символов: строчные буквы, цифры, дефис',
    sitesNewBtnCreateNew: 'Создать новый',
    sitesNewBtnImport: 'Импорт .orxsite',
    sitesNewSlugErr: 'слаг должен соответствовать [a-z0-9-]{2,50}',
    sitesNewCreatingBtn: 'Создание…',
    sitesNewCreateBtn: 'Создать сайт и открыть редактор',
    sitesNewCancel: 'Отмена',
    sitesNewImportFileLabel: 'Файл .orxsite',
    sitesNewImportFileHelp:
      'Подписанный экспорт из другой админки Orox, лицензированной на того же клиента. Импорт в админку другого клиента отклоняется на сервере.',
    sitesNewImportTargetSlugLabel:
      'Целевой слаг (необязательно — по умолчанию используется экспортированный слаг)',
    sitesNewImportTargetSlugPlaceholder: 'оставьте пустым, чтобы сохранить',
    sitesNewImportOverwrite: 'Перезаписать, если слаг уже существует на цели',
    sitesNewImportPickFirst: 'Сначала выберите файл .orxsite.',
    sitesNewImportImporting: 'Импорт…',
    sitesNewImportSubmit: 'Импортировать и открыть редактор',
    sitesNewImportedFromTpl:
      'Импортировано из {label}/{slug} (экспорт {at}). Открываем редактор…',

    // /domains/new
    domainsNewDescription:
      'Админка сначала выполняет DNS-преfлайт через 1.1.1.1 и 8.8.8.8. Запрос к хосту на выпуск сертификата Let\'s Encrypt отправляется только если оба резолвера уже возвращают IP хоста для этого FQDN.',
    domainsNewNoActiveHosts: 'Нет доступных активных хостов.',
    domainsNewHostLabel: 'Хост',
    domainsNewFqdnLabel: 'FQDN',
    domainsNewSlugLabel: 'Слаг сайта',
    domainsNewSlugCustomOption: '— Другой (ввести свой слаг) —',
    domainsNewSlugNewHostHint:
      'На этом хосте пока нет развёрнутых сайтов — введите слаг, и сайт будет создан при первом деплое.',
    domainsNewPreflightDetails: 'Подробности DNS-преflайта:',
    domainsNewSubmit: 'Привязать домен',
    domainsNewSubmitting: 'Проверка DNS и обращение к хосту…',

    // /audit
    auditExportTooltipUnlicensed:
      'Для экспорта требуется функция audit-export в вашей лицензии. Свяжитесь с лицензиаром, чтобы её включить.',
    auditExportLockedLabel: 'Экспорт CSV (нет в этой лицензии)',
    auditExportTooltipEnabled:
      'Скачать полный журнал аудита в CSV (RFC 4180). Включаются строки, соответствующие фильтру выше. Запись audit.export фиксируется в журнале.',

    // /settings/admin-domain
    settingsAdminDomainDescription:
      'Привяжите FQDN к панели администратора и переключитесь с самоподписанного bootstrap-URL на сертификат HTTPS, выпущенный Let\'s Encrypt.',
    settingsAdminDomainCurrentState: 'Текущее состояние',
    settingsAdminDomainFqdnNone: 'нет — админка по-прежнему на bootstrap-URL',
    settingsAdminDomainEmailMissing: '— (ADMIN_EMAIL отсутствует в .env)',
    settingsAdminDomainHeadingChange: 'Перепривязать или сменить домен',
    settingsAdminDomainHeadingAttach: 'Привязать домен',
    settingsAdminDomainStep1:
      'У регистратора DNS создайте A-запись с FQDN на публичный IP этой ВМ.',
    settingsAdminDomainStep2:
      'Дождитесь распространения записи по публичным резолверам (обычно 1–5 мин). Проверить можно через nslookup <fqdn> 1.1.1.1.',
    settingsAdminDomainStep3:
      'Отправьте форму. Админка перепишет server_name в nginx, выполнит certbot --nginx, обновит NEXTAUTH_URL и перезапустит сама себя.',
    settingsAdminDomainStep4:
      'Текущая сессия будет завершена. Когда админка вновь поднимется, войдите по новому URL.',
    settingsAdminDomainFqdnLabel: 'FQDN админки',
    settingsAdminDomainBtnAttach: 'Привязать домен',
    settingsAdminDomainBtnChange: 'Сменить на этот домен',
    settingsAdminDomainBtnAttaching: 'Привязка…',
    settingsAdminDomainBusyHint:
      '⏳ Обычно занимает ~30 секунд. Не закрывайте вкладку — по завершении админка перезапустится на новом домене.',
    settingsAdminDomainBlockedAdminEmail:
      'ADMIN_EMAIL отсутствует в /opt/ff-admin/admin/.env. Let\'s Encrypt требует реальный email регистрации — задайте его и перезапустите ff-admin, затем обновите страницу.',
    settingsAdminDomainConnLost:
      'Соединение потеряно — админка, вероятно, перезапустилась. Попробуйте войти на https://{fqdn}/.',
    settingsAdminDomainSuccess:
      'Домен привязан. Админка перезапущена — текущая сессия больше недействительна. Войдите по адресу:',

    // /settings/branding
    settingsBrandingDescription:
      'Брендирование админки под вашу компанию. Изменения вступают в силу при следующей загрузке страницы для всех вошедших администраторов. Редактировать может только суперадмин.',
    settingsBrandingProductName: 'Название продукта',
    settingsBrandingProductNamePlaceholder: 'напр. Acme SPV Portal',
    settingsBrandingProductNameHelp:
      'Отображается в шапке боковой панели и на странице входа. 1–80 символов.',
    settingsBrandingPrimaryColor: 'Основной цвет',
    settingsBrandingPrimaryColorPickTitle: 'Выберите цвет',
    settingsBrandingPrimaryColorPlaceholder: '#0b5fff или rgb(11,95,255) или hsl(…)',
    settingsBrandingPrimaryColorPreview: 'превью',
    settingsBrandingPrimaryColorHelp:
      'CSS-цвет — используется для основных кнопок, акцентов в активной навигации и фокусных рамок.',
    settingsBrandingTagline: 'Подзаголовок входа (необязательно)',
    settingsBrandingTaglinePlaceholder:
      'напр. Операции фонда — только для авторизованных пользователей.',
    settingsBrandingTaglineHelp:
      'Появляется под названием продукта на странице входа. Оставьте пустым для текста по умолчанию.',
    settingsBrandingFavicon: 'Фавикон (необязательно)',
    settingsBrandingFaviconPreview: 'превью фавикона',
    settingsBrandingFaviconReset: 'Сбросить на стандартный',
    settingsBrandingFaviconHelpTpl:
      'SVG, PNG, ICO или WebP, ≤ {kb} КБ. Рекомендуется квадратный ≥ 32×32. SVG лучше масштабируется в закреплённых вкладках и на дисплеях с высоким DPI. Оставьте пустым, чтобы использовать стандартную иконку WECO.',
    settingsBrandingSavingBtn: 'Сохранение…',
    settingsBrandingSaveBtn: 'Сохранить брендинг',
    settingsBrandingFaviconTooLargeTpl:
      'Размер фавикона должен быть ≤ {max} КБ. Получено {got} КБ.',
    settingsBrandingUpdatedHint:
      'Брендинг обновлён. Обновите другие вкладки, чтобы увидеть изменения.',

    // /settings/twofa
    settingsTwofaDescription:
      'WECO поддерживает два метода 2FA: приложение-аутентификатор (TOTP, RFC 6238 — рекомендуется, класс AAL2) или одноразовый код по email (TTL 5 минут). Выберите один на учётную запись.',
    settingsTwofaPerAccountLabel: 'Принудительно для учётной записи:',
    settingsTwofaPerAccountText:
      'Как только вы включите 2FA на учётной записи, каждый последующий вход на ней потребует 2FA — независимо от глобального флага ниже.',
    settingsTwofaGlobalLabel: 'Глобальное принудительное (FF_REQUIRE_2FA):',
    settingsTwofaGlobalOn: 'Вкл — учётные записи без 2FA не смогут войти.',
    settingsTwofaGlobalOff:
      'Выкл — учётные записи, которые не подключили 2FA, могут входить только по паролю.',
    settingsTwofaSmtpLabel: 'SMTP (только для email-2FA):',
    settingsTwofaSmtpConfigured: 'Настроен (заданы SMTP_URL + SMTP_FROM).',
    settingsTwofaSmtpNotConfigured:
      'Не настроен — email-коды видны только в журнале аудита.',
    settingsTwofaTotpHeading: 'Приложение-аутентификатор (TOTP)',
    settingsTwofaTotpActiveSuffix: ' — активно',
    settingsTwofaEmailHeading: 'Одноразовый код по email',
    settingsTwofaEmailActiveSuffix: ' — активно',
    settingsTwofaEnabledLabel: 'Включено',
    settingsTwofaEnabledEmailDesc: 'email-коды активны.',
    settingsTwofaDisableBtn: 'Отключить 2FA',
    settingsTwofaDisablingBtn: 'Отключение…',
    settingsTwofaConfirmingPrompt:
      'Введите 6-значный код, который мы только что отправили на email, чтобы завершить включение 2FA.',
    settingsTwofaSmtpNote:
      'SMTP не настроен — письмо не отправлено. Настройте SMTP_URL в admin/.env, чтобы доставлять коды.',
    settingsTwofaCodeConfirm: 'Подтвердить',
    settingsTwofaConfirmingBtn: 'Подтверждение…',
    settingsTwofaResendBtn: 'Отправить ещё раз',
    settingsTwofaSmtpEnrollHint:
      'Внимание: SMTP не настроен. Подключиться можно, но коды будут видны только в журнале аудита, пока не заданы SMTP_URL + SMTP_FROM.',
    settingsTwofaEnableBtn: 'Включить 2FA',
    settingsTwofaStartingBtn: 'Запуск…',
    settingsTwofaTotpEnabledLabel: '● TOTP включён',
    settingsTwofaTotpEnabledDesc:
      ' — при входе требуются коды из приложения-аутентификатора. Резервные коды показывались при подключении; если вы их потеряли, отключите и подключите заново.',
    settingsTwofaTotpDisableBtn: 'Отключить TOTP',
    settingsTwofaTotpDisablingBtn: 'Отключение…',
    settingsTwofaTotpDisablePrompt:
      'Email-2FA снова станет резервным методом. Введите пароль для подтверждения.',
    settingsTwofaTotpDisableTitle: 'Отключить TOTP?',
    settingsTwofaCurrentPasswordPlaceholder: 'Текущий пароль',
    settingsTwofaCancelBtn: 'Отмена',
    settingsTwofaTotpStep1:
      'Шаг 1. Отсканируйте QR-код приложением Google Authenticator / Authy / 1Password / Bitwarden.',
    settingsTwofaTotpScanAlt: 'TOTP QR',
    settingsTwofaTotpCannotScan: 'Не получается отсканировать? Введите код вручную.',
    settingsTwofaTotpStep2:
      'Шаг 2 — ВАЖНО. Сохраните эти резервные коды сейчас. Каждый одноразовый и невосстановим. Потеряете телефон без них — потеряете доступ.',
    settingsTwofaTotpDownloadTxt: 'Скачать как .txt',
    settingsTwofaTotpStep3:
      'Шаг 3. Введите текущий 6-значный код из приложения-аутентификатора, чтобы подтвердить.',
    settingsTwofaTotpVerifyingBtn: 'Проверка…',
    settingsTwofaTotpConfirmBtn: 'Подтвердить и включить TOTP',
    settingsTwofaPasswordPrompt:
      'Подтвердите пароль, чтобы начать подключение приложения-аутентификатора. Это защищает от того, что кто-то с украденной сессией подключит свой TOTP и заблокирует ваш доступ.',
    settingsTwofaContinueBtn: 'Продолжить',
    settingsTwofaTotpIdleDescription:
      'Приложение-аутентификатор (TOTP, RFC 6238) — рекомендуемый метод 2FA: работает без email, соответствует AAL2, и секрет никогда не покидает ваш телефон.',
    settingsTwofaTotpAal2Title:
      'NIST 800-63B Authenticator Assurance Level 2',
    settingsTwofaTotpSwitchBtn: 'Переключиться с email на приложение-аутентификатор',
    settingsTwofaTotpSetupBtn: 'Настроить приложение-аутентификатор',
    settingsTwofaTotpGeneratingBtn: 'Генерация…',
    settingsTwofaCouldNotStart: 'Не удалось начать подключение.',
    settingsTwofaCouldNotConfirm: 'Не удалось подтвердить код.',
    settingsTwofaCouldNotDisable: 'Не удалось отключить 2FA.',
    settingsTwofaWrongPasswordTotp:
      'Неверный пароль — для подключения TOTP нужно повторно подтвердить текущий пароль.',
    settingsTwofaCodeMismatchTotp:
      'Код не подошёл. Попробуйте последний код из приложения.',
    settingsTwofaTotpDisableFailed: 'Отключение не удалось.',
    settingsTwofaSmtpEnrollNotSent:
      'SMTP не настроен — письмо не отправлено. Настройте SMTP_URL в admin/.env, чтобы доставлять коды.',

    // /settings/password
    settingsPasswordSignedInAs: 'Вход выполнен как',
    settingsPasswordSignedInAsUnknown: 'неизвестно',
    settingsPasswordCurrentField: 'Текущий пароль',
    settingsPasswordNewFieldTpl: 'Новый пароль (минимум {min} символов)',
    settingsPasswordConfirmField: 'Подтвердите новый пароль',
    settingsPasswordSubmitBtn: 'Сменить пароль',
    settingsPasswordSubmittingBtn: 'Обновление…',
    settingsPasswordErrShortTpl: 'Новый пароль должен быть не короче {min} символов.',
    settingsPasswordErrMismatch: 'Новые пароли не совпадают.',
    settingsPasswordErrSame: 'Новый пароль должен отличаться от текущего.',
    settingsPasswordErrCurrent: 'Текущий пароль неверен.',
    settingsPasswordOk: 'Пароль обновлён.',

    // /system/license
    licenseStatusActiveTpl: 'Активна · осталось {days} дн.',
    licenseStatusGraceTpl:
      'Истекла — действует 14-дневный льготный период (новые ресурсы создавать нельзя, развёртывания продолжают работать). Льготный период заканчивается {date}.',
    licenseStatusExpired:
      'Истекла, льготный период закончился. Админка в режиме чтения. Хост-ВМ продолжают обслуживать посетителей.',
    licenseDtIssued: 'Выдана',
    licenseDtExpires: 'Истекает',
    licenseDtSupport: 'Уровень поддержки',
    licenseDtFeatures: 'Возможности',
    licenseDtHosts: 'Хосты',
    licenseDtAdminUsers: 'Администраторы',
    licenseFeaturesNone: 'нет',
    licenseAtCap: 'достигнут лимит',
    licenseSupportCommunity: 'community',
    licenseLicenseIdLabel: 'ID лицензии:',
    licenseNotInstalledHeading: 'Лицензия не установлена',
    licenseNotInstalledHint:
      'Задайте FF_LICENSE_KEY в /opt/ff-admin/admin/.env или поместите JWT в /etc/ff-admin/license.key (владелец root, права 0400), затем перезапустите systemd-юнит ff-admin.',
    licenseInvalidHeading: 'Лицензия некорректна',
    licenseRotateHeading: 'Сменить лицензию',
    licenseRotateDescription:
      'Вставьте обновлённый JWT, выданный лицензиаром. Админка проверит подпись, отвергнет несовпадение по клиенту, затем атомарно запишет новый ключ в /etc/ff-admin/license.key и сбросит in-process кэш. Перезапуск сервиса не требуется.',
    licenseRotateFieldLabel: 'Новый JWT лицензии',
    licenseRotateFieldHelp:
      'Одна строка — пробельные символы вырезаются перед проверкой. Остаётся на этой ВМ; никуда больше не отправляется.',
    licenseRotateBtn: 'Сменить лицензию',
    licenseRotatingBtn: 'Смена…',
    licenseRotateErrShort:
      'JWT слишком короткий. Вставьте полный ключ из письма с обновлением.',
    licenseRotateConfirm: 'Заменить текущую лицензию этим новым ключом?',
    licenseRotateOkTpl:
      'Лицензия сменена. Теперь {license} для {customer} · {hosts} хостов · {users} админов · истекает {expires}.',

    // /sites list — table chrome
    sitesColHost: 'Хост',
    sitesColSlug: 'Слаг',
    sitesColVersion: 'Версия',
    sitesColUpdated: 'Обновлён',
    sitesSelectAll: 'Выбрать все',
    sitesClearSelection: 'Снять выбор',
    sitesAriaSelectAll: 'Выбрать все сайты',
    sitesAriaSelectRowTpl: 'Выбрать {host} / {slug}',
    sitesSelectionCountTpl: 'Выбрано {selected} из {total}',
    sitesEdit: 'Редактировать',
    sitesViewLive: 'Открыть сайт ↗',
    sitesViewLiveTitleTpl: 'Открыть опубликованный сайт в новой вкладке: {url}',
    sitesExportSelectedTpl: 'Экспортировать выбранное ({count}) ⬇',
    sitesExportingBtn: 'Экспорт…',
    sitesExportTooltip:
      'Скачать один .tar, содержащий по одному .orxsite на каждый выбранный сайт',
    sitesBulkExportFailedTpl: 'Массовый экспорт не удался: {error}',
    sitesBulkExportPartialFailTpl:
      'Экспорт завершён, но {failed} сайт(ов) пропущены из-за ошибок. Подробности см. в журнале аудита.',

    // Site editor — toolbar / tabs / chrome
    siteEditorTabContent: 'Содержимое',
    siteEditorTabDesign: 'Дизайн',
    siteEditorTabIssues: 'Проблемы',
    siteEditorTabActivity: 'Активность',
    siteEditorTabInbox: 'Входящие',
    siteEditorTabInvestors: 'Инвесторы',
    siteEditorTabIssuesTooltip:
      'Незаполненные обязательные поля и структурные предупреждения',
    siteEditorTabActivityTooltip:
      'Статистика просмотра PDF по документам (сессии, время, зрители)',
    siteEditorTabInboxTooltip:
      'Q&A инвесторов — сортировка открытых веток, публикация ответов',
    siteEditorTabInvestorsTooltip:
      'Список инвесторов и выпуск magic-link для закрытых блоков',
    siteEditorIssueBadgeErrorsTpl: 'ошибок: {count}',
    siteEditorIssueBadgeWarningsTpl: 'предупреждений: {count}',
    siteEditorIssueBadgeBothTpl: 'ошибок: {errors} · предупреждений: {warnings}',
    siteEditorAddBlock: '+ добавить блок…',
    siteEditorAddBlockTitle: 'Добавить новый блок на страницу',
    siteEditorViewLive: 'Открыть сайт ↗',
    siteEditorViewLiveTitleTpl:
      'Открыть опубликованный сайт в новой вкладке: {url}',
    siteEditorExportOrxsite: 'Экспорт .orxsite',
    siteEditorExportTitle:
      'Скачать подписанный .orxsite-файл с конфигурацией этого сайта. Можно импортировать в другую установку Orox-админки, лицензированную на того же клиента.',
    siteEditorComplianceBundle: 'Комплаенс-пакет ⬇',
    siteEditorComplianceBundleTitle:
      'Скачать tar.gz с конфигом, аудитом, инвесторами, Q&A, PDF и подписанным манифестом. v0.0.83.',
    siteEditorDeploy: 'Опубликовать',
    siteEditorDeploying: 'Публикация…',
    siteEditorDeployedTpl: 'Опубликовано v{version}',
    siteEditorDeployLog: 'Журнал публикаций',
    siteEditorMakeDefault: 'Сделать сайтом по умолчанию',
    siteEditorSettingDefault: 'Назначение…',
    siteEditorMakeDefaultTitle:
      'Обслуживать этот сайт по http://<host-ip>/ (вместе с /<slug>/)',
    siteEditorMakeDefaultConfirmTpl:
      'Сделать «{slug}» сайтом по умолчанию на этом хосте?\n\nОн будет доступен по http://<host-ip>/, а также по /{slug}/.\nПредыдущий сайт по умолчанию (если был) перестанет отвечать на корне.\nЗанимает ~10 секунд на перезагрузку nginx.',
    siteEditorMakeDefaultOk:
      'Сайт по умолчанию обновлён — корень хоста теперь обслуживает этот сайт.',
    siteEditorVersionLabel: 'версия',
    siteEditorSchemaLabel: 'схема',
    siteEditorThemeLabel: 'тема',
    siteEditorEditingLanguage: 'Язык редактирования:',
    siteEditorDefaultLanguage: 'Язык по умолчанию',
    siteEditorBlankFallbackTpl:
      'Пустые поля автоматически берут текст из {lang}.',
    siteEditorCouldNotLoad: 'Не удалось загрузить конфиг с хоста.',
    siteEditorBackToSites: 'К списку сайтов',
    siteEditorCreateNewSite: 'Создать новый сайт',

    // SnapshotsPanel
    snapshotsTitle: 'Снимки',
    snapshotsRetentionTpl: 'хранение: последние {n}',
    snapshotsTakeNow: '+ Сделать снимок',
    snapshotsTaking: 'Создание снимка…',
    snapshotsDescTpl:
      'Снимок упаковывает /var/sites/{slug}/ (конфиг + ассеты + PDF) в /var/sites/_backups/{slug}/. Снимки остаются на хосте — никогда не отправляются в админку — суверенитет данных сохраняется.',
    snapshotsLoading: 'Загрузка…',
    snapshotsEmpty: 'Снимков пока нет — нажмите «+ Сделать снимок».',
    snapshotsColWhen: 'Когда',
    snapshotsColSize: 'Размер',
    snapshotsRestore: 'Восстановить…',
    snapshotsRestoreConfirmTpl:
      'Восстановление снимка {ts}. Текущее состояние сайта будет сохранено в /var/sites/{slug}.prev/. Повторный рендер перезапишет /var/www/{slug}/.',
    snapshotsTypeSlugToConfirmTpl: 'Введите слаг «{slug}» для подтверждения',
    snapshotsCancel: 'Отмена',
    snapshotsRestoring: 'Восстановление…',
    snapshotsRestoreBtn: 'Восстановить',
    snapshotsRestoreFailedTpl:
      'Файлы заменены, но рендерер завершился с ошибкой: {stderr}',

    // DeleteSiteButton
    siteDeleteDangerZone: 'Опасная зона',
    siteDeleteShowOption: 'Показать опцию удаления сайта',
    siteDeleteHeading: 'Удалить сайт',
    siteDeleteCancel: 'Отмена',
    siteDeleteWarning:
      'Удаляет запись сайта в админке и отвязывает его домен. Файлы на хост-ВМ (конфиг, ассеты, загруженные PDF, готовый HTML) по умолчанию сохраняются — поставьте галочку ниже, чтобы удалить и их. В любом случае действие необратимо из UI.',
    siteDeleteTypeSlugTpl: 'Введите слаг «{slug}» для подтверждения',
    siteDeletePurgeLabelTpl:
      'Также удалить с хост-ВМ (удаляет /var/sites/{slug}/, готовый HTML и nginx-конфиг сайта). Освобождённый объём фиксируется в журнале аудита.',
    siteDeleteBtn: 'Удалить',
    siteDeleteDeletingBtn: 'Удаление…',
    siteDeleteBtnTpl: 'Удалить {slug}',

    // /sites/[host_id]/[slug]/deploy — deploy log
    deployLogTitleTpl: 'Журнал публикаций · {host} / {slug}',
    deployLogBackToEditor: 'К редактору',
    deployLogColWhen: 'Когда',
    deployLogColStatus: 'Статус',
    deployLogColSchema: 'Схема',
    deployLogColMessage: 'Сообщение',
    deployLogEmpty: 'Публикаций пока нет.',
    deployLogStatusSuccess: 'успешно',
    deployLogStatusFailed: 'ошибка',

    // /domains list — table chrome
    domainsColFqdn: 'Домен (FQDN)',
    domainsColHost: 'Хост',
    domainsColSlug: 'Слаг',
    domainsColTls: 'TLS-сертификат',
    domainsColAttemptsToday: 'Попыток сегодня',
    domainsColLastAttempt: 'Последняя попытка',
    domainsTlsHttps: 'HTTPS',
    domainsTlsPending: 'ожидание',

    // /hosts/[id] — bootstrap step status + deploy success
    hostBootstrapStepStatusOk: 'выполнено',
    hostBootstrapStepStatusFailed: 'ошибка',
    hostBootstrapStepStatusSkipped: 'пропущено',
    hostBootstrapStepStatusActive: 'активно',
    hostBootstrapStepStatusReady: 'готово',
    hostBootstrapStepStatusReloaded: 'перезагружено',
    hostBootstrapStepStatusRunning: 'выполняется',
    hostDeployStatusSuccess: 'успешно',
    hostDeployStatusError: 'ошибка',

    // HostStatsPanel — uptime formatter
    hostStatsUptimeDayTpl: '{n} д',
    hostStatsUptimeHourTpl: '{n} ч',
    hostStatsUptimeMinTpl: '{n} мин',
    hostStatsUptimeSecTpl: '{n} с',

    // /system/updates — dynamic values
    systemUpdatesAutoTimerStatusEnabled: 'включён',
    systemUpdatesAutoTimerStatusDisabled: 'выключен',
    systemUpdatesSourcePoll: 'таймер',
    systemUpdatesSourceWebhook: 'webhook',
    systemUpdatesSourceManual: 'вручную',

    // /system/license — friendly feature names
    licenseFeatureRbac: 'Ролевой доступ (RBAC)',
    licenseFeatureAuditExport: 'Экспорт аудита в CSV',
    licenseFeatureCustomBranding: 'Кастомный брендинг',
    licenseFeatureSsoSaml: 'SAML 2.0 SSO',
    licenseFeatureAirgapInstall: 'Установка в изолированной сети',
  },

  // v0.0.120 — конструктор сайтов (BlockEditor + SiteEditor).
  blockEditor: {
    common_add: '+ добавить',
    common_remove: 'удалить',
    common_replace: 'Заменить',
    common_uploading: 'Загрузка…',
    common_optional: '(необязательно)',
    common_required: '(обязательно)',
    common_columns: 'Колонок',

    block_navigation_label: 'Верхняя панель',
    block_navigation_desc:
      'Прилипающая верхняя панель с якорными ссылками, опциональным логотипом и телефоном.',
    block_hero_label: 'Баннер',
    block_hero_desc:
      'Баннер во всю ширину с заголовком, опциональным подзаголовком, фоновым изображением и кнопкой.',
    block_text_image_label: 'Текст с изображением',
    block_text_image_desc:
      'Устарел — используйте «Текстовый блок» с раскладкой image-left / image-right.',
    block_documents_label: 'Список документов',
    block_documents_desc:
      'Список PDF для просмотра внутри страницы. Только просмотр, без скачивания.',
    block_footer_label: 'Подвал',
    block_footer_desc:
      'Подвал из трёх колонок: колофон, контакты, юридические ссылки.',
    block_activity_label: 'Текстовый блок',
    block_activity_desc:
      'Заголовок + форматированный текст; вариант (обычный / цитата / дисклеймер / выноска), опциональное изображение и кнопка.',
    block_news_label: 'Список с датами',
    block_news_desc:
      'Записи по датам с опциональной внешней ссылкой. Подходит для новостей, объявлений, отчётов.',
    block_contacts_label: 'Карточка контактов',
    block_contacts_desc:
      'Адрес, телефон, email, часы работы, опциональная встройка карты.',
    block_accordion_label: 'Раскрывающийся список',
    block_accordion_desc:
      'Раскрывающиеся пары вопрос / ответ. Подходит для FAQ, разделов ToS, описания возможностей.',
    block_table_label: 'Таблица данных',
    block_table_desc:
      'Структурированные данные в столбцах и строках. Поддерживается импорт CSV.',
    block_divider_label: 'Разделитель',
    block_divider_desc: 'Визуальный разрыв или пустое пространство между секциями.',
    block_stats_label: 'Метрики',
    block_stats_desc:
      'KPI-плитки: значение + подпись, опциональное изменение. Раскладки 2 / 3 / 4 колонки.',
    block_team_label: 'Сетка людей',
    block_team_desc:
      'Список с фото + именем + должностью + биографией; опциональные ссылки на LinkedIn / email.',
    block_gallery_label: 'Галерея изображений',
    block_gallery_desc:
      'Одно изображение или сетка 2 / 3 / 4 колонки. Лайтбокс по клику, без JavaScript.',
    block_logos_label: 'Логотипы партнёров',
    block_logos_desc:
      'Ряд логотипов партнёров / аудиторов. По умолчанию серым, цвет при наведении.',
    block_cta_label: 'Призыв к действию',
    block_cta_desc:
      'Отдельный центрированный блок с кнопкой и опциональными заголовком и подзаголовком.',
    block_schedule_label: 'Расписание событий',
    block_schedule_desc:
      'События с обратным отсчётом, календарём или списком. Поддерживается повторение.',
    block_qa_label: 'Q&A инвесторов',
    block_qa_desc:
      'Q&A по сделке. Заданные вопросы попадают во входящие админа; видимые ответы публикуются на странице.',
    block_capital_label: 'Капитал инвестора',
    block_capital_desc:
      'По каждому LP: обязательства / вызвано / распределено / NAV. Каждая строка показывается ТОЛЬКО соответствующей сессии инвестора.',
    block_embed_label: 'Произвольная встройка',
    block_embed_desc:
      'Вставьте HTML или URL iframe. Запускается в песочнице — не имеет доступа к остальной странице.',

    site_anchor_id: 'Якорь (id)',
    site_padding: 'Отступы',
    site_padding_sm: 'sm',
    site_padding_md: 'md',
    site_padding_lg: 'lg',
    site_bg_color: 'Цвет фона',
    site_visibility: 'Видимость',
    site_visibility_public: 'публично',
    site_visibility_gated: 'для инвесторов',
    site_visible: 'виден',
    site_hidden: 'скрыт',
    site_remove_block_confirm: 'Удалить {type}?',

    hero_title: 'Заголовок',
    hero_legal_subtitle: 'Юридический подзаголовок (необязательно)',
    hero_bg_image: 'Фоновое изображение',
    hero_bg_image_ref:
      'Ссылка на фоновое изображение (для опытных — правьте напрямую при необходимости)',
    hero_bg_color: 'Цвет фона (необязательно, CSS-цвет)',

    nav_title: 'Заголовок',
    nav_phone: 'Телефон (необязательно)',
    nav_logo_ref: 'Ссылка на логотип (необязательно)',
    nav_logo_ref_placeholder: 'file_ref, возвращённый при загрузке файла',
    nav_menu_items: 'Пункты меню',
    nav_menu_label_placeholder: 'Подпись',
    nav_menu_anchor_placeholder: '#якорь на этой странице (например, about)',
    nav_menu_or: 'или',
    nav_menu_url_placeholder:
      'URL — /site/other-slug/  или  https://external.com',
    nav_menu_url_hint:
      'Если задан URL — он приоритетнее, поле якоря игнорируется. Используйте /site/<slug>/ для ссылки на другой сайт на этом же хосте.',

    textimage_deprecated:
      'Устарело. Вместо этого используйте «Текстовый блок» с раскладкой image-left или image-right — та же структура плюс варианты и CTA.',
    textimage_heading: 'Заголовок',
    textimage_body: 'Основной текст',
    textimage_body_placeholder:
      'Введите основной текст. На панели — жирный, курсив, подчёркивание и цвет.',
    textimage_image: 'Изображение',
    textimage_image_ref:
      'Ссылка на изображение (для опытных — правьте напрямую при копировании с другого сайта)',
    textimage_layout: 'Раскладка',
    textimage_layout_left: 'image-left',
    textimage_layout_right: 'image-right',

    documents_title: 'Заголовок',
    documents_section_heading: 'Документы (только PDF)',
    documents_upload_btn: 'Загрузить PDF',
    documents_col_title: 'Название',
    documents_col_file_ref: 'Ссылка на файл',
    documents_col_date: 'Дата',
    documents_col_size: 'Размер',
    documents_col_allow_download: 'Скачивание',
    documents_col_allow_download_help:
      'Если включено — посетитель может скачать сырой PDF, обходя водяной знак. Для конфиденциальных документов выключайте.',
    documents_empty: 'Документов пока нет.',
    documents_allow_download_on:
      'Нажмите, чтобы требовать просмотр только по токену (рекомендуется для конфиденциальных PDF)',
    documents_allow_download_off:
      'Нажмите, чтобы разрешить прямое скачивание (посетитель получит копию сырого PDF без водяного знака)',

    footer_col_heading: '{col} — заголовок',
    footer_col_rich_text: '{col} — текст',

    activity_variant: 'Вариант',
    activity_variant_normal: 'Обычный',
    activity_variant_quote: 'Цитата',
    activity_variant_disclaimer: 'Дисклеймер',
    activity_variant_callout: 'Выноска',
    activity_variant_title: 'Визуальное оформление текстового блока',
    activity_layout: 'Раскладка',
    activity_layout_prose: 'Только текст (без изображения)',
    activity_layout_image_left: 'Изображение слева',
    activity_layout_image_right: 'Изображение справа',
    activity_layout_title: 'Расположение текста и изображения',
    activity_heading: 'Заголовок',
    activity_body: 'Основной текст',
    activity_image: 'Изображение',
    activity_bullets: 'Маркированный список',

    news_title: 'Заголовок',
    news_group_by: 'Группировать по',
    news_group_none: 'Без группировки (плоский список)',
    news_group_year: 'Год',
    news_group_quarter: 'Год · квартал',
    news_group_month: 'Месяц',
    news_items: 'Записи',
    news_summary_placeholder: 'Краткое описание',

    contacts_address: 'Адрес',
    contacts_phone: 'Телефон',
    contacts_email: 'Email',
    contacts_hours: 'Часы работы',
    contacts_map_embed:
      'Встройка карты (вставьте HTML <iframe> от Google / Yandex / OSM)',
    contacts_map_ok: 'Встройка карты корректна',
    contacts_map_invalid_prefix: 'Карта НЕ отрисуется: ',

    accordion_title: 'Заголовок',
    accordion_layout: 'Раскладка',
    accordion_layout_list: 'Одна колонка (список)',
    accordion_layout_grid2: '2 колонки',
    accordion_layout_grid3: '3 колонки',
    accordion_qa: 'Вопрос / ответ',
    accordion_question_placeholder: 'Вопрос',
    accordion_answer_placeholder: 'Ответ',

    table_title: 'Заголовок',
    table_section: 'Таблица',
    table_import_csv: 'Импорт CSV',
    table_add_column: '+ колонка',
    table_add_row: '+ строка',
    table_empty: 'Колонок ещё нет. Импортируйте CSV или нажмите + колонка.',
    table_remove_column_title: 'Удалить колонку «{label}»',
    table_remove_column_aria: 'Удалить колонку {label}',
    table_csv_empty: 'пустой CSV',

    divider_height: 'Высота',
    divider_height_sm: 'sm',
    divider_height_md: 'md',
    divider_height_lg: 'lg',
    divider_hairline: 'Линия',
    divider_hairline_yes: 'да',
    divider_hairline_no: 'нет',

    stats_heading: 'Заголовок (необязательно)',
    stats_heading_placeholder: 'В цифрах',
    stats_tiles: 'Плитки',
    stats_add_tile: '+ добавить плитку',
    stats_empty: 'Плиток пока нет. Добавьте кнопкой выше.',
    stats_value: 'Значение',
    stats_value_placeholder: '$1.2B',
    stats_label: 'Подпись',
    stats_label_placeholder: 'Активы под управлением',
    stats_delta: 'Изменение, % (необязательно)',
    stats_delta_placeholder: '2.3',
    stats_delta_direction: 'Направление изменения',
    stats_delta_none: '— нет —',
    stats_delta_up: '↑ вверх (зелёный)',
    stats_delta_down: '↓ вниз (красный)',

    team_heading: 'Заголовок (необязательно)',
    team_heading_placeholder: 'Команда',
    team_people: 'Люди',
    team_add_person: '+ добавить человека',
    team_empty: 'Сотрудников пока нет. Добавьте кнопкой выше.',
    team_name: 'Имя',
    team_title: 'Должность',
    team_title_placeholder: 'Управляющий партнёр',
    team_bio: 'Биография (необязательно)',
    team_photo_label: '{name} — фото',
    team_photo_default: 'Сотрудник',
    team_linkedin: 'LinkedIn URL (необязательно)',
    team_email: 'Email (необязательно)',

    gallery_heading: 'Заголовок (необязательно)',
    gallery_layout: 'Раскладка',
    gallery_layout_single: 'Одно изображение',
    gallery_layout_grid2: 'Сетка · 2 колонки',
    gallery_layout_grid3: 'Сетка · 3 колонки',
    gallery_layout_grid4: 'Сетка · 4 колонки',
    gallery_images: 'Изображения',
    gallery_add_image: '+ добавить изображение',
    gallery_empty: 'Изображений пока нет. Добавьте кнопкой выше.',
    gallery_image_n_prefix: 'Изображение #',
    gallery_source: 'Файл',
    gallery_alt: 'Alt-текст (доступность)',
    gallery_caption: 'Подпись (необязательно)',

    logos_heading: 'Заголовок (необязательно)',
    logos_heading_placeholder: 'О нас писали',
    logos_logos: 'Логотипы',
    logos_add_logo: '+ добавить логотип',
    logos_empty: 'Логотипов пока нет. Добавьте кнопкой выше.',
    logos_logo_n_prefix: 'Логотип #',
    logos_image: 'Изображение логотипа',
    logos_alt: 'Alt-текст (обязательно)',
    logos_alt_placeholder: 'PwC',
    logos_caption: 'Подпись (необязательно)',
    logos_caption_placeholder: 'Аудитор',
    logos_link_url: 'URL ссылки (необязательно)',

    cta_heading: 'Заголовок (необязательно)',
    cta_heading_placeholder: 'Готовы инвестировать?',
    cta_subheading: 'Подзаголовок (необязательно)',
    cta_subheading_placeholder:
      'Запросите проспект, чтобы увидеть полные условия фонда.',
    cta_button_label: 'Текст кнопки',
    cta_button_label_placeholder: 'Запросить проспект',
    cta_url: 'URL',
    cta_style: 'Стиль',
    cta_style_primary: 'основная',
    cta_style_secondary: 'вторичная',
    cta_style_ghost: 'призрачная',
    cta_size: 'Размер',
    cta_size_sm: 'малый',
    cta_size_md: 'средний',
    cta_size_lg: 'большой',
    cta_target: 'Открывать ссылку',
    cta_target_self: 'В этой вкладке',
    cta_target_blank: 'В новой вкладке',

    schedule_heading: 'Заголовок (необязательно)',
    schedule_heading_placeholder: 'Ближайшие события',
    schedule_display: 'Режим показа',
    schedule_display_countdown: 'Только обратный отсчёт',
    schedule_display_calendar: 'Сетка-календарь',
    schedule_display_list: 'Список',
    schedule_display_all: 'Отсчёт + список',
    schedule_events: 'События',
    schedule_add_event: '+ добавить событие',
    schedule_empty: 'Событий пока нет. Добавьте кнопкой выше.',
    schedule_name: 'Название',
    schedule_name_placeholder: 'Bond fix',
    schedule_datetime: 'Дата / время (ваш часовой пояс)',
    schedule_repeats: 'Повтор',
    schedule_repeat_none: 'Нет (одноразово)',
    schedule_repeat_daily: 'Ежедневно',
    schedule_repeat_weekly: 'Еженедельно',
    schedule_repeat_monthly: 'Ежемесячно (тот же день)',
    schedule_repeat_monthly_first: 'Ежемесячно · 1-е число',
    schedule_repeat_monthly_last: 'Ежемесячно · последний день',
    schedule_repeat_monthly_last_business:
      'Ежемесячно · последний рабочий день',
    schedule_repeat_quarterly: 'Ежеквартально',
    schedule_repeat_yearly: 'Ежегодно',
    schedule_offset_days: 'Смещение в днях (необязательно)',
    schedule_offset_days_placeholder:
      'напр. -3 = за три дня до даты повтора',
    schedule_offset_days_hint:
      'Отрицательное = раньше, положительное = позже. Объединяется с правилом повтора (например, «Ежемесячно · последний рабочий день» + «-5» = за 5 дней до последнего рабочего дня).',
    schedule_description: 'Описание (необязательно)',
    schedule_link: 'Ссылка (необязательно)',
    schedule_iso_label: 'Хранится как ISO 8601 UTC:',

    embed_heading: 'Заголовок (необязательно)',
    embed_mode: 'Режим',
    embed_mode_html: 'Вставить HTML',
    embed_mode_url: 'Внешний URL',
    embed_height: 'Высота (px)',
    embed_width: 'Ширина (CSS)',
    embed_sandbox_warning:
      'Песочница включена. Встройка работает в iframe c sandbox="allow-scripts". Она не имеет доступа к cookies, хранилищу и остальной странице — поэтому виджеты, которым нужен доступ к хосту (большинство чатов, часть аналитики), здесь работать не будут.',
    embed_iframe_url: 'URL iframe',
    embed_html_content: 'HTML-содержимое',
    embed_framing_blocked_warning_html: 'Этот домен не разрешает встраивание (присылает <code>X-Frame-Options</code> или <code>frame-ancestors</code>). Фрейм останется пустым. Попробуйте embed-дружественный URL — например <code>youtube.com/embed/&lt;id&gt;</code>, <code>calendar.google.com/calendar/embed?…</code>, <code>docs.google.com/spreadsheets/d/…/pubhtml</code>, Calendly, Typeform и т.д.',

    qa_heading: 'Заголовок',
    qa_heading_placeholder: 'Вопросы инвесторов',
    qa_intro: 'Вступление (необязательно)',
    qa_intro_placeholder:
      'Задайте свой вопрос, и мы ответим по email в течение двух рабочих дней.',
    qa_mode: 'Режим',
    qa_mode_request_form:
      'Форма запроса — вопросы остаются приватными (рекомендуется)',
    qa_mode_public_thread:
      'Публичная ветка — каждый посетитель видит чужие Q&A',
    qa_mode_hint:
      'Форма запроса — более безопасный режим по умолчанию для закрытого сайта раскрытия: посетители отправляют вопросы, GP сортирует их во входящих, ответы идут в личной переписке. Публичная ветка восстанавливает старое поведение форума v0.0.79.',
    qa_visibility: 'Видимость',
    qa_visibility_public: 'Публично — может отправить любой по ссылке',
    qa_visibility_gated:
      'Только для инвесторов — нужен вход (v0.0.80+)',
    qa_anonymous_label: 'Скрывать email отправителя от других инвесторов',
    qa_anonymous_help:
      'GP по-прежнему видит email во входящих админа. Другие посетители рядом с вопросом видят «Аноним».',
    qa_inbox_hint:
      'Отправленные ветки попадают во вкладку «Входящие». Подтвердите или скройте каждую, прежде чем ответ станет виден другим посетителям.',

    capital_heading: 'Заголовок (необязательно)',
    capital_heading_placeholder: 'Капитал',
    capital_currency: 'Валюта',
    capital_show_nav_history: 'Показывать спарклайн истории NAV',
    capital_rows: 'Строки',
    capital_investors_suffix_one: 'инвестор',
    capital_investors_suffix_other: 'инвесторов',
    capital_add_row: '+ добавить строку',
    capital_keyed_hint:
      'Каждая строка ключуется по investor_email; LP видит только свою строку, чей email совпадает с его сессией портала.',
    capital_investor_email: 'Email инвестора',
    capital_committed: 'Обязательства ({ccy})',
    capital_called: 'Вызвано',
    capital_distributed: 'Распределено',
    capital_nav: 'NAV',
    capital_last_updated: 'Дата обновления (ISO, необязательно)',
    capital_remove_row: 'Удалить',
    capital_nav_history_points: 'Точки истории NAV',
    capital_pts_suffix: 'тчк',
    capital_add_point: '+ добавить точку',
    capital_nav_history_hint:
      'Добавьте минимум 2 точки, чтобы построить спарклайн. Сортировка по дате по возрастанию выполняется при отрисовке.',

    ctaslot_title: 'Призыв к действию',
    ctaslot_remove: 'Удалить',
    ctaslot_button_label: 'Текст кнопки',
    ctaslot_button_label_placeholder: 'Запросить проспект',
    ctaslot_style: 'Стиль',
    ctaslot_style_primary: 'основная',
    ctaslot_style_secondary: 'вторичная',
    ctaslot_url: 'URL',
    ctaslot_required_hint:
      'Кнопка появится только после того, как заполнены и текст, и URL.',

    upload_accept_hint: 'PNG / JPEG / WEBP / GIF · до 5 МБ',
    upload_image_set: 'изображение задано',
    upload_dropzone:
      'Нажмите, чтобы выбрать изображение, или перетащите файл сюда',
    upload_replace: 'Заменить',
    upload_remove: 'Удалить',
    upload_unsupported_type:
      'Неподдерживаемый тип: {type}. Разрешены: PNG, JPEG, WEBP, GIF, SVG.',
    upload_too_large: 'Файл {size} МБ — лимит {limit} МБ.',

    rte_placeholder: 'Введите текст…',
    rte_bold: 'Жирный (Cmd/Ctrl-B)',
    rte_italic: 'Курсив (Cmd/Ctrl-I)',
    rte_underline: 'Подчёркнутый (Cmd/Ctrl-U)',
    rte_color_default: 'По умолчанию',
    rte_color_accent: 'Акцент',
    rte_color_success: 'Успех',
    rte_color_danger: 'Опасность',
    rte_color_muted: 'Приглушённый',
    rte_color_brand: 'Бренд',

    issues_title: 'Проблемы',
    issues_no_issues:
      'Проблем нет ✓ Во всех блоках есть необходимое содержимое.',
    issues_summary_errors_one: 'ошибка',
    issues_summary_errors_other: 'ошибок',
    issues_summary_warnings_one: 'предупреждение',
    issues_summary_warnings_other: 'предупреждений',
    issues_summary_info: 'инфо',
    issues_click_to_jump: 'Нажмите на строку, чтобы перейти к блоку.',
    issues_severity_error: 'ОШИБКА',
    issues_severity_warn: 'ВНИМАНИЕ',
    issues_severity_info: 'ИНФО',
    issues_hidden_info: 'Скрыт на живом сайте.',

    langs_title: 'Языки контента',
    langs_description:
      'Добавьте больше одного языка, чтобы переводить контент сайта (BCP-47-коды: en, ru, de-ch). Язык по умолчанию — это то, что видят посетители первым, и фолбэк для пустых переводов. С одним языком редактор остаётся одноязычным — конфиг на диске не меняется.',
    langs_empty:
      'Дополнительных языков нет. Сайт показывается на одном языке.',
    langs_add_btn: '+ добавить язык',
    langs_placeholder: 'напр. en, ru, de-ch',
    langs_remove_title: 'Удалить {code}',
    langs_make_default_title:
      'Сделать {code} языком по умолчанию / фолбэком',
    langs_default_label: 'по умолчанию',
    langs_err_invalid:
      '«{code}» не является корректным кодом BCP-47 (примеры: en, ru, de-ch).',
    langs_err_duplicate: '«{code}» уже есть в списке.',

    docsec_title: 'Защита документов',
    docsec_description:
      'Встраивает на каждую страницу PDF подпись (email · время · IP) для каждого зрителя. Водяной знак накладывается на сервере при показе, поэтому хост никогда не отдаёт PDF без штампа. Пока водяной знак включён, прямое скачивание PDF запрещено — за исключением документов с включённой галочкой «Скачивание», когда оператор явно разрешил отдавать сырой PDF без штампа во вложении.',
    docsec_mode_legend: 'Режим водяного знака',
    docsec_mode_off_label: 'Выкл',
    docsec_mode_off_help:
      'Без наложения. PDF отдаются как загружены.',
    docsec_mode_corner_label: 'Угол',
    docsec_mode_corner_help:
      'Подпись в правом нижнем углу каждой страницы: email зрителя · время · замаскированный IP.',
    docsec_mode_compliance_label: 'Соответствие',
    docsec_mode_compliance_help:
      'Подпись сверху И снизу на каждой странице. Сложнее обрезать без видимых повреждений.',
    docsec_color_label: 'Цвет подписи',
    docsec_color_hint:
      'Оставьте пустым, чтобы использовать нейтральный серый.',
    docsec_color_err:
      '«{value}» не является 6-значным hex-цветом (пример: #888888).',
    docsec_text_label: 'Произвольный текст подписи (необязательно)',
    docsec_text_placeholder:
      'напр. «КОНФИДЕНЦИАЛЬНО — Дело #123»',
    docsec_text_hint:
      'Добавляется к подписи на каждой странице: email · время · IP · <ваш текст>. Используйте для ссылок на NDA или указания юрисдикции. Максимум 80 символов; управляющие символы и неподдерживаемые глифы заменяются на ?.',
    docsec_preview_as_label:
      'Разрешить оператору режим «предпросмотр от <email>»',
    docsec_preview_as_help:
      'Публичный эндпоинт выдачи токенов принимает явный параметр viewer_email. Используйте, чтобы продемонстрировать «вот что видит investor@example.com», не входя под ним. По умолчанию выключено — каждый анонимный зритель помечается как anonymous@<ip>.',

    summary_menu_items_one: '{n} пункт меню',
    summary_menu_items_few: '{n} пункта меню',
    summary_menu_items_many: '{n} пунктов меню',
    summary_pdfs_one: '{n} PDF',
    summary_pdfs_few: '{n} PDF',
    summary_pdfs_many: '{n} PDF',
    summary_items_one: '{n} запись',
    summary_items_few: '{n} записи',
    summary_items_many: '{n} записей',
    summary_qa_pairs_one: '{n} пара вопрос/ответ',
    summary_qa_pairs_few: '{n} пары вопрос/ответ',
    summary_qa_pairs_many: '{n} пар вопрос/ответ',
    summary_tiles_one: '{n} плитка',
    summary_tiles_few: '{n} плитки',
    summary_tiles_many: '{n} плиток',
    summary_people_one: '{n} человек',
    summary_people_few: '{n} человека',
    summary_people_many: '{n} человек',
    summary_images_one: '{n} изображение',
    summary_images_few: '{n} изображения',
    summary_images_many: '{n} изображений',
    summary_logos_one: '{n} логотип',
    summary_logos_few: '{n} логотипа',
    summary_logos_many: '{n} логотипов',
    summary_events_one: '{n} событие',
    summary_events_few: '{n} события',
    summary_events_many: '{n} событий',
    summary_lps_one: '{n} LP',
    summary_lps_few: '{n} LP',
    summary_lps_many: '{n} LP',
    summary_height_label: 'высота {h}',
    summary_hairline: 'тонкая линия',
    summary_sparkline: 'спарклайн',
    summary_anonymous: 'анон',
    summary_untitled_hero: 'баннер без заголовка',
    summary_image_only: 'только изображение',
    summary_empty: 'пусто',
    summary_text_section: 'текстовый блок',
    summary_no_contact: 'нет контактных данных',
    summary_unconfigured_cta: 'CTA не настроена',
    summary_footer: 'подвал',
  },
};

export default ru;

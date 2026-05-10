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
    hostDetailColFqdn: 'FQDN',
    hostDetailColSlug: 'Слаг',
    hostDetailColTls: 'TLS',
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
  },
};

export default ru;

/**
 * UIStrings — the full shape of all translated admin-UI chrome strings.
 *
 * Extended additively. Every locale file (en.ts, ru.ts, …) must implement
 * every key. TypeScript will flag missing keys at compile time.
 */
export interface UIStrings {
  brand: string;
  nav: {
    dashboard: string;
    hosts: string;
    sites: string;
    domains: string;
    audit: string;
    users: string;
    twofa: string;
    password: string;
    license: string;
    branding: string;
    adminDomain: string;
    customers: string;
    updates: string;
  };
  sidebar: {
    signedInAs: string;
    signOut: string;
    language: string;
  };
  locales: {
    en: string;
    ru: string;
  };
  login: {
    subtitle: string;
    email: string;
    password: string;
    submit: string;
    submitting: string;
    tooManyAttempts: string;
    invalidCreds: string;
    signInCodeFailed: string;
    postTwofaFailure: string;
    lastLogin: string;
    unfamiliarIp: string;
    from: string;
  };
  users: {
    title: string;
    subtitle: string;
    seatsInUse: string;
    seatsUnlimited: string;
    licenseLabel: string;
    colEmail: string;
    colRole: string;
    colCreated: string;
    colStatus: string;
    statusActive: string;
    statusLocked: string;
    you: string;
    addTitle: string;
    capReached: string;
    fieldEmail: string;
    fieldPassword: string;
    fieldConfirm: string;
    create: string;
    creating: string;
    delete: string;
    deleteConfirm: string;
    errPasswordMin: string;
    errPasswordMismatch: string;
    errCreate: string;
    errDelete: string;
    noteCreated: string;
    titleSelf: string;
    titleDelete: string;
  };
  sites: {
    languagesChipPrefix: string;
    openDesignLanguages: string;
    singleLangCallout: string;
    addLanguage: string;
  };
  // iter-3 B10: top-level page headings. Body text inside pages stays
  // English for now (operators read English forms; only the headings
  // and primary nav are translated).
  pages: {
    dashboard: string;
    hostsList: string;
    hostsAdd: string;
    sitesList: string;
    sitesNew: string;
    sitesImport: string;
    domainsList: string;
    domainsAttach: string;
    audit: string;
    settingsAdminDomain: string;
    settingsBranding: string;
    settingsCustomers: string;
    settingsPassword: string;
    settingsTwofa: string;
    systemUpdates: string;
    systemLicense: string;
    grants: string;
    notFoundTitle: string;
    notFoundBody: string;
    notFoundBack: string;
    auditDescription: string;
    auditFilterAll: string;
    auditFilterLogins: string;
    auditEmpty: string;
    auditExportCsv: string;
    customersIntroP1Label: string;
    customersIntroP1Body: string;
    customersIntroP2Label: string;
    customersIntroP2Hosts: string;
    customersIntroP2Users: string;
    customersIntroP2Customers: string;
    customersIntroP3: string;
    brandingNoChanges: string;
    brandingUpdated: string;
    attachAdminBusyHint: string;
    hostsEmpty: string;
    hostsEmptyAddOne: string;
    hostsColLabel: string;
    hostsColIp: string;
    hostsColStatus: string;
    hostsColBootstrap: string;
    hostsColRenderer: string;
    hostsColSchemas: string;
    hostsColView: string;
    domainsEmpty: string;
    resetTwofaShort: string;
    resetTwofaTooltip: string;
  };
}

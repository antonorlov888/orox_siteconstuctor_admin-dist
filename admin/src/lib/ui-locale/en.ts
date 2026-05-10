import type { UIStrings } from './types';

const en: UIStrings = {
  brand: 'SPV Admin',
  nav: {
    dashboard: 'Dashboard',
    hosts: 'Hosts',
    sites: 'Sites',
    domains: 'Domains',
    audit: 'Audit',
    users: 'Users',
    twofa: '2FA',
    password: 'Password',
    license: 'License',
    branding: 'Branding',
    adminDomain: 'Admin domain',
    customers: 'Customers',
    updates: 'Updates',
  },
  sidebar: {
    signedInAs: 'Signed in as',
    signOut: 'Sign out',
    language: 'Language',
  },
  locales: {
    en: 'English',
    ru: 'Русский',
  },
  login: {
    subtitle: 'Sign in to manage your fleet.',
    email: 'Email',
    password: 'Password',
    submit: 'Sign in',
    submitting: 'Signing in…',
    tooManyAttempts: 'Too many attempts. Wait a minute and try again.',
    invalidCreds: 'Invalid email or password',
    signInCodeFailed: 'Could not send a sign-in code. Try again in a minute.',
    postTwofaFailure: 'Sign-in failed after 2FA — please start again.',
    lastLogin: 'Last login',
    unfamiliarIp: 'unfamiliar IP',
    from: 'from',
    forgot: 'Forgot password?',
  },
  users: {
    title: 'Admin users',
    subtitle:
      'Create additional admin logins. All new users have the admin role (Sprint C will add per-site grants).',
    seatsInUse: 'Seats in use',
    seatsUnlimited: 'unlimited — no license cap read',
    licenseLabel: 'license',
    colEmail: 'Email',
    colRole: 'Role',
    colCreated: 'Created',
    colStatus: 'Status',
    statusActive: 'active',
    statusLocked: 'locked',
    you: '(you)',
    addTitle: 'Add admin user',
    capReached:
      'License cap reached. Contact your licensor to raise the cap or delete a user first.',
    fieldEmail: 'Email',
    fieldPassword: 'Password (min 12 chars)',
    fieldConfirm: 'Confirm password',
    create: 'Create user',
    creating: 'Creating…',
    delete: 'Delete',
    deleteConfirm: 'Delete {email}? This cannot be undone.',
    errPasswordMin: 'Password must be at least 12 characters.',
    errPasswordMismatch: 'Passwords do not match.',
    errCreate: 'Could not create user.',
    errDelete: 'Could not delete user.',
    noteCreated: 'Created {email}. They can now sign in.',
    titleSelf: 'Cannot delete your own account',
    titleDelete: 'Delete this user',
  },
  sites: {
    languagesChipPrefix: 'Languages:',
    openDesignLanguages: 'Open Design → Languages',
    singleLangCallout: 'This site is single-language.',
    addLanguage: 'Add another language',
  },
  pages: {
    dashboard: 'Dashboard',
    hostsList: 'Hosts',
    hostsAdd: 'Add host',
    sitesList: 'Sites',
    sitesNew: 'New site',
    sitesImport: 'Import site (.orxsite)',
    domainsList: 'Domains',
    domainsAttach: 'Attach domain',
    audit: 'Audit log',
    settingsAdminDomain: 'Admin domain',
    settingsBranding: 'Branding',
    settingsCustomers: 'Customers',
    settingsPassword: 'Change password',
    settingsTwofa: 'Two-factor authentication',
    systemUpdates: 'Updates',
    systemLicense: 'License',
    grants: 'Grants',
    notFoundTitle: 'Page not found',
    notFoundBody: 'The page you tried to open does not exist or has been moved.',
    notFoundBack: 'Back to dashboard',
    auditDescription:
      'Append-only audit trail of admin actions. Sealed with an HMAC chain — verify with the bundled CLI.',
    auditFilterAll: 'All',
    auditFilterLogins: 'Logins only',
    auditEmpty: 'No audit events yet.',
    auditExportCsv: 'Export CSV ↓',
    customersIntroP1Label: 'What this is:',
    customersIntroP1Body:
      'a private notebook for the operator, NOT something the customer sees. Stores facts you would otherwise keep in a spreadsheet — VM IPs, hosting-panel URLs, edge-router credentials, anything you want remembered per customer.',
    customersIntroP2Label: 'How it differs from Hosts and Users:',
    customersIntroP2Hosts:
      'Hosts (left nav) are the host VMs this admin actively deploys to — bearer tokens, SSH keys, one row per running host.',
    customersIntroP2Users:
      'Users (Settings → Users) are people who log in to this admin panel.',
    customersIntroP2Customers:
      'Customers (this page) is freeform metadata about the deployment around a host. Nothing here drives runtime behaviour — it’s your reference desk.',
    customersIntroP3:
      'Credentials are AES-256-GCM encrypted at rest with AAD bound to row.id; only superadmins can read them.',
    brandingNoChanges: 'No changes to save.',
    brandingUpdated: 'Branding updated.',
    attachAdminBusyHint: 'Attaching… (~30s, do not close this tab)',
    confirmCancel: 'Cancel',
    confirmRemoveHostBtn: 'Remove',
    confirmRemoveHostTitle: 'Remove this host?',
    confirmRemoveHostBody:
      'This is the most destructive action in the admin.\n\n' +
      '• The host record (encrypted SSH credentials, bearer token, audit) is wiped from the admin DB.\n' +
      '• All domain mappings and deploy history attached to this host are removed.\n' +
      '• Site files on the host VM itself are NOT touched. The VM keeps running and will keep serving its sites until you tear it down separately.\n\n' +
      'You will need to re-bootstrap if you want the admin to manage this host again.',
    confirmRemoveHostConfirm: 'Remove host',
    confirmDetachDomainBtn: 'Detach',
    confirmDetachDomainTitleTpl: 'Detach {fqdn}?',
    confirmDetachDomainBodyTpl:
      "This removes the admin's record of {fqdn} and stops routing requests through the host. " +
      'The site files on the host VM are NOT deleted.\n\n' +
      'Heads up: visitors who bookmarked https://{fqdn}/ will see a browser certificate error after detach (the nginx server block goes away; nginx falls back to the self-signed bootstrap cert). The Let\'s Encrypt cert on disk is preserved so re-attach works without a fresh certbot run, but the cert error during the gap is unavoidable.',
    confirmDetachDomainConfirm: 'Detach',
    confirmResetTwofaBtn: 'Reset 2FA',
    confirmResetTwofaTitleTpl: 'Reset 2FA for {email}?',
    confirmResetTwofaBody:
      'Use only when the user has lost their authenticator device AND their recovery codes. ' +
      'After reset they can sign in with email + password and re-enroll 2FA on their own from /settings/twofa. ' +
      'This action is audited.',
    confirmResetTwofaConfirm: 'Reset 2FA',
    confirmDeleteUserBody:
      'This permanently removes the user from the admin. They will no longer be able to sign in, ' +
      'and their audit history is preserved but de-associated. This cannot be undone.',
    dashboardCardHosts: 'Hosts',
    dashboardCardDomains: 'Domains',
    dashboardCardDeploys: 'Deploys',
    dashboardCardDeploysAllTime: 'all-time',
    dashboardRecentDeploys: 'Recent deploys',
    dashboardColWhen: 'When',
    dashboardColHost: 'Host',
    dashboardColSlug: 'Slug',
    dashboardColStatus: 'Status',
    dashboardColMessage: 'Message',
    dashboardAllSites: 'All sites',
    dashboardActiveTotal: 'active / total',
    hostDetailDetails: 'Details',
    hostDetailIp: 'IP',
    hostDetailSshPort: 'SSH port',
    hostDetailBootstrap: 'Bootstrap',
    hostDetailRendererVersion: 'Renderer version',
    hostDetailSupportedSchemas: 'Supported schemas',
    hostDetailCreated: 'Created',
    hostDetailCredentials: 'Credentials',
    hostDetailCredentialsValue: 'encrypted at rest (AES-256-GCM, key v{version})',
    hostDetailSshHostKey: 'SSH host key',
    hostDetailPinnedCommit: 'Pinned commit',
    hostDetailNotYetCaptured: '— (not yet captured)',
    hostDetailNotYetSet: '— (not yet set)',
    hostDetailBootstrapSteps: 'Bootstrap steps',
    hostDetailColStep: 'Step',
    hostDetailColStatus: 'Status',
    hostDetailColDetails: 'Details',
    hostDetailNoSteps: 'No step log yet.',
    hostDetailDomainsOn: 'Domains on this host',
    hostDetailNoDomains: 'No domains attached.',
    hostDetailColFqdn: 'FQDN',
    hostDetailColSlug: 'Slug',
    hostDetailColTls: 'TLS',
    hostDetailColYes: 'yes',
    hostDetailColNo: 'no',
    hostDetailRecentDeploys: 'Recent deploys',
    hostDetailNoDeploys: 'None.',
    hostDetailResumeBootstrap: 'Resume bootstrap',
    auditColWhen: 'When',
    auditColActor: 'Actor',
    auditColIp: 'IP',
    auditColAction: 'Action',
    auditColTarget: 'Target',
    auditColMeta: 'Meta',
    customersAddBtn: '+ Add customer',
    customersEmpty: 'No customers yet — click + Add customer.',
    loginForgot: 'Forgot password?',
    siteHttpWarning:
      'This site has no HTTPS domain attached. Investors are reaching it over plain HTTP at the host\'s IP — content is unencrypted in transit and there is no HSTS to prevent downgrade. For a fund-grade deployment, attach a domain with TLS before sharing the URL externally.',
    siteHttpWarningCta: 'Attach a domain →',
    hostsEmpty: 'No hosts yet.',
    hostsEmptyAddOne: 'Add one',
    hostsColLabel: 'Label',
    hostsColIp: 'IP',
    hostsColStatus: 'Status',
    hostsColBootstrap: 'Bootstrap',
    hostsColRenderer: 'Renderer',
    hostsColSchemas: 'Schemas',
    hostsColView: 'View',
    domainsEmpty: 'No domains attached yet.',
    resetTwofaShort: 'Reset 2FA',
    resetTwofaTooltip:
      'Clear this user’s 2FA enrolment so they can re-enrol on next sign-in. Use only after identity verification.',

    // /system/updates page
    systemUpdatesDescription:
      'The admin VM auto-polls GitHub every minute for new releases. Use this page to check the current and latest version, or to trigger an update on demand instead of waiting for the timer.',
    systemUpdatesVersionsHeading: 'Versions',
    systemUpdatesAutoUpdateHeading: 'Auto-update',
    systemUpdatesWhatRunDoesHeading: 'What "Run update now" does',
    systemUpdatesInstalled: 'Installed',
    systemUpdatesLatestPublished: 'Latest published',
    systemUpdatesAutoPollCadence: 'Auto-poll cadence',
    systemUpdatesAutoPollCadenceValue: 'every {seconds}s (ff-admin-update.timer)',
    systemUpdatesUnknownReleaseTagMissing: 'unknown (release-tag file missing)',
    systemUpdatesCouldNotReachGithub: "couldn't reach GitHub",
    systemUpdatesUpdateAvailable: 'Update available',
    systemUpdatesAutoUpdateOffHint:
      'Auto-update is OFF. Click "Run update now" to install manually.',
    systemUpdatesAutoUpdateOnHint:
      'The auto-update timer will pull this within {seconds}s. Or click below to trigger it now.',
    systemUpdatesUpToDate: '✓ Up to date.',
    systemUpdatesCheckForUpdates: 'Check for updates',
    systemUpdatesChecking: 'Checking…',
    systemUpdatesRunUpdateNow: 'Run update now',
    systemUpdatesTriggering: 'Triggering…',
    systemUpdatesTooltipAlreadyRunning: 'An update is already running.',
    systemUpdatesTooltipPullNow: 'Pull the latest release now and restart ff-admin.',
    systemUpdatesTooltipNoUpdate: 'No update available; nothing to pull.',
    systemUpdatesConfirmRunNow:
      'Run the update job now?\n\nThe admin will pull the latest release, install it, and restart ff-admin. Your current session may end for ~10 seconds.',
    systemUpdatesUpdateTriggered: 'Update triggered.',
    systemUpdatesConnectionDropped: 'Update triggered. Connection dropped — refresh in 10 seconds.',
    systemUpdatesPhaseQueued: 'Queued',
    systemUpdatesPhaseInstalling: 'Installing',
    systemUpdatesPhaseDone: 'Done',
    systemUpdatesUpdateCompleted: 'completed',
    systemUpdatesUpdateFailed: 'failed',
    systemUpdatesUpdateInProgress: 'in progress',
    systemUpdatesActiveRunHeadingPrefix: 'Update',
    systemUpdatesSourceLabel: 'source',
    systemUpdatesElapsedLabel: 'elapsed',
    systemUpdatesAutoStatusLabel: 'Status',
    systemUpdatesAutoStatusOn: 'ON',
    systemUpdatesAutoStatusOff: 'OFF',
    systemUpdatesAutoOnDescription: 'Both timers are firing. New releases install automatically.',
    systemUpdatesAutoOffDescription:
      'Both timers are stopped. The admin will not auto-update — only the manual button works.',
    systemUpdatesStopAutoUpdate: 'Stop auto-update',
    systemUpdatesStopping: 'Stopping…',
    systemUpdatesResumeAutoUpdate: 'Resume auto-update',
    systemUpdatesStarting: 'Starting…',
    systemUpdatesTooltipStop: 'Stop both auto-update timers. Manual updates remain available.',
    systemUpdatesTooltipResume: 'Re-enable both auto-update timers.',
    systemUpdatesLoading: 'Loading…',
    systemUpdatesWhatBullet1:
      'Queues a poll-and-run job via ff-admin-poll.service (returns instantly).',
    systemUpdatesWhatBullet2:
      'The unit runs update-poll-fallback (enqueue) then update-runner.sh → update-worker.js.',
    systemUpdatesWhatBullet3:
      'Worker checks out the new tag, runs prisma migrate deploy, npm ci + next build, restarts ff-admin, then rolls out the new commit to every host.',
    systemUpdatesWhatBullet4:
      'Total wall-clock: ~2 minutes. Your session ends briefly during the restart; sign in again at the same URL.',

    // /hosts list — status localised values
    hostsStatusPending: 'pending',
    hostsStatusActive: 'active',
    hostsStatusError: 'error',
    hostsStatusProvisioning: 'provisioning',
    hostsBootstrapStatePending: 'pending',
    hostsBootstrapStateOk: 'ok',

    // /hosts/[id] — host stats + fail2ban
    hostStatsHeading: 'Host stats',
    hostStatsRefresh: 'Refresh',
    hostStatsRefreshing: 'Refreshing…',
    hostStatsDiskLabel: '/var/sites disk',
    hostStatsRamLabel: 'RAM used',
    hostStatsLoadAvgLabel: 'Load avg (1/5/15)',
    hostStatsCpuSuffix: 'CPU',
    hostStatsCpuSuffixPlural: 'CPUs',
    hostStatsUptimeLabel: 'Uptime',
    hostStatsFailedPrefix: 'Failed',
    fail2banHeading: 'fail2ban',
    fail2banBannedSuffix: 'banned',
    fail2banRefresh: 'Refresh',
    fail2banColIp: 'IP',
    fail2banColJail: 'Jail',
    fail2banColAction: 'Action',
    fail2banUnban: 'Unban',
    fail2banBan: 'Ban',
    fail2banNoActiveBans: 'No active bans.',
    fail2banUnbanError: 'Could not unban',
    fail2banBanError: 'Could not ban',
    fail2banFailedPrefix: 'Failed',

    // /hosts/new
    hostsNewHeading: 'Add host',
    hostsNewDescription:
      'The admin will SSH in, upload the runtime source, and run bootstrap.sh. Progress per phase is shown live below.',
    hostsNewFieldLabel: 'Label',
    hostsNewLabelPlaceholder: 'eu-frankfurt-01',
    hostsNewFieldIp: 'IP address',
    hostsNewIpPlaceholder: '203.0.113.4',
    hostsNewFieldSshPort: 'SSH port',
    hostsNewFieldSshUser: 'SSH user',
    hostsNewSshAuthMethod: 'SSH auth method',
    hostsNewAuthKey: 'SSH private key (recommended)',
    hostsNewAuthPassword: 'Password',
    hostsNewAuthHelp:
      "Use Password only when the customer's edge router (e.g. VyOS-NAT) blocks key-only login or forces a non-22 port. Passwords are stored AES-256-GCM encrypted at rest, same envelope as keys.",
    hostsNewKeyLabel: 'SSH private key (PEM) — stored AES-256-GCM encrypted',
    hostsNewKeyHelp:
      'Accepts OpenSSH (BEGIN OPENSSH PRIVATE KEY) or PEM RSA/EC (BEGIN RSA PRIVATE KEY). Passphrase-protected keys are not supported — use an unencrypted key for now.',
    hostsNewKeyPlaceholder:
      '-----BEGIN OPENSSH PRIVATE KEY-----\n...\n-----END OPENSSH PRIVATE KEY-----\n\nOr upload the key file above.',
    hostsNewPasswordLabel: 'SSH password — stored AES-256-GCM encrypted',
    hostsNewPasswordShow: 'Show',
    hostsNewPasswordHide: 'Hide',
    hostsNewPasswordHelp:
      "The password is sent to ssh2's connect option directly — never interpolated into a shell command. Keyboard-interactive fallback is enabled for hardened sshd configs.",
    hostsNewSshPreviewIntro: 'Admin will run this connection (equivalent to):',
    hostsNewSshPreviewSuffix: '# then enter password',
    hostsNewSubmit: 'Add host and run bootstrap',
    hostsNewCancel: 'Cancel',
    hostsNewBootstrapInProgress: 'Bootstrapping host',
    hostsNewBootstrapComplete: 'Bootstrap complete',
    hostsNewBootstrapFailed: 'Bootstrap failed',
    hostsNewElapsedLabel: 'elapsed',
    hostsNewHostCreated: 'Host created:',
    hostsNewHideDetails: 'Hide details',
    hostsNewShowDetails: 'Show details',
    hostsNewBackToHosts: 'Back to hosts',
    hostsNewTryAgain: 'Try again',
    hostsNewPhaseConnect: 'Connect',
    hostsNewPhaseSystem: 'System prep',
    hostsNewPhaseBuild: 'Build host-api + renderer',
    hostsNewPhaseTls: 'TLS + nginx',
    hostsNewPhaseService: 'Service + hardening',
    hostsNewPhaseVerify: 'Verify',

    // /sites list
    sitesEmptyState: 'No sites yet. You need at least one active host, then create a site.',

    // /sites/new
    sitesNewDescription:
      'Creates a minimal SiteConfig on the selected host. The host-api is reached over an SSH tunnel; no public-IP requests are made.',
    sitesNewNoActiveHosts: 'No active hosts available.',
    sitesNewAddOneFirst: 'Add one',
    sitesNewHostLabel: 'Host VM',
    sitesNewHostEmptySuffix: '(empty)',
    sitesNewHostHelp: 'Target host. Must be active.',
    sitesNewSlugLabel: 'URL slug',
    sitesNewSlugSuggestion: '(optional — defaults to {slug} on an empty host)',
    sitesNewSlugUrlLabel: 'URL depends on what exists on this host:',
    sitesNewSlugUrlFirst: 'First site on the host:',
    sitesNewSlugUrlAlsoReachable: 'automatically made the default — also reachable at',
    sitesNewSlugUrlAdditional: 'Additional sites:',
    sitesNewSlugUrlDomain: 'With a domain attached:',
    sitesNewSlugUrlPattern: 'Lowercase letters, digits, hyphen. 2–50 characters.',
    sitesNewSlugTitle: '2–50 characters: lowercase letters, digits, hyphen',
    sitesNewBtnCreateNew: 'Create new',
    sitesNewBtnImport: 'Import .orxsite',
    sitesNewSlugErr: 'slug must match [a-z0-9-]{2,50}',
    sitesNewCreatingBtn: 'Creating…',
    sitesNewCreateBtn: 'Create site & open editor',
    sitesNewCancel: 'Cancel',
    sitesNewImportFileLabel: '.orxsite file',
    sitesNewImportFileHelp:
      "Signed export from another Orox admin install licensed to the same customer. Imports onto a different customer's admin are rejected server-side.",
    sitesNewImportTargetSlugLabel: 'Target slug (optional — defaults to the exported slug)',
    sitesNewImportTargetSlugPlaceholder: 'leave blank to keep',
    sitesNewImportOverwrite: 'Overwrite if slug already exists on target',
    sitesNewImportPickFirst: 'Pick a .orxsite file first.',
    sitesNewImportImporting: 'Importing…',
    sitesNewImportSubmit: 'Import & open editor',
    sitesNewImportedFromTpl:
      'Imported from {label}/{slug} (exported {at}). Opening editor…',

    // /domains/new
    domainsNewDescription:
      "Admin runs a DNS preflight against 1.1.1.1 and 8.8.8.8 first. We only call the host to issue a Let's Encrypt certificate if both resolvers already return the host's IP for this FQDN.",
    domainsNewNoActiveHosts: 'No active hosts available.',
    domainsNewHostLabel: 'Host',
    domainsNewFqdnLabel: 'FQDN',
    domainsNewSlugLabel: 'Site slug',
    domainsNewSlugCustomOption: '— Other (type custom slug) —',
    domainsNewSlugNewHostHint:
      'This host has no deployed sites yet — type a slug to create one on first deploy.',
    domainsNewPreflightDetails: 'DNS preflight details:',
    domainsNewSubmit: 'Attach domain',
    domainsNewSubmitting: 'Checking DNS and calling host…',

    // /audit
    auditExportTooltipUnlicensed:
      'Export requires the audit-export feature on your license. Contact your licensor to enable it.',
    auditExportLockedLabel: 'Export CSV (not on this license)',
    auditExportTooltipEnabled:
      'Download the full audit log as CSV (RFC 4180). Included rows match the filter above. Writes an audit.export row.',

    // /settings/admin-domain
    settingsAdminDomainDescription:
      "Attach an FQDN to the admin control plane and switch from the self-signed bootstrap URL to a Let's Encrypt-issued HTTPS cert.",
    settingsAdminDomainCurrentState: 'Current state',
    settingsAdminDomainFqdnNone: 'none — admin still on bootstrap URL',
    settingsAdminDomainEmailMissing: '— (ADMIN_EMAIL missing in .env)',
    settingsAdminDomainHeadingChange: 'Re-attach or change domain',
    settingsAdminDomainHeadingAttach: 'Attach a domain',
    settingsAdminDomainStep1:
      "At your DNS registrar, create an A record from the FQDN to this VM's public IP.",
    settingsAdminDomainStep2:
      'Wait until the record propagates to public resolvers (usually 1–5 min). You can verify with nslookup <fqdn> 1.1.1.1.',
    settingsAdminDomainStep3:
      'Submit the form. Admin will rewrite the nginx server_name, run certbot --nginx, update NEXTAUTH_URL, and restart itself.',
    settingsAdminDomainStep4:
      'Your current session will end. Log back in at the new URL when admin reappears.',
    settingsAdminDomainFqdnLabel: 'Admin FQDN',
    settingsAdminDomainBtnAttach: 'Attach domain',
    settingsAdminDomainBtnChange: 'Change to this domain',
    settingsAdminDomainBtnAttaching: 'Attaching…',
    settingsAdminDomainBusyHint:
      "⏳ This usually takes ~30 seconds. Do not close this tab — admin will restart at the new domain when it's done.",
    settingsAdminDomainBlockedAdminEmail:
      "ADMIN_EMAIL is missing in /opt/ff-admin/admin/.env. Let's Encrypt requires a real registration email — set it and restart ff-admin, then refresh this page.",
    settingsAdminDomainConnLost:
      'Lost connection — admin probably restarted. Try logging in at https://{fqdn}/ now.',
    settingsAdminDomainSuccess:
      'Domain attached. Admin restarted — your current session is now invalid. Log in at:',

    // /settings/branding
    settingsBrandingDescription:
      'White-label the admin UI for your firm. Changes take effect on the next page load for every signed-in admin. Only superadmins can edit this page.',
    settingsBrandingProductName: 'Product name',
    settingsBrandingProductNamePlaceholder: 'e.g. Acme SPV Portal',
    settingsBrandingProductNameHelp:
      'Shown in the sidebar header and on the sign-in page. 1–80 chars.',
    settingsBrandingPrimaryColor: 'Primary colour',
    settingsBrandingPrimaryColorPickTitle: 'Pick a colour',
    settingsBrandingPrimaryColorPlaceholder: '#0b5fff or rgb(11,95,255) or hsl(…)',
    settingsBrandingPrimaryColorPreview: 'preview',
    settingsBrandingPrimaryColorHelp:
      'CSS colour — used for primary buttons, active-nav accents, focus rings.',
    settingsBrandingTagline: 'Sign-in tagline (optional)',
    settingsBrandingTaglinePlaceholder: 'e.g. Fund operations — authorised access only.',
    settingsBrandingTaglineHelp:
      'Appears under the product name on the sign-in page. Leave blank for the default copy.',
    settingsBrandingFavicon: 'Favicon (optional)',
    settingsBrandingFaviconPreview: 'favicon preview',
    settingsBrandingFaviconReset: 'Reset to default',
    settingsBrandingFaviconHelpTpl:
      'SVG, PNG, ICO, or WebP, ≤ {kb}KB. Square ≥ 32×32 recommended. SVG scales best across pinned tabs and high-DPI displays. Leave blank to use the default WECO icon.',
    settingsBrandingSavingBtn: 'Saving…',
    settingsBrandingSaveBtn: 'Save branding',
    settingsBrandingFaviconTooLargeTpl:
      'Favicon must be ≤ {max}KB. Got {got}KB.',
    settingsBrandingUpdatedHint:
      'Branding updated. Refresh any other tabs to see the new look.',

    // /settings/twofa
    settingsTwofaDescription:
      'WECO supports two 2FA methods: authenticator app (TOTP, RFC 6238 — recommended, AAL2-class) or email one-time code (5-minute TTL). Pick one per account.',
    settingsTwofaPerAccountLabel: 'Per-account enforcement:',
    settingsTwofaPerAccountText:
      'Once you enable 2FA on an account, every future login on that account requires it — independent of the global flag below.',
    settingsTwofaGlobalLabel: 'Global enforcement (FF_REQUIRE_2FA):',
    settingsTwofaGlobalOn: 'On — accounts without 2FA cannot log in.',
    settingsTwofaGlobalOff:
      "Off — accounts that haven't opted in can still log in with password only.",
    settingsTwofaSmtpLabel: 'SMTP (email-2FA only):',
    settingsTwofaSmtpConfigured: 'Configured (SMTP_URL + SMTP_FROM set).',
    settingsTwofaSmtpNotConfigured:
      'Not configured — email codes only surface in the audit log.',
    settingsTwofaTotpHeading: 'Authenticator app (TOTP)',
    settingsTwofaTotpActiveSuffix: ' — active',
    settingsTwofaEmailHeading: 'Email one-time code',
    settingsTwofaEmailActiveSuffix: ' — active',
    settingsTwofaEnabledLabel: 'Enabled',
    settingsTwofaEnabledEmailDesc: 'email codes active.',
    settingsTwofaDisableBtn: 'Disable 2FA',
    settingsTwofaDisablingBtn: 'Disabling…',
    settingsTwofaConfirmingPrompt:
      'Enter the 6-digit code we just emailed you to finish turning on 2FA.',
    settingsTwofaSmtpNote:
      'SMTP is not configured — no email was sent. Configure SMTP_URL in admin/.env to deliver codes.',
    settingsTwofaCodeConfirm: 'Confirm',
    settingsTwofaConfirmingBtn: 'Confirming…',
    settingsTwofaResendBtn: 'Resend',
    settingsTwofaSmtpEnrollHint:
      'Note: SMTP is not configured. You can still enroll, but codes will only surface in the audit log until SMTP_URL + SMTP_FROM are set.',
    settingsTwofaEnableBtn: 'Enable 2FA',
    settingsTwofaStartingBtn: 'Starting…',
    settingsTwofaTotpEnabledLabel: '● TOTP enabled',
    settingsTwofaTotpEnabledDesc:
      ' — codes from your authenticator app are required at login. Recovery codes were shown at enrollment; if you lost them, disable + re-enroll.',
    settingsTwofaTotpDisableBtn: 'Disable TOTP',
    settingsTwofaTotpDisablingBtn: 'Disabling…',
    settingsTwofaTotpDisablePrompt:
      'Email 2FA fallback will resume. Type your password to confirm.',
    settingsTwofaTotpDisableTitle: 'Disable TOTP?',
    settingsTwofaCurrentPasswordPlaceholder: 'Current password',
    settingsTwofaCancelBtn: 'Cancel',
    settingsTwofaTotpStep1:
      'Step 1. Scan this QR code with Google Authenticator / Authy / 1Password / Bitwarden.',
    settingsTwofaTotpScanAlt: 'TOTP QR',
    settingsTwofaTotpCannotScan: "Can't scan? Enter the code by hand.",
    settingsTwofaTotpStep2:
      'Step 2 — IMPORTANT. Save these recovery codes now. Each is one-shot and irrecoverable. Lose your phone without these and you lose access.',
    settingsTwofaTotpDownloadTxt: 'Download as .txt',
    settingsTwofaTotpStep3:
      'Step 3. Enter the current 6-digit code from your authenticator app to confirm.',
    settingsTwofaTotpVerifyingBtn: 'Verifying…',
    settingsTwofaTotpConfirmBtn: 'Confirm + enable TOTP',
    settingsTwofaPasswordPrompt:
      'Confirm your password to start authenticator-app enrollment. This protects you against someone with a stolen session enrolling their own TOTP and locking you out.',
    settingsTwofaContinueBtn: 'Continue',
    settingsTwofaTotpIdleDescription:
      'Authenticator app (TOTP, RFC 6238) is the recommended 2FA — works without email, meets AAL2, and the secret never leaves your phone.',
    settingsTwofaTotpAal2Title: 'NIST 800-63B Authenticator Assurance Level 2',
    settingsTwofaTotpSwitchBtn: 'Switch from email to authenticator app',
    settingsTwofaTotpSetupBtn: 'Set up authenticator app',
    settingsTwofaTotpGeneratingBtn: 'Generating…',
    settingsTwofaCouldNotStart: 'Could not start enrollment.',
    settingsTwofaCouldNotConfirm: 'Could not confirm the code.',
    settingsTwofaCouldNotDisable: 'Could not disable 2FA.',
    settingsTwofaWrongPasswordTotp:
      'Wrong password — TOTP enrollment requires re-confirming your current password.',
    settingsTwofaCodeMismatchTotp:
      'Code did not match. Try the latest one from your app.',
    settingsTwofaTotpDisableFailed: 'Disable failed.',
    settingsTwofaSmtpEnrollNotSent:
      'SMTP is not configured — no email was sent. Configure SMTP_URL in admin/.env to deliver codes.',

    // /settings/password
    settingsPasswordSignedInAs: 'Signed in as',
    settingsPasswordSignedInAsUnknown: 'unknown',
    settingsPasswordCurrentField: 'Current password',
    settingsPasswordNewFieldTpl: 'New password (min {min} chars)',
    settingsPasswordConfirmField: 'Confirm new password',
    settingsPasswordSubmitBtn: 'Change password',
    settingsPasswordSubmittingBtn: 'Updating…',
    settingsPasswordErrShortTpl: 'New password must be at least {min} characters.',
    settingsPasswordErrMismatch: 'New passwords do not match.',
    settingsPasswordErrSame: 'New password must differ from the current one.',
    settingsPasswordErrCurrent: 'Current password is incorrect.',
    settingsPasswordOk: 'Password updated.',

    // /system/license
    licenseStatusActiveTpl: 'Active · {days} day(s) remaining',
    licenseStatusGraceTpl:
      'Expired — in 14-day grace period (writes blocked for new resources, deploys still allowed). Grace ends {date}.',
    licenseStatusExpired:
      'Expired past grace. Admin UI is read-only. Host VMs continue to serve visitors.',
    licenseDtIssued: 'Issued',
    licenseDtExpires: 'Expires',
    licenseDtSupport: 'Support tier',
    licenseDtFeatures: 'Features',
    licenseDtHosts: 'Hosts',
    licenseDtAdminUsers: 'Admin users',
    licenseFeaturesNone: 'none',
    licenseAtCap: 'at cap',
    licenseSupportCommunity: 'community',
    licenseLicenseIdLabel: 'License ID:',
    licenseNotInstalledHeading: 'License not installed',
    licenseNotInstalledHint:
      'Set FF_LICENSE_KEY in /opt/ff-admin/admin/.env or place the JWT at /etc/ff-admin/license.key (owner root, mode 0400), then restart the ff-admin systemd unit.',
    licenseInvalidHeading: 'License invalid',
    licenseRotateHeading: 'Rotate license',
    licenseRotateDescription:
      'Paste a renewal JWT issued by your licensor. Admin verifies the signature, refuses customer mismatches, then atomic-writes the new key to /etc/ff-admin/license.key and clears the in-process cache. No service restart required.',
    licenseRotateFieldLabel: 'New license JWT',
    licenseRotateFieldHelp:
      'One single line — whitespace is stripped before verification. Stays on this VM; never sent anywhere else.',
    licenseRotateBtn: 'Rotate license',
    licenseRotatingBtn: 'Rotating…',
    licenseRotateErrShort:
      'JWT looks too short. Paste the full key from the renewal email.',
    licenseRotateConfirm: 'Replace the current license with this new key?',
    licenseRotateOkTpl:
      'License rotated. Now {license} for {customer} · {hosts} host(s) · {users} admin user(s) · expires {expires}.',
  },
};

export default en;

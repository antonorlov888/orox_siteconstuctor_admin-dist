'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import type { AnyBlock, DocumentSecurity, LanguageCode, SiteConfig, Theme } from '@/types/blocks';
import { BLOCK_TYPES, ADDABLE_BLOCK_TYPES, getBlockTypeMeta, blockLabel, blockSummary, BlockEditor, makeBlock } from '@/components/BlockEditor';
import DesignEditor from '@/components/DesignEditor';
import IssuesPanel, { validateSiteConfig } from '@/components/BlockEditor/IssuesPanel';
import LanguagesPanel from '@/components/BlockEditor/LanguagesPanel';
import DocumentSecurityPanel from '@/components/BlockEditor/DocumentSecurityPanel';
import { DEFAULT_THEME } from '@/types/theme-presets';
import { LocaleContext, type LocaleContextValue } from '@/lib/i18n';
import type { UIStrings } from '@/lib/ui-locale/types';
import type { UILocale } from '@/lib/ui-locale';
import DeleteSiteButton from './DeleteSiteButton';
import SnapshotsPanel from './SnapshotsPanel';
import ActivityPanel from './ActivityPanel';
import InboxPanel from './InboxPanel';
import InvestorsPanel from './InvestorsPanel';
import SeoEditor from './SeoEditor';

type Tab = 'content' | 'design' | 'seo' | 'issues' | 'activity' | 'inbox' | 'investors';

/**
 * Site editor shell. Holds working copy of SiteConfig in state. User can:
 *   - add blocks of any of the 11 supported types
 *   - edit each block
 *   - reorder (up/down)
 *   - toggle visibility
 *   - remove
 *   - deploy → PUT /api/sites/:host/:slug  (which invokes deploy.ts
 *     including the per-slug advisory lock and capabilities check)
 *
 * Stage 3d — when `config.languages.length > 1` the header shows a small
 * tab strip (EN / RU / …). Switching re-renders every block editor with
 * the new active locale via LocaleContext. Single-language sites don't
 * show the strip — monolingual UX is preserved.
 */
export default function SiteEditor({
  hostId,
  slug,
  initial,
  publicUrl,
  siteStrings,
  blockEditorStrings,
  pageStrings,
  uiLocale,
  httpWarning,
  httpWarningCta,
}: {
  hostId: string;
  slug: string;
  initial: SiteConfig;
  /** URL for the "View live" button — attached domain if present, else
   *  the host IP's /site/<slug>/ catch-all path. Set by the server
   *  component (page.tsx) so this client component doesn't need to read
   *  the Host row. */
  publicUrl: string;
  /** Localised strings for the per-site chrome (languages chip, single-
   *  language callout). Threaded in from the server page via
   *  `getLocaleBundle()`. */
  siteStrings: UIStrings['sites'];
  /** v0.0.120 — i18n bundle for the BlockEditor + per-block instance
   *  controls (Anchor id / Padding / Visibility / etc.). Resolved on the
   *  server and passed down so we don't re-read cookies on the client. */
  blockEditorStrings: UIStrings['blockEditor'];
  /** v0.0.130 — i18n bundle for the SiteEditor toolbar / tabs (everything
   *  outside of the block editors themselves). */
  pageStrings: UIStrings['pages'];
  /** v0.0.130 — UI locale used to drive plural form selection in block
   *  summaries and any other CLDR-aware text. */
  uiLocale: UILocale;
  /** v0.0.98 P1 #27 — operator-facing warning rendered when the site has no
   *  HTTPS domain attached and is being served over plain HTTP at the IP. */
  httpWarning?: string;
  httpWarningCta?: string;
}) {
  const be = blockEditorStrings;
  const pt = pageStrings;
  // Memoise the localised BLOCK_TYPE_META so we don't rebuild the Record
  // on every render. The bundle reference is stable across renders (resolved
  // once on the server), so the dependency list is small.
  const blockTypeMeta = useMemo(() => getBlockTypeMeta(be), [be]);
  // Back-fill the default theme for v1 configs so the Design tab is always
  // editable (the actual on-disk config keeps whatever shape it has until
  // the user hits Deploy, at which point admin will PUT schema_version=2).
  const initialWithTheme: SiteConfig = {
    ...initial,
    theme: initial.theme ?? DEFAULT_THEME,
  };
  const [config, setConfig] = useState<SiteConfig>(initialWithTheme);
  const [tab, setTab] = useState<Tab>('content');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Refs keyed by block id so the Issues tab can scroll the matching
  // block into view + expand it when an issue row is clicked.
  const blockCardRefs = useRef<Map<string, HTMLDivElement | null>>(new Map());

  // Stage 3d — resolve language state. A site with no `languages` field is
  // single-language; the locale is 'en' by default and the tab strip stays
  // hidden. When the user adds languages via the Design tab the editor
  // tab-bar appears, and `locale` becomes the authoring locale.
  const languages: LanguageCode[] = config.languages ?? [];
  const defaultLang: LanguageCode = config.default_language ?? languages[0] ?? 'en';
  const effectiveLanguages = languages.length > 0 ? languages : [defaultLang];
  const [locale, setLocale] = useState<LanguageCode>(defaultLang);

  // Clamp `locale` back into the current list if the user removes the
  // language we were editing. Pure compute, no effect — this runs during
  // render and we call setLocale synchronously (React 18+ allows this).
  if (!effectiveLanguages.includes(locale)) {
    // Defer via microtask to avoid setState-in-render warnings.
    queueMicrotask(() => setLocale(defaultLang));
  }
  const localeCtx: LocaleContextValue = useMemo(
    () => ({
      locale: effectiveLanguages.includes(locale) ? locale : defaultLang,
      defaultLocale: defaultLang,
      languages: effectiveLanguages,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale, defaultLang, effectiveLanguages.join(',')],
  );

  // Validator runs on every render — cheap (pure schema walk, no network).
  // The tab badge shows the error count; warnings/infos don't bump it.
  const issues = useMemo(() => validateSiteConfig(config), [config]);
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  // v0.0.98 UX-11 — operators were missing warnings because the badge only
  // counted errors. Surface every actionable issue (errors + warnings) and
  // colour-code: red if any error, amber otherwise.
  const warnCount = issues.filter((i) => i.severity === 'warning').length;
  const issueBadgeCount = errorCount + warnCount;

  function setTheme(next: Theme) {
    setConfig((c) => ({ ...c, theme: next, schema_version: 2 }));
  }

  function setSiteLanguages(next: { languages: LanguageCode[] | undefined; default_language: LanguageCode | undefined }) {
    setConfig((c) => {
      const updated: SiteConfig = { ...c };
      if (next.languages && next.languages.length > 0) {
        updated.languages = next.languages;
      } else {
        delete updated.languages;
      }
      if (next.default_language) {
        updated.default_language = next.default_language;
      } else {
        delete updated.default_language;
      }
      return updated;
    });
  }

  // v0.0.127 — store the per-site SEO configuration. The panel emits
  // `undefined` when all fields are blank so we strip the key and keep
  // older sites byte-equivalent.
  function setSeo(next: SiteConfig['seo'] | undefined) {
    setConfig((c) => {
      const updated: SiteConfig = { ...c };
      if (next && Object.keys(next).length > 0) {
        updated.seo = next;
      } else {
        delete updated.seo;
      }
      return updated;
    });
  }

  // v0.0.77 — store the per-site watermark configuration. The panel emits
  // `undefined` when all fields collapse to defaults so we strip the key
  // and keep older sites byte-equivalent.
  function setDocumentSecurity(next: DocumentSecurity | undefined) {
    setConfig((c) => {
      const updated: SiteConfig = { ...c };
      if (next) {
        updated.document_security = next;
      } else {
        delete updated.document_security;
      }
      return updated;
    });
  }

  const toggleExpand = useCallback((id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /**
   * Called when the Issues panel asks us to reveal a specific block.
   * Switches to the Content tab, expands the block, and scrolls the
   * card into view.
   */
  const revealBlock = useCallback((blockId: string) => {
    setTab('content');
    setExpanded((prev) => {
      if (prev.has(blockId)) return prev;
      const next = new Set(prev);
      next.add(blockId);
      return next;
    });
    // Defer the scroll one frame so React has time to mount the expanded
    // editor; otherwise we scroll to the collapsed header height.
    requestAnimationFrame(() => {
      const el = blockCardRefs.current.get(blockId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  function replaceBlock(id: string, next: AnyBlock) {
    setConfig((c) => ({
      ...c,
      blocks: c.blocks.map((b) => (b.id === id ? next : b)),
    }));
  }

  function addBlock(type: (typeof BLOCK_TYPES)[number]) {
    const order = config.blocks.length;
    setConfig((c) => ({ ...c, blocks: [...c.blocks, makeBlock(type, order)] }));
  }

  function remove(id: string) {
    setConfig((c) => ({
      ...c,
      blocks: c.blocks
        .filter((b) => b.id !== id)
        .map((b, i) => ({ ...b, order: i })),
    }));
  }

  function move(id: string, delta: -1 | 1) {
    setConfig((c) => {
      const idx = c.blocks.findIndex((b) => b.id === id);
      const j = idx + delta;
      if (idx < 0 || j < 0 || j >= c.blocks.length) return c;
      const arr = [...c.blocks];
      const [x] = arr.splice(idx, 1);
      arr.splice(j, 0, x);
      return { ...c, blocks: arr.map((b, i) => ({ ...b, order: i })) };
    });
  }

  function toggleVisible(id: string) {
    setConfig((c) => ({
      ...c,
      blocks: c.blocks.map((b) =>
        b.id === id ? { ...b, visible: !b.visible } : b
      ),
    }));
  }

  async function deploy() {
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}`,
        {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(config),
        }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setMsg(pt.siteEditorDeployedTpl.replace('{version}', String(body.version)));
      setConfig((c) => ({ ...c, version: body.version }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const showLangTabs = effectiveLanguages.length > 1 && tab === 'content';

  // v0.0.98 P1 #27 — surface a clear warning when the published URL is
  // plain HTTP. The renderer-side fix is "attach a domain"; this is the
  // operator nudge.
  const isHttpOnly = publicUrl.startsWith('http://');

  return (
    <LocaleContext.Provider value={localeCtx}>
      {isHttpOnly && httpWarning && (
        <div
          role="alert"
          className="card"
          style={{
            borderColor: 'var(--warn)',
            background: 'rgba(241, 181, 86, 0.08)',
            color: 'var(--fg)',
            display: 'flex',
            gap: 12,
            alignItems: 'flex-start',
          }}
        >
          <span aria-hidden style={{ fontSize: 20, lineHeight: '1.2em' }}>⚠️</span>
          <div style={{ flex: 1 }}>
            <strong>HTTP-only</strong> · {publicUrl}
            <p style={{ margin: '6px 0 8px' }} className="small">{httpWarning}</p>
            {httpWarningCta && (
              <a className="btn small secondary" href="/domains/new">
                {httpWarningCta}
              </a>
            )}
          </div>
        </div>
      )}
      <div className="card">
        <div className="row">
          <span className="dim small">
            {pt.siteEditorVersionLabel} {config.version} · {pt.siteEditorSchemaLabel} v{config.schema_version}
            {config.theme?.preset ? ` · ${pt.siteEditorThemeLabel}: ${config.theme.preset}` : ''}
            {' · '}
            <button
              type="button"
              className="linklike"
              onClick={() => setTab('design')}
              title={siteStrings.openDesignLanguages}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'inherit',
                cursor: 'pointer',
                textDecoration: 'underline',
                textUnderlineOffset: 2,
                font: 'inherit',
              }}
            >
              {siteStrings.languagesChipPrefix} {effectiveLanguages.join(', ')}
            </button>
          </span>
          <div className="spacer" />
          <div className="row" style={{ gap: 4 }}>
            <button
              type="button"
              className={`btn small ${tab === 'content' ? '' : 'secondary'}`}
              onClick={() => setTab('content')}
            >
              {pt.siteEditorTabContent}
            </button>
            <button
              type="button"
              className={`btn small ${tab === 'design' ? '' : 'secondary'}`}
              onClick={() => setTab('design')}
            >
              {pt.siteEditorTabDesign}
            </button>
            <button
              type="button"
              className={`btn small ${tab === 'seo' ? '' : 'secondary'}`}
              onClick={() => setTab('seo')}
              title={pt.siteEditorTabSeoTooltip}
            >
              {pt.siteEditorTabSeo}
            </button>
            <button
              type="button"
              className={`btn small ${tab === 'issues' ? '' : 'secondary'}`}
              onClick={() => setTab('issues')}
              title={pt.siteEditorTabIssuesTooltip}
            >
              {pt.siteEditorTabIssues}
              {issueBadgeCount > 0 && (
                <span
                  title={
                    errorCount > 0 && warnCount > 0
                      ? pt.siteEditorIssueBadgeBothTpl
                          .replace('{errors}', String(errorCount))
                          .replace('{warnings}', String(warnCount))
                      : errorCount > 0
                      ? pt.siteEditorIssueBadgeErrorsTpl.replace('{count}', String(errorCount))
                      : pt.siteEditorIssueBadgeWarningsTpl.replace('{count}', String(warnCount))
                  }
                  style={{
                    display: 'inline-block',
                    marginLeft: 6,
                    minWidth: 18,
                    padding: '0 5px',
                    borderRadius: 9,
                    background: errorCount > 0 ? 'var(--danger, #d93636)' : 'var(--warn, #f1b556)',
                    color: '#fff',
                    fontSize: '.72em',
                    fontWeight: 700,
                    lineHeight: '17px',
                    textAlign: 'center',
                  }}
                >
                  {issueBadgeCount}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`btn small ${tab === 'activity' ? '' : 'secondary'}`}
              onClick={() => setTab('activity')}
              title={pt.siteEditorTabActivityTooltip}
            >
              {pt.siteEditorTabActivity}
            </button>
            <button
              type="button"
              className={`btn small ${tab === 'inbox' ? '' : 'secondary'}`}
              onClick={() => setTab('inbox')}
              title={pt.siteEditorTabInboxTooltip}
            >
              {pt.siteEditorTabInbox}
            </button>
            <button
              type="button"
              className={`btn small ${tab === 'investors' ? '' : 'secondary'}`}
              onClick={() => setTab('investors')}
              title={pt.siteEditorTabInvestorsTooltip}
            >
              {pt.siteEditorTabInvestors}
            </button>
          </div>
          {tab === 'content' && (
            <select
              className="input"
              style={{ width: 220 }}
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (v) addBlock(v as (typeof BLOCK_TYPES)[number]);
                e.target.value = '';
              }}
              title={pt.siteEditorAddBlockTitle}
            >
              <option value="">{pt.siteEditorAddBlock}</option>
              {/* Stage 3c — ADDABLE_BLOCK_TYPES hides deprecated types
                  (currently just text_image) from the "+ add" picker. Any
                  existing block in the config still renders and is editable
                  via BLOCK_TYPES. */}
              {ADDABLE_BLOCK_TYPES.map((t) => {
                const m = blockTypeMeta[t];
                return (
                  <option key={t} value={t} title={m.description}>
                    {m.icon}  {m.label}
                  </option>
                );
              })}
            </select>
          )}
          {/* Stage 3b BUG C: View-live deep-links to the public URL in a
              new tab. If no domain is attached we fall back to the bare-IP
              /site/<slug>/ path that the IP-fallback nginx conf routes. */}
          <a
            className="btn small secondary"
            href={publicUrl}
            target="_blank"
            rel="noopener noreferrer"
            title={pt.siteEditorViewLiveTitleTpl.replace('{url}', publicUrl)}
          >
            {pt.siteEditorViewLive}
          </a>
          <a
            className="btn secondary"
            href={`/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/compliance-bundle`}
            title={pt.siteEditorComplianceBundleTitle}
            download
          >
            {pt.siteEditorComplianceBundle}
          </a>
          <button className="btn" onClick={deploy} disabled={busy}>
            {busy ? pt.siteEditorDeploying : pt.siteEditorDeploy}
          </button>
        </div>
        {msg && <p className="ok small">{msg}</p>}
        {err && <p className="error small">{err}</p>}
      </div>

      {/* Stage 3d — language tab strip. Single source of truth for the
          active editing locale; every block editor consumes it via
          LocaleContext. Only visible on the Content tab and only when
          the site has declared more than one language. */}
      {showLangTabs && (
        <div className="card" style={{ paddingTop: 8, paddingBottom: 8 }}>
          <div className="row" style={{ gap: 6, alignItems: 'center' }}>
            <span className="dim small" style={{ marginRight: 4 }}>{pt.siteEditorEditingLanguage}</span>
            {effectiveLanguages.map((code) => {
              const isActive = code === localeCtx.locale;
              return (
                <button
                  key={code}
                  type="button"
                  className={`btn small ${isActive ? '' : 'secondary'}`}
                  onClick={() => setLocale(code)}
                  aria-pressed={isActive}
                  title={code === defaultLang ? pt.siteEditorDefaultLanguage : undefined}
                >
                  {code.toUpperCase()}
                  {code === defaultLang && (
                    <span
                      className="small"
                      style={{
                        marginLeft: 6,
                        fontSize: '.7em',
                        opacity: 0.7,
                        fontWeight: 400,
                      }}
                    >
                      {be.langs_default_label}
                    </span>
                  )}
                </button>
              );
            })}
            <div className="spacer" />
            <span
              className="dim small"
              dangerouslySetInnerHTML={{
                __html: pt.siteEditorBlankFallbackTpl.replace(
                  '{lang}',
                  `<strong>${defaultLang.toUpperCase()}</strong>`,
                ),
              }}
            />
          </div>
        </div>
      )}

      {tab === 'design' && (
        <>
          <DesignEditor theme={config.theme} onChange={setTheme} />
          <LanguagesPanel
            languages={config.languages}
            defaultLanguage={config.default_language}
            implicitDefault={defaultLang}
            onChange={setSiteLanguages}
            strings={be}
          />
          <DocumentSecurityPanel
            documentSecurity={config.document_security}
            onChange={setDocumentSecurity}
            strings={be}
          />
        </>
      )}

      {tab === 'seo' && (
        <SeoEditor
          hostId={hostId}
          slug={slug}
          seo={config.seo}
          languages={effectiveLanguages}
          defaultLanguage={defaultLang}
          onChange={setSeo}
          strings={pt}
        />
      )}

      {tab === 'issues' && (
        <IssuesPanel issues={issues} onJumpToBlock={revealBlock} strings={be} />
      )}

      {tab === 'activity' && (
        <ActivityPanel hostId={hostId} slug={slug} />
      )}

      {tab === 'inbox' && (
        <InboxPanel hostId={hostId} slug={slug} />
      )}

      {tab === 'investors' && (
        <InvestorsPanel hostId={hostId} slug={slug} publicUrl={publicUrl} />
      )}

      {tab === 'content' && effectiveLanguages.length === 1 && (
        <div
          className="card"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 12,
            background: '#f1f5f9',
            border: '1px solid var(--border)',
          }}
        >
          <span className="small dim">{siteStrings.singleLangCallout}</span>
          <div className="spacer" />
          <button
            type="button"
            className="btn secondary small"
            onClick={() => setTab('design')}
          >
            {siteStrings.addLanguage} →
          </button>
        </div>
      )}

      {tab === 'content' && config.blocks.map((block, i) => {
        const isOpen = expanded.has(block.id);
        return (
          <div
            key={block.id}
            className="card"
            ref={(el) => {
              if (el) blockCardRefs.current.set(block.id, el);
              else blockCardRefs.current.delete(block.id);
            }}
          >
            <div className="row">
              <button
                type="button"
                className="btn small secondary"
                onClick={() => toggleExpand(block.id)}
                aria-expanded={isOpen}
              >
                {isOpen ? '▾' : '▸'}
              </button>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  background: 'var(--bg-elev-2)',
                  border: '1px solid var(--border)',
                  fontSize: '1em',
                }}
                aria-hidden="true"
              >
                {blockTypeMeta[block.type].icon}
              </span>
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <strong>{blockLabel(block.type, be)}</strong>
                  <span className="dim small">{blockSummary(block, localeCtx.defaultLocale, be, uiLocale)}</span>
                </div>
                <span className="dim small mono">#{i} · {block.anchor_id}</span>
              </div>
              <div className="spacer" />
              <button
                className="btn small secondary"
                onClick={() => toggleVisible(block.id)}
              >
                {block.visible ? be.site_visible : be.site_hidden}
              </button>
              <button
                className="btn small secondary"
                onClick={() => move(block.id, -1)}
                disabled={i === 0}
              >
                ↑
              </button>
              <button
                className="btn small secondary"
                onClick={() => move(block.id, 1)}
                disabled={i === config.blocks.length - 1}
              >
                ↓
              </button>
              <button
                className="btn small danger"
                onClick={() => {
                  if (confirm(be.site_remove_block_confirm.replace('{type}', block.type))) remove(block.id);
                }}
              >
                {be.common_remove}
              </button>
            </div>
            {isOpen && (
              <div style={{ marginTop: 12 }}>
                <div className="row">
                  <label style={{ flex: 1 }}>
                    <span>{be.site_anchor_id}</span>
                    <input
                      className="input"
                      value={block.anchor_id}
                      onChange={(e) =>
                        replaceBlock(block.id, { ...block, anchor_id: e.target.value })
                      }
                    />
                  </label>
                  <label style={{ width: 140 }}>
                    <span>{be.site_padding}</span>
                    <select
                      className="input"
                      value={block.style.padding}
                      onChange={(e) =>
                        replaceBlock(block.id, {
                          ...block,
                          style: { ...block.style, padding: e.target.value as 'sm' | 'md' | 'lg' },
                        })
                      }
                    >
                      <option value="sm">{be.site_padding_sm}</option>
                      <option value="md">{be.site_padding_md}</option>
                      <option value="lg">{be.site_padding_lg}</option>
                    </select>
                  </label>
                  <label style={{ width: 160 }}>
                    <span>{be.site_bg_color}</span>
                    <input
                      className="input"
                      value={block.style.bg_color ?? ''}
                      onChange={(e) =>
                        replaceBlock(block.id, {
                          ...block,
                          style: {
                            ...block.style,
                            bg_color: e.target.value || undefined,
                          },
                        })
                      }
                      placeholder="#fff"
                    />
                  </label>
                  <label style={{ width: 130 }} title="v0.0.80 — gated blocks require an investor portal session cookie">
                    <span>{be.site_visibility}</span>
                    <select
                      className="input"
                      value={block.visibility ?? 'public'}
                      onChange={(e) => {
                        const next = e.target.value as 'public' | 'gated';
                        const updated = { ...block };
                        if (next === 'public') {
                          delete updated.visibility;
                        } else {
                          updated.visibility = next;
                        }
                        replaceBlock(block.id, updated);
                      }}
                    >
                      <option value="public">{be.site_visibility_public}</option>
                      <option value="gated">{be.site_visibility_gated}</option>
                    </select>
                  </label>
                </div>
                <BlockEditor
                  block={block}
                  hostId={hostId}
                  slug={slug}
                  onChange={(next) => replaceBlock(block.id, next)}
                  strings={be}
                />
              </div>
            )}
          </div>
        );
      })}

      {tab === 'content' && (
        <>
          <SnapshotsPanel hostId={hostId} slug={slug} strings={pt} />
          <DeleteSiteButton hostId={hostId} slug={slug} strings={pt} />
        </>
      )}
    </LocaleContext.Provider>
  );
}

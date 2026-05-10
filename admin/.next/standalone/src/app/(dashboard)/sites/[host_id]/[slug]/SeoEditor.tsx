'use client';

import { useState } from 'react';
import type { SiteConfigSeo, LanguageCode, LocalizedText } from '@/types/blocks';
import type { UIStrings } from '@/lib/ui-locale/types';

type Strings = UIStrings['pages'];

/**
 * v0.0.127 — per-site SEO + favicon editor.
 *
 * The renderer (vms/renderer) already emits every meta tag this panel
 * sets — title, description, OG, Twitter, canonical, hreflang, JSON-LD,
 * robots, and `<link rel="icon">` resolved from a per-site asset named
 * "favicon". This component is the operator surface that finally lets
 * an admin edit those fields without hand-editing config.json.
 *
 * Favicon: uploads to the same /sites/{host}/{slug}/assets endpoint as
 * any other image, hard-coded to the asset name "favicon" so the
 * renderer's three-layer resolver (per-site favicon → bundled default
 * → omitted) picks it up automatically.
 *
 * LocalizedText: the admin authors a single string that maps to the
 * default language, plus optional per-language overrides via the
 * "Translations" expander. Keeps the simple case simple.
 */

interface Props {
  hostId: string;
  slug: string;
  seo: SiteConfigSeo | undefined;
  languages: LanguageCode[];
  defaultLanguage: LanguageCode;
  onChange: (next: SiteConfigSeo | undefined) => void;
  strings: Strings;
}

const DEFAULT_ROBOTS = 'index, follow, max-image-preview:large';

function readLoc(value: LocalizedText | undefined, lang: LanguageCode): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  return value[lang] ?? '';
}

function writeLoc(
  current: LocalizedText | undefined,
  lang: LanguageCode,
  value: string,
  defaultLang: LanguageCode,
  languages: LanguageCode[],
): LocalizedText | undefined {
  // Single-language site → keep as plain string (back-compat).
  if (languages.length <= 1) {
    return value === '' ? undefined : value;
  }
  if (typeof current === 'string') {
    if (lang === defaultLang) {
      return value === '' ? undefined : value;
    }
    const obj: Record<string, string> = { [defaultLang]: current };
    if (value !== '') obj[lang] = value;
    return obj as LocalizedText;
  }
  const next: Record<string, string> = { ...(current ?? {}) };
  if (value === '') {
    delete next[lang];
  } else {
    next[lang] = value;
  }
  if (Object.keys(next).length === 0) return undefined;
  if (Object.keys(next).length === 1 && next[defaultLang] !== undefined) {
    return next[defaultLang];
  }
  return next as LocalizedText;
}

export default function SeoEditor({
  hostId,
  slug,
  seo,
  languages,
  defaultLanguage,
  onChange,
  strings,
}: Props) {
  const s = strings;
  const current = seo ?? {};

  function update<K extends keyof SiteConfigSeo>(key: K, value: SiteConfigSeo[K] | undefined) {
    const next: SiteConfigSeo = { ...current };
    if (value === undefined || value === '' || (typeof value === 'object' && Object.keys(value as object).length === 0)) {
      delete next[key];
    } else {
      (next as Record<string, unknown>)[key] = value;
    }
    onChange(Object.keys(next).length === 0 ? undefined : next);
  }

  function updateLoc(key: 'title' | 'description', lang: LanguageCode, value: string) {
    const nextLoc = writeLoc(current[key], lang, value, defaultLanguage, languages);
    update(key, nextLoc);
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <h2 style={{ marginTop: 0 }}>{s.seoEditorHeading}</h2>
      <p className="dim small" style={{ margin: '0 0 12px' }}>
        {s.seoEditorIntro}
      </p>

      {/* SECTION: Title + description */}
      <Section title={s.seoEditorMetaHeading}>
        <Field label={s.seoEditorTitleLabel} hint={s.seoEditorTitleHint}>
          <input
            className="input"
            style={{ width: '100%' }}
            value={readLoc(current.title, defaultLanguage)}
            placeholder={s.seoEditorTitlePlaceholder}
            maxLength={70}
            onChange={(e) => updateLoc('title', defaultLanguage, e.target.value)}
          />
          {languages.length > 1 && (
            <LocalizedExtras
              languages={languages}
              defaultLanguage={defaultLanguage}
              value={current.title}
              onChange={(lang, v) => updateLoc('title', lang, v)}
              strings={s}
              maxLength={70}
            />
          )}
        </Field>

        <Field label={s.seoEditorDescriptionLabel} hint={s.seoEditorDescriptionHint}>
          <textarea
            className="input"
            style={{ width: '100%' }}
            rows={3}
            value={readLoc(current.description, defaultLanguage)}
            placeholder={s.seoEditorDescriptionPlaceholder}
            maxLength={200}
            onChange={(e) => updateLoc('description', defaultLanguage, e.target.value)}
          />
          {languages.length > 1 && (
            <LocalizedExtras
              languages={languages}
              defaultLanguage={defaultLanguage}
              value={current.description}
              onChange={(lang, v) => updateLoc('description', lang, v)}
              strings={s}
              isTextarea
              maxLength={200}
            />
          )}
        </Field>
      </Section>

      {/* SECTION: Favicon */}
      <Section title={s.seoEditorFaviconHeading}>
        <FaviconUploader hostId={hostId} slug={slug} strings={s} />
      </Section>

      {/* SECTION: Open Graph + Twitter */}
      <Section title={s.seoEditorSocialHeading}>
        <Field label={s.seoEditorOgImageLabel} hint={s.seoEditorOgImageHint}>
          <input
            className="input"
            style={{ width: '100%' }}
            value={current.og_image_ref ?? ''}
            placeholder={s.seoEditorOgImagePlaceholder}
            onChange={(e) => update('og_image_ref', e.target.value || undefined)}
          />
        </Field>
        <Field label={s.seoEditorTwitterHandleLabel} hint={s.seoEditorTwitterHandleHint}>
          <input
            className="input"
            style={{ width: '100%' }}
            value={current.twitter_site ?? ''}
            placeholder="@yourcompany"
            onChange={(e) => update('twitter_site', e.target.value || undefined)}
          />
        </Field>
      </Section>

      {/* SECTION: Indexing + canonical */}
      <Section title={s.seoEditorIndexingHeading}>
        <Field label={s.seoEditorRobotsLabel} hint={s.seoEditorRobotsHint}>
          <input
            className="input mono"
            style={{ width: '100%' }}
            value={current.robots ?? ''}
            placeholder={DEFAULT_ROBOTS}
            onChange={(e) => update('robots', e.target.value || undefined)}
          />
        </Field>
        <Field label={s.seoEditorCanonicalLabel} hint={s.seoEditorCanonicalHint}>
          <input
            className="input mono"
            style={{ width: '100%' }}
            value={current.canonical_url ?? ''}
            placeholder="https://yourdomain.com/"
            onChange={(e) => update('canonical_url', e.target.value || undefined)}
          />
        </Field>
      </Section>

      {/* SECTION: Schema.org */}
      <Section title={s.seoEditorSchemaHeading}>
        <Field label={s.seoEditorSchemaTypeLabel} hint={s.seoEditorSchemaTypeHint}>
          <input
            className="input mono"
            style={{ width: '100%' }}
            value={current.schema_type ?? ''}
            placeholder="WebPage"
            onChange={(e) => update('schema_type', e.target.value || undefined)}
          />
        </Field>
        <Field label={s.seoEditorOgTypeLabel} hint={s.seoEditorOgTypeHint}>
          <input
            className="input mono"
            style={{ width: '100%' }}
            value={current.og_type ?? ''}
            placeholder="website"
            onChange={(e) => update('og_type', e.target.value || undefined)}
          />
        </Field>
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
      <h3 style={{ margin: '0 0 8px' }}>{title}</h3>
      {children}
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginBottom: 12 }}>
      <label className="small" style={{ display: 'block', marginBottom: 4, fontWeight: 600 }}>
        {label}
      </label>
      {children}
      {hint && <p className="dim small" style={{ margin: '4px 0 0' }}>{hint}</p>}
    </div>
  );
}

function LocalizedExtras({
  languages,
  defaultLanguage,
  value,
  onChange,
  strings,
  isTextarea,
  maxLength,
}: {
  languages: LanguageCode[];
  defaultLanguage: LanguageCode;
  value: LocalizedText | undefined;
  onChange: (lang: LanguageCode, v: string) => void;
  strings: Strings;
  isTextarea?: boolean;
  maxLength?: number;
}) {
  const [open, setOpen] = useState(false);
  const others = languages.filter((l) => l !== defaultLanguage);
  if (others.length === 0) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <button
        type="button"
        className="btn small secondary"
        onClick={() => setOpen((x) => !x)}
      >
        {open ? strings.seoEditorTranslationsHide : strings.seoEditorTranslationsShow}
      </button>
      {open && (
        <div style={{ marginTop: 6, paddingLeft: 8, borderLeft: '2px solid var(--border)' }}>
          {others.map((lang) => (
            <div key={lang} style={{ marginBottom: 6 }}>
              <label className="dim small" style={{ display: 'block' }}>{lang}</label>
              {isTextarea ? (
                <textarea
                  className="input"
                  style={{ width: '100%' }}
                  rows={2}
                  maxLength={maxLength}
                  value={readLoc(value, lang)}
                  onChange={(e) => onChange(lang, e.target.value)}
                />
              ) : (
                <input
                  className="input"
                  style={{ width: '100%' }}
                  maxLength={maxLength}
                  value={readLoc(value, lang)}
                  onChange={(e) => onChange(lang, e.target.value)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FaviconUploader({
  hostId,
  slug,
  strings,
}: {
  hostId: string;
  slug: string;
  strings: Strings;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [filename, setFilename] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('name', 'favicon');
      const r = await fetch(
        `/api/sites/${encodeURIComponent(hostId)}/${encodeURIComponent(slug)}/assets`,
        { method: 'POST', body: fd, credentials: 'same-origin' },
      );
      const j = (await r.json()) as { error?: string; detail?: string; file_ref?: string };
      if (!r.ok) {
        setErr(j.detail ?? j.error ?? `HTTP ${r.status}`);
        return;
      }
      setOk(strings.seoEditorFaviconUploadOk);
      setFilename(file.name);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="dim small" style={{ margin: '0 0 8px' }}>
        {strings.seoEditorFaviconHint}
      </p>
      <div className="row" style={{ alignItems: 'center', gap: 12 }}>
        <label className="btn small secondary" style={{ cursor: busy ? 'not-allowed' : 'pointer' }}>
          {busy ? strings.seoEditorFaviconUploading : strings.seoEditorFaviconChoose}
          <input
            type="file"
            accept="image/png,image/x-icon,image/vnd.microsoft.icon,image/webp,image/jpeg,image/gif"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = '';
            }}
            style={{ display: 'none' }}
          />
        </label>
        {filename && <span className="dim small mono">{filename}</span>}
      </div>
      {err && <p style={{ color: '#dc2626' }} className="small" role="alert">{err}</p>}
      {ok && <p style={{ color: '#16a34a' }} className="small">{ok}</p>}
    </div>
  );
}

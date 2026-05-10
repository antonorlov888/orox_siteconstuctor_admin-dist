'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { UIStrings } from '@/lib/ui-locale';

type Strings = UIStrings['pages'];

interface Branding {
  product_name: string;
  primary_color: string;
  login_tagline: string | null;
  favicon_data_uri: string | null;
}

const FAVICON_MAX_BYTES = 64 * 1024;
const FAVICON_ACCEPT = 'image/svg+xml,image/png,image/x-icon,image/vnd.microsoft.icon,image/jpeg,image/webp';

export default function BrandingForm({ initial, strings }: { initial: Branding; strings: Strings }) {
  const s = strings;
  const router = useRouter();
  const [productName, setProductName] = useState(initial.product_name);
  const [primaryColor, setPrimaryColor] = useState(initial.primary_color);
  const [tagline, setTagline] = useState(initial.login_tagline ?? '');
  const [favicon, setFavicon] = useState<string | null>(initial.favicon_data_uri);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  // v0.0.97 BUG-16 — snapshot the initial values once so we can no-op a save
  // when nothing changed. The `initial` prop is a server snapshot from the
  // most recent successful save; after `router.refresh()` it will already
  // reflect the new values, so subsequent submits won't re-fire on it.
  const initialRef = useRef(initial);

  async function onFaviconPick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > FAVICON_MAX_BYTES) {
      setErr(
        s.settingsBrandingFaviconTooLargeTpl
          .replace('{max}', String(FAVICON_MAX_BYTES / 1024))
          .replace('{got}', (f.size / 1024).toFixed(1)),
      );
      e.target.value = '';
      return;
    }
    const buf = await f.arrayBuffer();
    const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
    setFavicon(`data:${f.type};base64,${b64}`);
    setErr(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setOk(null);
    const next = {
      product_name: productName.trim(),
      primary_color: primaryColor.trim(),
      login_tagline: tagline.trim() || null,
      favicon_data_uri: favicon,
    };
    const base = initialRef.current;
    const unchanged =
      next.product_name === base.product_name &&
      next.primary_color === base.primary_color &&
      next.login_tagline === (base.login_tagline ?? null) &&
      next.favicon_data_uri === (base.favicon_data_uri ?? null);
    if (unchanged) {
      setOk(s.brandingNoChanges);
      return;
    }
    setBusy(true);
    try {
      const r = await fetch('/api/settings/branding', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(next),
      });
      const j = (await r.json().catch(() => ({}))) as {
        error?: string;
        detail?: string;
        issues?: { message?: string }[];
      };
      if (!r.ok) {
        const issueMsg = Array.isArray(j.issues) ? j.issues[0]?.message : undefined;
        const detail = j.detail ?? issueMsg ?? j.error ?? `HTTP ${r.status}`;
        setErr(detail);
        return;
      }
      setOk(s.settingsBrandingUpdatedHint);
      // After a successful save, treat the new values as the baseline so the
      // next click without a change correctly says "no changes" instead of
      // re-saving the same payload.
      initialRef.current = {
        product_name: next.product_name,
        primary_color: next.primary_color,
        login_tagline: next.login_tagline,
        favicon_data_uri: next.favicon_data_uri,
      };
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card" style={{ maxWidth: 640 }}>
      <label>
        <span>{s.settingsBrandingProductName}</span>
        <input
          className="input"
          value={productName}
          onChange={(e) => setProductName(e.target.value)}
          maxLength={80}
          required
          disabled={busy}
          placeholder={s.settingsBrandingProductNamePlaceholder}
        />
        <p className="dim small" style={{ marginTop: 4 }}>
          {s.settingsBrandingProductNameHelp}
        </p>
      </label>
      <label>
        <span>{s.settingsBrandingPrimaryColor}</span>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input
            type="color"
            value={primaryColor.startsWith('#') ? primaryColor : '#0b5fff'}
            onChange={(e) => setPrimaryColor(e.target.value)}
            disabled={busy}
            style={{ width: 48, height: 32, padding: 0, border: '1px solid var(--border)', borderRadius: 4 }}
            title={s.settingsBrandingPrimaryColorPickTitle}
          />
          <input
            className="input"
            value={primaryColor}
            onChange={(e) => setPrimaryColor(e.target.value)}
            required
            disabled={busy}
            placeholder={s.settingsBrandingPrimaryColorPlaceholder}
            style={{ flex: 1 }}
          />
          <span
            style={{
              display: 'inline-block',
              width: 72,
              height: 32,
              borderRadius: 4,
              border: '1px solid var(--border)',
              background: primaryColor,
            }}
            title={s.settingsBrandingPrimaryColorPreview}
          />
        </div>
        <p className="dim small" style={{ marginTop: 4 }}>
          {s.settingsBrandingPrimaryColorHelp}
        </p>
      </label>
      <label>
        <span>{s.settingsBrandingTagline}</span>
        <input
          className="input"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          maxLength={200}
          disabled={busy}
          placeholder={s.settingsBrandingTaglinePlaceholder}
        />
        <p className="dim small" style={{ marginTop: 4 }}>
          {s.settingsBrandingTaglineHelp}
        </p>
      </label>
      <label>
        <span>{s.settingsBrandingFavicon}</span>
        <div className="row" style={{ gap: 12, alignItems: 'center', marginTop: 4 }}>
          <div
            style={{
              width: 32,
              height: 32,
              border: '1px solid var(--border)',
              borderRadius: 4,
              background: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
            aria-label={s.settingsBrandingFaviconPreview}
          >
            {favicon ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={favicon} alt="" width={28} height={28} style={{ objectFit: 'contain' }} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/favicon.svg" alt="" width={28} height={28} style={{ objectFit: 'contain' }} />
            )}
          </div>
          <input
            type="file"
            accept={FAVICON_ACCEPT}
            onChange={onFaviconPick}
            disabled={busy}
          />
          {favicon && (
            <button type="button" className="btn secondary small" disabled={busy} onClick={() => setFavicon(null)}>
              {s.settingsBrandingFaviconReset}
            </button>
          )}
        </div>
        <p className="dim small" style={{ marginTop: 4 }}>
          {s.settingsBrandingFaviconHelpTpl.replace('{kb}', String(FAVICON_MAX_BYTES / 1024))}
        </p>
      </label>
      {err && <p className="error small">{err}</p>}
      {ok && <p className="small" style={{ color: '#16a34a' }}>{ok}</p>}
      <button className="btn" disabled={busy}>
        {busy ? s.settingsBrandingSavingBtn : s.settingsBrandingSaveBtn}
      </button>
    </form>
  );
}

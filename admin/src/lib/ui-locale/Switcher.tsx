'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import type { UILocale } from './index';

interface Props {
  current: UILocale;
  labels: { en: string; ru: string };
  languageLabel: string;
}

/**
 * Tiny <select> that writes `ff-admin-locale=<code>` on the document and
 * calls router.refresh() so every server component re-renders with the new
 * locale. No network round-trip, no API.
 */
export default function LocaleSwitcher({ current, labels, languageLabel }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  function set(next: UILocale) {
    // 1 year, path=/, SameSite=Lax. Not Secure so it works on selfsigned
    // HTTP — when the admin is behind HTTPS the browser still accepts it.
    document.cookie = `ff-admin-locale=${next}; path=/; max-age=${365 * 24 * 3600}; samesite=lax`;
    startTransition(() => router.refresh());
  }
  return (
    <label className="small" style={{ display: 'block', marginTop: 12 }}>
      <span className="dim" style={{ marginRight: 6 }}>
        {languageLabel}:
      </span>
      <select
        value={current}
        onChange={(e) => set(e.target.value as UILocale)}
        disabled={isPending}
        style={{ padding: '2px 6px' }}
      >
        <option value="en">{labels.en}</option>
        <option value="ru">{labels.ru}</option>
      </select>
    </label>
  );
}

'use client';

import { useState } from 'react';
import type { LanguageCode } from '@/types/blocks';

/**
 * Stage 3d — site-level languages editor. Lives in the Design tab (or its
 * own "Languages" sub-panel) so it's out of the per-block editor surface.
 *
 * UX:
 *   - chip list of current codes (click × to remove)
 *   - free-text add field with a short format hint
 *   - radio picker for the default language (the one visitors see by
 *     default, and the fallback for missing translations)
 *
 * Validation:
 *   - lowercase BCP-47-ish: `xx` or `xx-yy`/`xx-yyy`, 2-3 chars each side
 *   - no duplicates
 *   - first code is the default when no explicit default is set
 *
 * Schema shape this writes:
 *   config.languages        = [...codes]
 *   config.default_language = <picked or languages[0]>
 *
 * When the list collapses to 0 or 1 entries we strip the field entirely so
 * the editor (and renderer) fall back to pre-3d single-language behaviour.
 */

const BCP47_RE = /^[a-z]{2,3}(-[a-z]{2,4})?$/;

export default function LanguagesPanel({
  languages,
  defaultLanguage,
  implicitDefault,
  onChange,
}: {
  languages: LanguageCode[] | undefined;
  defaultLanguage: LanguageCode | undefined;
  /** The language the site's content was authored in before any `languages`
   *  field existed (inherited from `config.default_language` / first entry
   *  of `languages` / or `'en'` as the ultimate fallback). When the list is
   *  currently empty and the operator adds their FIRST additional language,
   *  we seed the list with `[implicitDefault, newCode]` so the already-
   *  authored content doesn't silently become an untagged language-less
   *  blob. Previously `commit([newCode], ...)` saw `length<=1` and wiped
   *  the addition back to `undefined`. */
  implicitDefault: LanguageCode;
  onChange: (next: { languages: LanguageCode[] | undefined; default_language: LanguageCode | undefined }) => void;
}) {
  const list = languages ?? [];
  const [draft, setDraft] = useState('');
  const [err, setErr] = useState<string | null>(null);

  function commit(nextList: LanguageCode[], nextDefault: LanguageCode | undefined): void {
    if (nextList.length === 0) {
      // Back to zero codes — strip both fields so the deployed config
      // matches pre-3d single-language shape.
      onChange({ languages: undefined, default_language: undefined });
      return;
    }
    // Default must point at a code in the list.
    const def = nextDefault && nextList.includes(nextDefault) ? nextDefault : nextList[0];
    onChange({ languages: nextList, default_language: def });
  }

  function addCode(): void {
    setErr(null);
    const code = draft.trim().toLowerCase();
    if (!code) return;
    if (!BCP47_RE.test(code)) {
      setErr(`"${code}" is not a valid BCP-47 code (examples: en, ru, de-ch).`);
      return;
    }
    if (list.includes(code)) {
      setErr(`"${code}" is already in the list.`);
      return;
    }
    // First-addition bootstrap: if the list is empty, seed it with the
    // implicit default (the language the content was authored in) BEFORE
    // appending the new code. This preserves authored content under a
    // real tag instead of treating it as untagged fallback.
    let next: LanguageCode[];
    if (list.length === 0 && code !== implicitDefault) {
      next = [implicitDefault, code];
    } else {
      next = [...list, code];
    }
    commit(next, defaultLanguage ?? implicitDefault);
    setDraft('');
  }

  function remove(code: LanguageCode): void {
    const next = list.filter((c) => c !== code);
    // If we just removed the default, fall back to the first remaining.
    const nextDefault = code === defaultLanguage ? next[0] : defaultLanguage;
    commit(next, nextDefault);
  }

  function setDefault(code: LanguageCode): void {
    commit(list, code);
  }

  return (
    <div className="card" style={{ marginTop: 12 }}>
      <div className="row">
        <h3 style={{ margin: 0 }}>Content languages</h3>
      </div>
      <p className="dim small" style={{ marginTop: 4 }}>
        Add more than one language to translate this site&apos;s content (BCP-47 codes
        like <code className="mono">en</code>, <code className="mono">ru</code>,
        <code className="mono">de-ch</code>). The default language is what
        visitors see first and the fallback for any translation you leave
        blank. With a single language the editor stays monolingual — nothing
        changes in the on-disk config.
      </p>

      {list.length === 0 ? (
        <p className="dim small" style={{ marginTop: 8 }}>
          No extra languages defined. The site renders in a single language.
        </p>
      ) : (
        <ul
          style={{
            listStyle: 'none',
            padding: 0,
            margin: '8px 0',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {list.map((code) => {
            const isDefault = code === defaultLanguage;
            return (
              <li
                key={code}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 8px',
                  borderRadius: 6,
                  border: `1px solid ${isDefault ? 'var(--accent, #4c8dff)' : 'var(--border)'}`,
                  background: 'var(--bg-elev-2)',
                }}
              >
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    margin: 0,
                  }}
                  title={`Make ${code.toUpperCase()} the default / fallback language`}
                >
                  <input
                    type="radio"
                    name="default-lang"
                    checked={isDefault}
                    onChange={() => setDefault(code)}
                  />
                  <span className="mono small" style={{ letterSpacing: '.03em' }}>
                    {code.toUpperCase()}
                  </span>
                </label>
                {isDefault && (
                  <span
                    className="small"
                    style={{ color: 'var(--accent, #4c8dff)', fontWeight: 600 }}
                  >
                    default
                  </span>
                )}
                <button
                  type="button"
                  className="btn small danger"
                  onClick={() => remove(code)}
                  title={`Remove ${code}`}
                  style={{ padding: '0 6px' }}
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="row" style={{ marginTop: 8 }}>
        <input
          className="input"
          style={{ flex: 1, maxWidth: 180 }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="e.g. en, ru, de-ch"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCode();
            }
          }}
        />
        <button type="button" className="btn small" onClick={addCode}>
          + add language
        </button>
      </div>
      {err && <p className="error small" style={{ marginTop: 4 }}>{err}</p>}
    </div>
  );
}

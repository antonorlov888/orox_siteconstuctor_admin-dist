'use client';

import { useState } from 'react';
import type { TableBlock } from '@/types/blocks';
import { useLocalizedField, useLocaleHelpers } from '@/lib/i18n';
import type { BlockEditorStrings } from './index';

/**
 * Simple CSV parser: splits by lines, then by commas. Handles quoted fields
 * with doubled quotes. Good enough for Phase 1 in-browser imports.
 *
 * Stage 3d — imported CSV cells land as plain strings (same as pre-3d); the
 * user can then switch locale and overwrite each cell per language. The
 * column headers + cells live as LocalizedText, so later edits widen
 * automatically via setLocaleText.
 */
function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  let inQuote = false;
  while (i < text.length) {
    const c = text[i];
    if (inQuote) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 2;
        continue;
      }
      if (c === '"') {
        inQuote = false;
        i += 1;
        continue;
      }
      cell += c;
      i += 1;
      continue;
    }
    if (c === '"') {
      inQuote = true;
      i += 1;
      continue;
    }
    if (c === ',') {
      row.push(cell);
      cell = '';
      i += 1;
      continue;
    }
    if (c === '\n' || c === '\r') {
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0] !== '') out.push(row);
      row = [];
      i += 1;
      if (c === '\r' && text[i] === '\n') i += 1;
      continue;
    }
    cell += c;
    i += 1;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    out.push(row);
  }
  return out;
}

export default function TableEditor({
  block,
  onChange,
  strings,
}: {
  block: TableBlock;
  onChange: (next: TableBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof TableBlock>(k: K, v: TableBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  const [csvErr, setCsvErr] = useState<string | null>(null);
  const title = useLocalizedField(block.title, (next) => set('title', next));
  const cell = useLocaleHelpers();

  async function importCsv(file: File) {
    setCsvErr(null);
    const text = await file.text();
    const rows = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ''));
    if (rows.length === 0) {
      setCsvErr(s.table_csv_empty);
      return;
    }
    const header = rows[0];
    const columns = header.map((label, i) => ({
      label,
      key: `col${i}_${label.replace(/[^A-Za-z0-9]+/g, '_').toLowerCase()}`,
    }));
    const dataRows = rows.slice(1).map((r) =>
      Object.fromEntries(columns.map((c, i) => [c.key, r[i] ?? '']))
    );
    onChange({ ...block, columns, rows: dataRows });
  }

  return (
    <div>
      <label>
        <span>{s.table_title}</span>
        <input
          className="input"
          value={title.value}
          onChange={(e) => title.onChange(e.target.value)}
        />
      </label>
      <div className="card">
        <div className="row">
          <h4 style={{ margin: 0 }}>{s.table_section}</h4>
          <div className="spacer" />
          <label className="btn small secondary">
            {s.table_import_csv}
            <input
              type="file"
              accept=".csv,text/csv"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void importCsv(f);
              }}
            />
          </label>
          <button
            type="button"
            className="btn small secondary"
            onClick={() => {
              // Bug 3: two back-to-back set() calls both start from the same
              // closure-captured `block`, so the second one silently drops
              // the first's mutation. A + column click must emit ONE onChange
              // carrying both the new column and the widened rows.
              let key = `col${block.columns.length}`;
              // Guard against duplicate keys if the user has removed and
              // re-added columns — otherwise re-adding a removed column key
              // would merge with a stale data row.
              const existing = new Set(block.columns.map((c) => c.key));
              let suffix = 0;
              while (existing.has(key)) {
                suffix += 1;
                key = `col${block.columns.length}_${suffix}`;
              }
              onChange({
                ...block,
                columns: [...block.columns, { label: 'New', key }],
                rows: block.rows.map((r) => ({ ...r, [key]: '' })),
              });
            }}
          >
            {s.table_add_column}
          </button>
          <button
            type="button"
            className="btn small secondary"
            onClick={() => {
              const blank: Record<string, string> = {};
              for (const c of block.columns) blank[c.key] = '';
              set('rows', [...block.rows, blank]);
            }}
          >
            {s.table_add_row}
          </button>
        </div>
        {csvErr && <p className="error small">{csvErr}</p>}
        {block.columns.length === 0 ? (
          <p className="dim small">{s.table_empty}</p>
        ) : (
          <table>
            <thead>
              <tr>
                {block.columns.map((c, i) => (
                  <th key={c.key}>
                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      <input
                        className="input"
                        value={cell.get(c.label)}
                        onChange={(e) => {
                          const copy = [...block.columns];
                          copy[i] = { ...copy[i], label: cell.set(c.label, e.target.value) };
                          set('columns', copy);
                        }}
                      />
                      <button
                        type="button"
                        className="btn small danger"
                        title={s.table_remove_column_title.replace('{label}', cell.get(c.label) || c.key)}
                        aria-label={s.table_remove_column_aria.replace('{label}', cell.get(c.label) || c.key)}
                        onClick={() => {
                          // Drop the column AND strip the cell values from every
                          // row in a single onChange so we don't race ourselves.
                          const nextColumns = block.columns.filter((_, j) => j !== i);
                          const nextRows = block.rows.map((r) => {
                            const copy = { ...r };
                            delete copy[c.key];
                            return copy;
                          });
                          onChange({ ...block, columns: nextColumns, rows: nextRows });
                        }}
                      >
                        ×
                      </button>
                    </div>
                  </th>
                ))}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {block.rows.map((r, ri) => (
                <tr key={ri}>
                  {block.columns.map((c) => (
                    <td key={c.key}>
                      <input
                        className="input"
                        value={cell.get(r[c.key])}
                        onChange={(e) => {
                          const copy = [...block.rows];
                          copy[ri] = { ...copy[ri], [c.key]: cell.set(r[c.key], e.target.value) };
                          set('rows', copy);
                        }}
                      />
                    </td>
                  ))}
                  <td>
                    <button
                      type="button"
                      className="btn small danger"
                      onClick={() => set('rows', block.rows.filter((_, j) => j !== ri))}
                    >
                      {s.common_remove}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

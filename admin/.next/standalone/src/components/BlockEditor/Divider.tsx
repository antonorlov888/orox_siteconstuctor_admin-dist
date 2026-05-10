'use client';

import type { DividerBlock } from '@/types/blocks';
import type { BlockEditorStrings } from './index';

export default function DividerEditor({
  block,
  onChange,
  strings,
}: {
  block: DividerBlock;
  onChange: (next: DividerBlock) => void;
  strings: BlockEditorStrings;
}) {
  function set<K extends keyof DividerBlock>(k: K, v: DividerBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  const s = strings;
  return (
    <div className="row">
      <label style={{ flex: 1 }}>
        <span>{s.divider_height}</span>
        <select
          className="input"
          value={block.height}
          onChange={(e) => set('height', e.target.value as DividerBlock['height'])}
        >
          <option value="sm">{s.divider_height_sm}</option>
          <option value="md">{s.divider_height_md}</option>
          <option value="lg">{s.divider_height_lg}</option>
        </select>
      </label>
      <label style={{ flex: 1 }}>
        <span>{s.divider_hairline}</span>
        <select
          className="input"
          value={block.hairline ? 'yes' : 'no'}
          onChange={(e) => set('hairline', e.target.value === 'yes')}
        >
          <option value="yes">{s.divider_hairline_yes}</option>
          <option value="no">{s.divider_hairline_no}</option>
        </select>
      </label>
    </div>
  );
}

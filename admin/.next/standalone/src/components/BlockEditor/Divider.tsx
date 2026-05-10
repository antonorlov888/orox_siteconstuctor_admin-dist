'use client';

import type { DividerBlock } from '@/types/blocks';

export default function DividerEditor({
  block,
  onChange,
}: {
  block: DividerBlock;
  onChange: (next: DividerBlock) => void;
}) {
  function set<K extends keyof DividerBlock>(k: K, v: DividerBlock[K]) {
    onChange({ ...block, [k]: v });
  }
  return (
    <div className="row">
      <label style={{ flex: 1 }}>
        <span>Height</span>
        <select
          className="input"
          value={block.height}
          onChange={(e) => set('height', e.target.value as DividerBlock['height'])}
        >
          <option value="sm">sm</option>
          <option value="md">md</option>
          <option value="lg">lg</option>
        </select>
      </label>
      <label style={{ flex: 1 }}>
        <span>Hairline</span>
        <select
          className="input"
          value={block.hairline ? 'yes' : 'no'}
          onChange={(e) => set('hairline', e.target.value === 'yes')}
        >
          <option value="yes">yes</option>
          <option value="no">no</option>
        </select>
      </label>
    </div>
  );
}

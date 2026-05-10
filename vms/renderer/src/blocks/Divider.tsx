import * as React from 'react';
import type { DividerBlock } from '../../../../shared/blocks';

interface Props { block: DividerBlock }

export function Divider({ block }: Props): React.ReactElement {
  const cls = [
    'ff-block',
    'ff-divider',
    `ff-pad-${block.style.padding}`,
    `ff-divider-${block.height}`,
    block.hairline ? 'ff-divider-hairline' : '',
  ].filter(Boolean).join(' ');
  return (
    <div
      id={block.anchor_id}
      className={cls}
      style={block.style.bg_color ? { backgroundColor: block.style.bg_color } : undefined}
      role="separator"
    >
      {block.hairline ? <hr /> : null}
    </div>
  );
}

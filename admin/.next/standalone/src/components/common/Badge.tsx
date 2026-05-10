import type { ReactNode } from 'react';

export function Badge({
  tone = 'default',
  children,
}: {
  tone?: 'default' | 'ok' | 'err' | 'pending';
  children: ReactNode;
}) {
  const cls = `badge${tone !== 'default' ? ` ${tone}` : ''}`;
  return <span className={cls}>{children}</span>;
}

import { getServerSession } from 'next-auth';
import { authOptions } from './auth';

export async function requireUserId(): Promise<string> {
  const session = await getServerSession(authOptions);
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) {
    const err = new Error('unauthorized') as Error & { status: number };
    err.status = 401;
    throw err;
  }
  return id;
}

/** Request-scoped client IP from x-forwarded-for / remote. */
export function clientIp(req: Request): string | null {
  const xf = req.headers.get('x-forwarded-for');
  if (xf) return xf.split(',')[0]!.trim();
  return null;
}

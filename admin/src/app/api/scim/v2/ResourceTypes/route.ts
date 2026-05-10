import { NextResponse } from 'next/server';
import { resourceTypes } from '@/lib/scim';

export const runtime = 'nodejs';

export async function GET(): Promise<Response> {
  return NextResponse.json(resourceTypes());
}

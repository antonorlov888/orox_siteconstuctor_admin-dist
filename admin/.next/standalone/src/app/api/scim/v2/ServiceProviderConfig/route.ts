import { NextResponse } from 'next/server';
import { serviceProviderConfig } from '@/lib/scim';

export const runtime = 'nodejs';

export async function GET(): Promise<Response> {
  return NextResponse.json(serviceProviderConfig());
}

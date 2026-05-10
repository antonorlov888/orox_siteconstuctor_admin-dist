import { getLocaleBundle } from '@/lib/ui-locale';
import NewHostForm from './NewHostForm';

export const dynamic = 'force-dynamic';

export default async function NewHostPage() {
  const { s } = await getLocaleBundle();
  return <NewHostForm strings={s.pages} />;
}

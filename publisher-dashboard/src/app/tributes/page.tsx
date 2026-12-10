import { redirect } from 'next/navigation';

export default function TributesPage() {
  redirect('/obituaries?tab=tributes');
}

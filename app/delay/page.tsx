'use client';

import { useSearchParams } from 'next/navigation';
import { DelayInvestigationView } from '@/components/DelayInvestigationView';

export default function GlobalDelayInvestigationPage() {
  const projectId = useSearchParams().get('projectId') || undefined;
  return <DelayInvestigationView key={projectId} initialProjectId={projectId} />;
}

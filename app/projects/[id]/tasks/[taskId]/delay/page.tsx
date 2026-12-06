'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { DelayInvestigationView } from '@/components/DelayInvestigationView';

export default function TaskDelayInvestigationPage() {
  const params = useParams<{ id: string; taskId: string }>();
  return <DelayInvestigationView initialProjectId={params?.id} initialTaskId={params?.taskId} />;
}

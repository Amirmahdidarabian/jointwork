'use client';

import React, { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { TaskDetailView } from '@/components/TaskDetailView';

function NewProjectTaskContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const projectId = String(params?.id || '');
  const initialPhaseId = searchParams.get('phaseId') || undefined;
  return <TaskDetailView projectId={projectId} initialPhaseId={initialPhaseId} />;
}

export default function NewProjectTaskPage() {
  return (
    <Suspense fallback={null}>
      <NewProjectTaskContent />
    </Suspense>
  );
}

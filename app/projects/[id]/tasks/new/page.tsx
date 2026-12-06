'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { TaskDetailView } from '@/components/TaskDetailView';

export default function NewProjectTaskPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  return <TaskDetailView projectId={projectId} />;
}

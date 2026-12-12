'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useJointwork } from '@/components/JointworkProvider';
import { TaskDetailView } from '@/components/TaskDetailView';
import { PermissionDenied } from '@/components/ui/JointworkPrimitives';

export default function ProjectTaskDetailPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const taskId = String(params?.taskId || '');
  const { state } = useJointwork();
  if (!state) return null;
  const task = state.tasks.find((t) => t.id === taskId && t.projectId === projectId);
  if (!task) return <PermissionDenied message="کار مورد نظر یافت نشد یا دسترسی ندارید." />;
  return <TaskDetailView key={taskId} projectId={projectId} existingTask={task} />;
}

'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { useJointwork } from '@/components/JointworkProvider';
import { ProjectFormView } from '@/components/ProjectFormView';
import { PermissionDenied } from '@/components/ui/JointworkPrimitives';

export default function EditProjectPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state } = useJointwork();
  if (!state) return null;
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) return <PermissionDenied />;
  return <ProjectFormView existing={project} />;
}

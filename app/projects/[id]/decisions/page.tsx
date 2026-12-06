'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { DecisionsView } from '@/components/DecisionsView';

export default function ProjectDecisionsPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  return <DecisionsView scopedProjectId={projectId} />;
}

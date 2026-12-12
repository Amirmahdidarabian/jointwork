'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { DesignCaseList } from '@/components/design/CaseList';
import { DecisionsView } from '@/components/DecisionsView';

export default function ProjectDecisionsPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  return <div className="space-y-5"><DesignCaseList projectId={projectId} /><DecisionsView scopedProjectId={projectId} /></div>;
}

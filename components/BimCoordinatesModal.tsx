'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Crosshair,
  Globe2,
  History,
  Lock,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  displayUnitToMeters,
  formatCoordTupleLtr,
  forwardTransformPoint,
  inverseTransformPoint,
  metersToDisplayUnit,
  parseStrictNumericInput,
  solveTwoPointSurveyAlignment,
  type CoordinateFrameId,
  type DisplayLengthUnit,
  type IfcGeoreferenceMetadata,
  type ProjectCoordinateSystem,
  type UserTemporaryOrigin,
  type Vec3,
} from '@/lib/bimCoordinates';

interface BimCoordinatesModalProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  coordinateSystem: ProjectCoordinateSystem;
  activeFrame: CoordinateFrameId;
  onSelectActiveFrame: (frame: CoordinateFrameId) => void;
  displayUnit: DisplayLengthUnit;
  onSelectDisplayUnit: (unit: DisplayLengthUnit) => void;
  userTempOrigin: UserTemporaryOrigin;
  onUpdateUserTempOrigin: (next: UserTemporaryOrigin) => void;
  pickedInternalPoint: Vec3 | null;
  pickedPointLabel?: string;
  onStartPickPointFromViewport: (targetSlot: 'project_zero' | 'survey_anchor' | 'survey_second' | 'user_temp') => void;
  ifcGeoreference?: IfcGeoreferenceMetadata | null;
  canManage: boolean;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onCoordinateSystemSynced: (next: ProjectCoordinateSystem) => void;
  showToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function BimCoordinatesModal({
  open,
  onClose,
  projectId,
  coordinateSystem,
  activeFrame,
  onSelectActiveFrame,
  displayUnit,
  onSelectDisplayUnit,
  userTempOrigin,
  onUpdateUserTempOrigin,
  pickedInternalPoint,
  pickedPointLabel,
  onStartPickPointFromViewport,
  ifcGeoreference,
  canManage,
  apiFetch,
  onCoordinateSystemSynced,
  showToast,
}: BimCoordinatesModalProps) {
  const [section, setSection] = useState<'overview' | 'project_origin' | 'survey' | 'history'>('overview');
  const [busy, setBusy] = useState(false);

  // Project Origin form (strings to support Persian/Arabic digits cleanly)
  const [poX, setPoX] = useState(String(coordinateSystem.projectOrigin.internalAnchor[0]));
  const [poY, setPoY] = useState(String(coordinateSystem.projectOrigin.internalAnchor[1]));
  const [poZ, setPoZ] = useState(String(coordinateSystem.projectOrigin.internalAnchor[2]));
  const [poRot, setPoRot] = useState(String(coordinateSystem.projectOrigin.rotationDeg));
  const [poNote, setPoNote] = useState(coordinateSystem.projectOrigin.note || '');

  // Survey Control form
  const [svAx, setSvAx] = useState(String(coordinateSystem.surveyControl.internalAnchor[0]));
  const [svAy, setSvAy] = useState(String(coordinateSystem.surveyControl.internalAnchor[1]));
  const [svAz, setSvAz] = useState(String(coordinateSystem.surveyControl.internalAnchor[2]));
  const [svQx, setSvQx] = useState(String(coordinateSystem.surveyControl.targetSurvey[0]));
  const [svQy, setSvQy] = useState(String(coordinateSystem.surveyControl.targetSurvey[1]));
  const [svQz, setSvQz] = useState(String(coordinateSystem.surveyControl.targetSurvey[2]));
  const [svRot, setSvRot] = useState(String(coordinateSystem.surveyControl.rotationDeg));
  const [svScale, setSvScale] = useState(String(coordinateSystem.surveyControl.scale || 1));
  const [svCrs, setSvCrs] = useState(coordinateSystem.surveyControl.horizontalCrs || 'EPSG:32639');
  const [svDatum, setSvDatum] = useState(coordinateSystem.surveyControl.verticalDatum || 'MSL_PERSIAN_GULF');
  const [svTol, setSvTol] = useState(String(coordinateSystem.surveyControl.toleranceMeters || 0.02));
  const [svNote, setSvNote] = useState(coordinateSystem.surveyControl.sourceNote || '');

  // Optional 2nd control point
  const [useTwoPoint, setUseTwoPoint] = useState(false);
  const [svA2x, setSvA2x] = useState('13');
  const [svA2y, setSvA2y] = useState('24');
  const [svA2z, setSvA2z] = useState('3');
  const [svQ2x, setSvQ2x] = useState('499996');
  const [svQ2y, setSvQ2y] = useState('4000003');
  const [svQ2z, setSvQ2z] = useState('121');

  // Preview sample point
  const [previewSampleX, setPreviewSampleX] = useState('13');
  const [previewSampleY, setPreviewSampleY] = useState('24');
  const [previewSampleZ, setPreviewSampleZ] = useState('3');

  const surveyValidation = useMemo(() => {
    const parseTriple = (xs: string, ys: string, zs: string): Vec3 | string => {
      const px = parseStrictNumericInput(xs);
      const py = parseStrictNumericInput(ys);
      const pz = parseStrictNumericInput(zs);
      if (!px.ok) return `محور X: ${px.error}`;
      if (!py.ok) return `محور Y: ${py.error}`;
      if (!pz.ok) return `محور Z: ${pz.error}`;
      return [
        displayUnitToMeters(px.value, displayUnit),
        displayUnitToMeters(py.value, displayUnit),
        displayUnitToMeters(pz.value, displayUnit),
      ];
    };

    const a1 = parseTriple(svAx, svAy, svAz);
    if (typeof a1 === 'string') return { ok: false as const, error: `نقطه مبنای داخلی — ${a1}` };
    const q1 = parseTriple(svQx, svQy, svQz);
    if (typeof q1 === 'string') return { ok: false as const, error: `مختصات نقشه‌برداری — ${q1}` };
    const sParsed = parseStrictNumericInput(svScale);
    if (!sParsed.ok || sParsed.value <= 0) return { ok: false as const, error: 'ضریب مقیاس باید عددی مثبت باشد.' };
    const tolParsed = parseStrictNumericInput(svTol);
    if (!tolParsed.ok || tolParsed.value <= 0) return { ok: false as const, error: 'تلورانس باید عددی مثبت باشد.' };

    let thetaDeg = 0;
    let twoPointReport: ReturnType<typeof solveTwoPointSurveyAlignment> | null = null;
    let a2: Vec3 | undefined;
    let q2: Vec3 | undefined;

    if (useTwoPoint) {
      const pA2 = parseTriple(svA2x, svA2y, svA2z);
      if (typeof pA2 === 'string') return { ok: false as const, error: `نقطه دوم داخلی — ${pA2}` };
      const pQ2 = parseTriple(svQ2x, svQ2y, svQ2z);
      if (typeof pQ2 === 'string') return { ok: false as const, error: `نقطه دوم نقشه‌برداری — ${pQ2}` };
      a2 = pA2;
      q2 = pQ2;
      twoPointReport = solveTwoPointSurveyAlignment({
        a1,
        q1,
        a2,
        q2,
        scale: sParsed.value,
        toleranceMeters: tolParsed.value,
      });
      if (!twoPointReport.valid) {
        return { ok: false as const, error: twoPointReport.error || 'خطای باقیمانده بیش از تلورانس مجاز است.', twoPointReport };
      }
      thetaDeg = twoPointReport.rotationDeg;
    } else {
      const rParsed = parseStrictNumericInput(svRot);
      if (!rParsed.ok) return { ok: false as const, error: `زاویه دوران: ${rParsed.error}` };
      thetaDeg = rParsed.value;
    }

    const sp = parseTriple(previewSampleX, previewSampleY, previewSampleZ);
    const sampleInternal: Vec3 = typeof sp === 'string' ? a1 : sp;
    const predicted = forwardTransformPoint(sampleInternal, {
      internalAnchor: a1,
      targetOrigin: q1,
      rotationDeg: thetaDeg,
      scale: sParsed.value,
    });
    const roundTrip = inverseTransformPoint(predicted, {
      internalAnchor: a1,
      targetOrigin: q1,
      rotationDeg: thetaDeg,
      scale: sParsed.value,
    });
    const rtErrMm = Math.round(
      Math.hypot(
        roundTrip[0] - sampleInternal[0],
        roundTrip[1] - sampleInternal[1],
        roundTrip[2] - sampleInternal[2]
      ) * 1000 * 1000
    ) / 1000;

    return {
      ok: true as const,
      a1,
      q1,
      a2,
      q2,
      thetaDeg,
      scale: sParsed.value,
      toleranceMeters: tolParsed.value,
      twoPointReport,
      sampleInternal,
      predicted,
      rtErrMm,
    };
  }, [
    svAx,
    svAy,
    svAz,
    svQx,
    svQy,
    svQz,
    svRot,
    svScale,
    svTol,
    useTwoPoint,
    svA2x,
    svA2y,
    svA2z,
    svQ2x,
    svQ2y,
    svQ2z,
    previewSampleX,
    previewSampleY,
    previewSampleZ,
    displayUnit,
  ]);

  if (!open) return null;

  const applyPickedPointTo = (target: 'project' | 'survey_a1' | 'survey_a2' | 'user_temp') => {
    if (!pickedInternalPoint) return;
    const ux = String(metersToDisplayUnit(pickedInternalPoint[0], displayUnit));
    const uy = String(metersToDisplayUnit(pickedInternalPoint[1], displayUnit));
    const uz = String(metersToDisplayUnit(pickedInternalPoint[2], displayUnit));
    if (target === 'project') {
      setPoX(ux);
      setPoY(uy);
      setPoZ(uz);
    } else if (target === 'survey_a1') {
      setSvAx(ux);
      setSvAy(uy);
      setSvAz(uz);
    } else if (target === 'survey_a2') {
      setSvA2x(ux);
      setSvA2y(uy);
      setSvA2z(uz);
    } else {
      onUpdateUserTempOrigin({ active: true, internalAnchor: pickedInternalPoint, rotationDeg: 0 });
      onSelectActiveFrame('user_temp');
      showToast('مبدأ موقت کاربر روی نقطه انتخاب‌شده تنظیم شد (مختصات پروژه دست‌نخورده ماند).', 'info');
    }
  };

  const commitProjectOrigin = async () => {
    const px = parseStrictNumericInput(poX);
    const py = parseStrictNumericInput(poY);
    const pz = parseStrictNumericInput(poZ);
    const pr = parseStrictNumericInput(poRot);
    if (!px.ok || !py.ok || !pz.ok || !pr.ok) {
      showToast('مقادیر عددی مبدأ پروژه نامعتبر است؛ از ارقام معتبر استفاده کنید.', 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'coordinates_update_project_origin',
          projectId,
          expectedRevision: coordinateSystem.revision,
          internalAnchor: [
            displayUnitToMeters(px.value, displayUnit),
            displayUnitToMeters(py.value, displayUnit),
            displayUnitToMeters(pz.value, displayUnit),
          ],
          rotationDeg: pr.value,
          note: poNote.trim() || 'تنظیم نقطه صفر پروژه',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        coordinateSystem?: ProjectCoordinateSystem;
      };
      if (!res.ok || !json.coordinateSystem) {
        showToast(json.error || 'خطا در ذخیره مبدأ پروژه', 'error');
        return;
      }
      onCoordinateSystemSynced(json.coordinateSystem);
      showToast('نقطه صفر پروژه ثبت شد (هندسه داخلی و مرجع نقشه‌برداری دست‌نخورده ماندند).', 'success');
    } finally {
      setBusy(false);
    }
  };

  const commitSurveyControl = async () => {
    if (!surveyValidation.ok) {
      showToast(surveyValidation.error, 'error');
      return;
    }
    setBusy(true);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'coordinates_update_survey',
          projectId,
          expectedRevision: coordinateSystem.revision,
          internalAnchor: surveyValidation.a1,
          targetSurvey: surveyValidation.q1,
          secondInternalPoint: surveyValidation.a2,
          secondSurveyPoint: surveyValidation.q2,
          rotationDeg: surveyValidation.thetaDeg,
          scale: surveyValidation.scale,
          horizontalCrs: svCrs.trim() || 'EPSG:32639',
          verticalDatum: svDatum.trim() || 'MSL_PERSIAN_GULF',
          verticalStatus: 'known',
          toleranceMeters: surveyValidation.toleranceMeters,
          sourceNote: svNote.trim() || 'تخصیص مختصات نقشه‌برداری',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        coordinateSystem?: ProjectCoordinateSystem;
      };
      if (!res.ok || !json.coordinateSystem) {
        showToast(json.error || 'خطا در ثبت مرجع نقشه‌برداری', 'error');
        return;
      }
      onCoordinateSystemSynced(json.coordinateSystem);
      onSelectActiveFrame('survey');
      showToast('مختصات نقشه‌برداری با موفقیت ثبت شد (بدون جابه‌جایی هندسه یا تغییر متره).', 'success');
    } finally {
      setBusy(false);
    }
  };

  const handleRollback = async (targetRevision: number) => {
    setBusy(true);
    try {
      const res = await apiFetch('/api/bim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'coordinates_rollback',
          projectId,
          expectedRevision: coordinateSystem.revision,
          targetRevision,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        coordinateSystem?: ProjectCoordinateSystem;
      };
      if (!res.ok || !json.coordinateSystem) {
        showToast(json.error || 'خطا در بازگردانی نسخه مختصات', 'error');
        return;
      }
      onCoordinateSystemSynced(json.coordinateSystem);
      showToast(`دستگاه مختصات به نسخه ${targetRevision} بازگردانی شد (هندسه و متره ثابت ماندند).`, 'info');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="مبدأ و مختصات BIM"
      data-testid="bim-coordinates-modal"
    >
      <div className="flex h-[min(88vh,780px)] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-300 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Compass className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">مبدأ و مختصات / مرجع نقشه‌برداری</h2>
              <p className="text-[11px] text-slate-500">
                چهار دستگاه مستقل · <span dir="ltr" className="font-mono">rev {coordinateSystem.revision}</span> · بدون جابه‌جایی هندسه داخلی یا تغییر متره
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
              <span className="px-1.5 text-slate-500">واحد نمایش:</span>
              {(['m', 'mm', 'ft'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => onSelectDisplayUnit(u)}
                  dir="ltr"
                  className={`rounded px-2 py-0.5 font-mono font-semibold ${
                    displayUnit === u ? 'bg-[#0E7C7B] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-100"
              aria-label="بستن پنجره مبدأ و مختصات"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ['overview', 'نمای ۴ دستگاه مختصات'],
                ['project_origin', 'تنظیم نقطهٔ صفر (مبدأ پروژه)'],
                ['survey', 'تخصیص مختصات نقشه‌برداری'],
                ['history', `تاریخچه و بازگردانی (${coordinateSystem.history.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  section === id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {pickedInternalPoint && (
            <div className="flex items-center gap-2 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] text-teal-900">
              <Crosshair className="h-3.5 w-3.5 text-[#0E7C7B]" />
              <span>نقطه انتخاب‌شده از مدل ({pickedPointLabel || 'رأس'}):</span>
              <span dir="ltr" className="font-mono font-bold">
                {formatCoordTupleLtr(pickedInternalPoint, displayUnit)}
              </span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50/70 p-4">
          {section === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* 1. Internal Origin */}
                <div
                  className={`rounded-xl border p-3.5 ${
                    activeFrame === 'internal' ? 'border-[#0E7C7B] bg-white ring-1 ring-[#0E7C7B]/30' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">۱. مبدأ داخلی (Internal Origin)</span>
                    <button
                      type="button"
                      onClick={() => onSelectActiveFrame('internal')}
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        activeFrame === 'internal' ? 'bg-[#0E7C7B] text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {activeFrame === 'internal' ? 'فعال در نمایش' : 'نمایش با این مبدأ'}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    ثابت و تغییرناپذیر (<span dir="ltr" className="font-mono">0, 0, 0 m</span>)؛ همه هندسه‌ها و متره‌ها نسبت به این مبدأ ذخیره می‌شوند تا خطای شناور رخ ندهد.
                  </p>
                </div>

                {/* 2. Project Origin */}
                <div
                  className={`rounded-xl border p-3.5 ${
                    activeFrame === 'project' ? 'border-[#0E7C7B] bg-white ring-1 ring-[#0E7C7B]/30' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">۲. مبدأ پروژه (Project Zero)</span>
                    <button
                      type="button"
                      onClick={() => onSelectActiveFrame('project')}
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        activeFrame === 'project' ? 'bg-[#0E7C7B] text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {activeFrame === 'project' ? 'فعال در نمایش' : 'نمایش با این مبدأ'}
                    </button>
                  </div>
                  <div dir="ltr" className="mt-1.5 font-mono text-[11px] text-slate-700">
                    Anchor: {formatCoordTupleLtr(coordinateSystem.projectOrigin.internalAnchor, displayUnit)} · Project North: {coordinateSystem.projectOrigin.rotationDeg}°
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSection('project_origin')}
                      className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      تنظیم نقطهٔ صفر
                    </button>
                  </div>
                </div>

                {/* 3. User Temporary Origin */}
                <div
                  className={`rounded-xl border p-3.5 ${
                    activeFrame === 'user_temp' ? 'border-[#0E7C7B] bg-white ring-1 ring-[#0E7C7B]/30' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">۳. مبدأ موقت کاربر (User Origin)</span>
                    <button
                      type="button"
                      onClick={() => onSelectActiveFrame('user_temp')}
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        activeFrame === 'user_temp' ? 'bg-[#0E7C7B] text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {activeFrame === 'user_temp' ? 'فعال در نمایش' : 'نمایش با این مبدأ'}
                    </button>
                  </div>
                  <div dir="ltr" className="mt-1.5 font-mono text-[11px] text-slate-700">
                    {userTempOrigin.active
                      ? `Local Anchor: ${formatCoordTupleLtr(userTempOrigin.internalAnchor, displayUnit)}`
                      : 'غیرفعال (در نشست کاربر)'}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onStartPickPointFromViewport('user_temp');
                        onClose();
                      }}
                      className="rounded border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      انتخاب نقطهٔ معلوم از نما
                    </button>
                    {userTempOrigin.active && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateUserTempOrigin({ active: false, internalAnchor: [0, 0, 0], rotationDeg: 0 });
                          onSelectActiveFrame('project');
                        }}
                        className="rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] text-rose-700"
                      >
                        بازنشانی موقت
                      </button>
                    )}
                  </div>
                </div>

                {/* 4. Survey Control Frame */}
                <div
                  className={`rounded-xl border p-3.5 ${
                    activeFrame === 'survey' ? 'border-[#0E7C7B] bg-white ring-1 ring-[#0E7C7B]/30' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Globe2 className="h-3.5 w-3.5 text-[#0E7C7B]" />
                      ۴. مرجع نقشه‌برداری (Survey Control)
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectActiveFrame('survey')}
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                        activeFrame === 'survey' ? 'bg-[#0E7C7B] text-white' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {activeFrame === 'survey' ? 'فعال در نمایش' : 'نمایش با این مبدأ'}
                    </button>
                  </div>
                  {coordinateSystem.surveyControl.configured ? (
                    <div dir="ltr" className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-700">
                      <div>
                        CRS: {coordinateSystem.surveyControl.horizontalCrs} · Datum: {coordinateSystem.surveyControl.verticalDatum}
                      </div>
                      <div>
                        Target: {formatCoordTupleLtr(coordinateSystem.surveyControl.targetSurvey, displayUnit)} · Grid θ={coordinateSystem.surveyControl.rotationDeg}° (CCW)
                      </div>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-amber-700">
                      هنوز مختصات نقشه‌برداری ثبت نشده است — برای اتصال به UTM/شبکه محلی از دکمه زیر اقدام کنید.
                    </p>
                  )}
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setSection('survey')}
                      className="rounded bg-[#0E7C7B] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0B6362]"
                      data-testid="coords-open-survey-tab-btn"
                    >
                      تخصیص مختصات نقشه‌برداری
                    </button>
                  </div>
                </div>
              </div>

              {/* Project North vs Grid North + Independent IFC Georeference Card */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="text-xs font-bold text-slate-800">جهت‌گیری: شمال پروژه در برابر شمال شبکه نقشه‌برداری</div>
                  <div className="mt-2 flex items-center gap-4 text-xs">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      <div className="text-[10px] text-slate-500">شمال پروژه (Project North)</div>
                      <div dir="ltr" className="font-mono font-bold text-slate-900">
                        {coordinateSystem.projectOrigin.rotationDeg}° CCW
                      </div>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      <div className="text-[10px] text-slate-500">شمال شبکه (Grid / Survey North)</div>
                      <div dir="ltr" className="font-mono font-bold text-[#0E7C7B]">
                        {coordinateSystem.surveyControl.configured
                          ? `${coordinateSystem.surveyControl.rotationDeg}° CCW`
                          : 'نامشخص'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-800">اطلاعات زمین‌مرجع فایل IFC (مستقل)</span>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                        ifcGeoreference?.status === 'georeferenced'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {ifcGeoreference?.status === 'georeferenced' ? 'دارای IfcMapConversion' : 'زمین‌مرجع نامشخص'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-5 text-slate-600">
                    {ifcGeoreference?.rawSummary ||
                      'زمین‌مرجع نامشخص — فایل IFC فعلی فاقد IfcMapConversion / IfcProjectedCRS قابل تأیید است و سیستم هیچ مختصات جعلی تولید نمی‌کند.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {section === 'project_origin' && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">تنظیم نقطهٔ صفر پروژه (مبدأ پروژه)</h3>
                  <p className="text-[11px] text-slate-500">
                    این عملیات فقط نقطه مرجع نمایش پروژه را تنظیم می‌کند؛ مختصات نقشه‌برداری و هندسه داخلی بدون تغییر باقی می‌مانند.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onStartPickPointFromViewport('project_zero');
                      onClose();
                    }}
                    className="flex items-center gap-1 rounded-md border border-[#0E7C7B] bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-[#0E7C7B]"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    انتخاب نقطهٔ معلوم از نما
                  </button>
                  {pickedInternalPoint && (
                    <button
                      type="button"
                      onClick={() => applyPickedPointTo('project')}
                      className="rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      درج نقطه انتخاب‌شده
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="text-[11px] text-slate-700">
                  مبنای داخلی X ({displayUnit})
                  <input value={poX} onChange={(e) => setPoX(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs" />
                </label>
                <label className="text-[11px] text-slate-700">
                  مبنای داخلی Y ({displayUnit})
                  <input value={poY} onChange={(e) => setPoY(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs" />
                </label>
                <label className="text-[11px] text-slate-700">
                  تراز مبنای داخلی Z ({displayUnit})
                  <input value={poZ} onChange={(e) => setPoZ(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs" />
                </label>
                <label className="text-[11px] text-slate-700">
                  زاویه شمال پروژه (° CCW)
                  <input value={poRot} onChange={(e) => setPoRot(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 font-mono text-xs" />
                </label>
              </div>
              <input
                value={poNote}
                onChange={(e) => setPoNote(e.target.value)}
                placeholder="توضیح مبنا (مثلاً تقاطع محور A1 در تراز کف همکف)"
                className="w-full rounded border border-slate-300 px-3 py-1.5 text-xs"
              />
              <div className="flex justify-end gap-2">
                {canManage ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={commitProjectOrigin}
                    className="rounded-lg bg-[#0E7C7B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B6362]"
                  >
                    تأیید و ثبت نقطهٔ صفر پروژه
                  </button>
                ) : (
                  <span className="flex items-center gap-1 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" /> تغییر مختصات پروژه نیازمند دسترسی مدیریت BIM است.
                  </span>
                )}
              </div>
            </div>
          )}

          {section === 'survey' && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900">تخصیص مختصات نقشه‌برداری (معادله صلب دقیق)</h3>
                  <p className="text-[11px] text-slate-500">
                    ارقام فارسی/عربی (۰-۹) پشتیبانی می‌شوند · فرمول دقیق:{' '}
                    <span dir="ltr" className="font-mono">target(p) = q + s · Rz(θ) · (p − a)</span>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onStartPickPointFromViewport('survey_anchor');
                      onClose();
                    }}
                    className="flex items-center gap-1 rounded-md border border-[#0E7C7B] bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-[#0E7C7B]"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    انتخاب نقطهٔ معلوم از نما
                  </button>
                  {pickedInternalPoint && (
                    <button
                      type="button"
                      onClick={() => applyPickedPointTo('survey_a1')}
                      className="rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-white"
                    >
                      درج در نقطه مبنا
                    </button>
                  )}
                  <label className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={useTwoPoint}
                      onChange={(e) => setUseTwoPoint(e.target.checked)}
                    />
                    کنترل دونقطه‌ای (محاسبه θ و خطای باقیمانده)
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-bold text-slate-800">نقطه معلوم ۱ در مدل (مبدأ داخلی · {displayUnit})</div>
                  <div className="grid grid-cols-3 gap-2">
                    <input value={svAx} onChange={(e) => setSvAx(e.target.value)} dir="ltr" placeholder="a.x" data-testid="survey-ax" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                    <input value={svAy} onChange={(e) => setSvAy(e.target.value)} dir="ltr" placeholder="a.y" data-testid="survey-ay" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                    <input value={svAz} onChange={(e) => setSvAz(e.target.value)} dir="ltr" placeholder="a.z" data-testid="survey-az" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-bold text-slate-800">مختصات نقشه‌برداری هدف ۱ (E, N, H · {displayUnit})</div>
                  <div className="grid grid-cols-3 gap-2">
                    <input value={svQx} onChange={(e) => setSvQx(e.target.value)} dir="ltr" placeholder="Easting" data-testid="survey-qx" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                    <input value={svQy} onChange={(e) => setSvQy(e.target.value)} dir="ltr" placeholder="Northing" data-testid="survey-qy" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                    <input value={svQz} onChange={(e) => setSvQz(e.target.value)} dir="ltr" placeholder="Elevation" data-testid="survey-qz" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                  </div>
                </div>
              </div>

              {useTwoPoint && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                    <div className="text-[11px] font-bold text-amber-900">نقطه کنترل ۲ در مدل (داخلی · {displayUnit})</div>
                    <div className="grid grid-cols-3 gap-2">
                      <input value={svA2x} onChange={(e) => setSvA2x(e.target.value)} dir="ltr" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                      <input value={svA2y} onChange={(e) => setSvA2y(e.target.value)} dir="ltr" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                      <input value={svA2z} onChange={(e) => setSvA2z(e.target.value)} dir="ltr" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                    </div>
                  </div>
                  <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                    <div className="text-[11px] font-bold text-amber-900">مختصات نقشه‌برداری نقطه کنترل ۲ (E2, N2, H2)</div>
                    <div className="grid grid-cols-3 gap-2">
                      <input value={svQ2x} onChange={(e) => setSvQ2x(e.target.value)} dir="ltr" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                      <input value={svQ2y} onChange={(e) => setSvQ2y(e.target.value)} dir="ltr" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                      <input value={svQ2z} onChange={(e) => setSvQ2z(e.target.value)} dir="ltr" className="rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs" />
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {!useTwoPoint && (
                  <label className="text-[11px] text-slate-700">
                    زاویه دوران θ (° CCW)
                    <input value={svRot} onChange={(e) => setSvRot(e.target.value)} dir="ltr" data-testid="survey-rot" className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                  </label>
                )}
                <label className="text-[11px] text-slate-700">
                  مقیاس (s)
                  <input value={svScale} onChange={(e) => setSvScale(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                </label>
                <label className="text-[11px] text-slate-700">
                  CRS افقی (EPSG)
                  <input value={svCrs} onChange={(e) => setSvCrs(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                </label>
                <label className="text-[11px] text-slate-700">
                  مبنای ارتفاعی (Datum)
                  <input value={svDatum} onChange={(e) => setSvDatum(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                </label>
                <label className="text-[11px] text-slate-700">
                  تلورانس مجاز (m)
                  <input value={svTol} onChange={(e) => setSvTol(e.target.value)} dir="ltr" className="mt-1 w-full rounded border border-slate-300 px-2 py-1.5 font-mono text-xs" />
                </label>
              </div>

              {/* Live Mathematical Preview */}
              <div
                className={`rounded-lg border p-3 ${
                  surveyValidation.ok ? 'border-emerald-200 bg-emerald-50/60' : 'border-rose-200 bg-rose-50/70'
                }`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                    {surveyValidation.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                    )}
                    پیش‌نمایش تبدیل مختصات (قبل از تأیید)
                  </span>
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <span className="text-slate-600">نقطه تست p:</span>
                    <input value={previewSampleX} onChange={(e) => setPreviewSampleX(e.target.value)} dir="ltr" className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px]" />
                    <input value={previewSampleY} onChange={(e) => setPreviewSampleY(e.target.value)} dir="ltr" className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px]" />
                    <input value={previewSampleZ} onChange={(e) => setPreviewSampleZ(e.target.value)} dir="ltr" className="w-14 rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px]" />
                  </div>
                </div>
                {surveyValidation.ok ? (
                  <div className="space-y-1 text-xs text-emerald-950">
                    <div>
                      مختصات پیش‌بینی‌شده در شبکه نقشه‌برداری:{' '}
                      <span dir="ltr" className="font-mono font-bold" data-testid="survey-preview-result">
                        {formatCoordTupleLtr(surveyValidation.predicted, displayUnit)}
                      </span>
                    </div>
                    <div className="text-[11px] text-emerald-800">
                      زاویه محاسبه‌شده θ: <span dir="ltr" className="font-mono">{surveyValidation.thetaDeg}°</span> · خطای رفت‌وبرگشت معکوس:{' '}
                      <span dir="ltr" className="font-mono">{surveyValidation.rtErrMm} mm</span>
                      {surveyValidation.twoPointReport && (
                        <>
                          {' '}· باقیمانده نقطه ۲: افقی{' '}
                          <span dir="ltr" className="font-mono">{surveyValidation.twoPointReport.horizontalResidualM}m</span> / قائم{' '}
                          <span dir="ltr" className="font-mono">{surveyValidation.twoPointReport.verticalResidualM}m</span>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="text-xs font-medium text-rose-800">{surveyValidation.error}</div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  value={svNote}
                  onChange={(e) => setSvNote(e.target.value)}
                  placeholder="منبع نقشه‌برداری (مثلاً نقشه UTM تیم نقشه‌برداری تاریخ ۱۴۰۵/۰۹)"
                  className="min-w-60 flex-1 rounded border border-slate-300 px-3 py-1.5 text-xs"
                />
                {canManage ? (
                  <button
                    type="button"
                    disabled={busy || !surveyValidation.ok}
                    onClick={commitSurveyControl}
                    className="rounded-lg bg-[#0E7C7B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B6362] disabled:opacity-45"
                    data-testid="survey-commit-btn"
                  >
                    تأیید و انتشار مختصات نقشه‌برداری
                  </button>
                ) : (
                  <span className="flex items-center gap-1 text-xs text-slate-500">
                    <Lock className="h-3.5 w-3.5" /> دسترسی فقط‌خواندنی
                  </span>
                )}
              </div>
            </div>
          )}

          {section === 'history' && (
            <div className="space-y-2.5">
              {coordinateSystem.history.map((snap) => (
                <div
                  key={`${snap.revision}_${snap.createdAt}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3"
                >
                  <div>
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <History className="h-3.5 w-3.5 text-slate-500" />
                      <span>نسخه {snap.revision}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                        {snap.kind === 'survey_control'
                          ? 'مرجع نقشه‌برداری'
                          : snap.kind === 'rollback'
                            ? 'بازگردانی'
                            : 'مبدأ پروژه'}
                      </span>
                      <span className="text-[11px] font-normal text-slate-500">توسط {snap.actorLabel}</span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-600">{snap.note}</div>
                    <div dir="ltr" className="mt-0.5 font-mono text-[10px] text-slate-500">
                      ProjectOrigin={formatCoordTupleLtr(snap.projectOrigin.internalAnchor, displayUnit)} · Survey=
                      {snap.surveyControl.configured
                        ? `${snap.surveyControl.horizontalCrs} ${formatCoordTupleLtr(snap.surveyControl.targetSurvey, displayUnit)} θ=${snap.surveyControl.rotationDeg}°`
                        : 'Unconfigured'}
                    </div>
                  </div>
                  {canManage && snap.revision !== coordinateSystem.revision && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRollback(snap.revision)}
                      className="flex items-center gap-1 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      بازگردانی به این نسخه
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

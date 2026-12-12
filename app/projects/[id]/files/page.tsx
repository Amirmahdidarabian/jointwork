'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  Folder,
  FolderPlus,
  Upload,
  Download,
  FileText,
  History,
  Box,
} from 'lucide-react';
import { useJointwork } from '@/components/JointworkProvider';
import {
  EmptyState,
  ErrorBanner,
  PageHeader,
  PermissionDenied,
  ProjectSubNav,
} from '@/components/ui/JointworkPrimitives';
import { formatJalaliDateTime, toPersianDigits } from '@/lib/jalali';
import type { ProjectFile } from '@/lib/types';

function formatBytesPersian(bytes: number): string {
  if (bytes < 1024) return `${toPersianDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toPersianDigits(Math.round(bytes / 1024))} کیلوبایت`;
  return `${toPersianDigits((bytes / (1024 * 1024)).toFixed(1))} مگابایت`;
}

export default function ProjectFilesPage() {
  const params = useParams();
  const projectId = String(params?.id || '');
  const { state, getUser, can, apiFetch, refresh, showToast } = useJointwork();

  const [selectedFolderId, setSelectedFolderId] = useState<string>('all');
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [uploadNote, setUploadNote] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const newFileInputRef = useRef<HTMLInputElement | null>(null);
  const versionInputRef = useRef<HTMLInputElement | null>(null);
  const [versionTargetFileId, setVersionTargetFileId] = useState<string | null>(null);

  const project = state?.projects.find((p) => p.id === projectId);
  const folders = useMemo(
    () => state?.folders.filter((f) => f.projectId === projectId) ?? [],
    [state, projectId]
  );
  const files = useMemo(
    () =>
      state?.files.filter((f) => {
        if (f.projectId !== projectId) return false;
        if (selectedFolderId !== 'all' && f.folderId !== selectedFolderId) return false;
        return true;
      }) ?? [],
    [state, projectId, selectedFolderId]
  );

  if (!state) return null;
  if (!project || !can(projectId, 'view_project')) {
    return (
      <PermissionDenied message="شما مجوز مشاهده فایل‌ها و مستندات این پروژه را ندارید." />
    );
  }

  const canUpload = can(projectId, 'manage_files');
  const activeFile: ProjectFile | undefined =
    files.find((f) => f.id === selectedFileId) ?? files[0];

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setError(null);
    const res = await apiFetch('/api/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'create_folder', projectId, name: newFolderName.trim() }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error || 'خطا در ایجاد پوشه');
      return;
    }
    setNewFolderName('');
    await refresh();
    showToast('پوشه جدید در پروژه ایجاد شد.');
  };

  const handleFileUpload = async (file: File, existingFileId?: string) => {
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('projectId', projectId);
      form.append(
        'folderId',
        selectedFolderId !== 'all' ? selectedFolderId : folders[0]?.id || ''
      );
      if (existingFileId) form.append('existingFileId', existingFileId);
      if (uploadNote.trim()) form.append('note', uploadNote.trim());
      form.append('file', file, file.name);

      const res = await apiFetch('/api/files', { method: 'POST', body: form });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'خطا در بارگذاری فایل');
      setUploadNote('');
      setVersionTargetFileId(null);
      await refresh();
      showToast(existingFileId ? 'نسخه جدید فایل ثبت شد.' : 'فایل جدید با موفقیت بارگذاری شد.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در بارگذاری');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`فایل‌ها و مستندات پروژه · ${project.title}`}
        subtitle="پوشه‌بندی، نسخه‌بندی و دسترسی مجاز به نقشه‌ها و مدل‌ها (PDF, DWG, IFC, 3D, XLSX — بدون نیاز به پیش‌نمایش سه‌بعدی داخلی)"
        actions={
          canUpload ? (
            <>
              <input
                ref={newFileInputRef}
                type="file"
                className="hidden"
                accept=".pdf,.dwg,.dxf,.ifc,.rvt,.glb,.gltf,.obj,.xlsx,.xls,.docx,.png,.jpg,.jpeg,.txt"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFileUpload(f);
                  e.target.value = '';
                }}
              />
              <input
                ref={versionInputRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f && versionTargetFileId) void handleFileUpload(f, versionTargetFileId);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => newFileInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E7C7B] text-white text-sm font-medium hover:bg-[#0A6261] disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                <span>{uploading ? 'در حال بارگذاری...' : 'بارگذاری فایل جدید'}</span>
              </button>
            </>
          ) : null
        }
      />

      <ProjectSubNav projectId={projectId} />
      {canUpload && <Link href={`/projects/${projectId}/files/evidence`} className="inline-flex rounded-lg border bg-white px-3 py-2 text-sm text-teal-800">فهرست شاهدهای نسخه‌دار</Link>}

      {error && <ErrorBanner message={error} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Folders Sidebar */}
        <aside className="lg:col-span-3 space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            <div className="text-xs font-bold text-slate-600 px-2 pb-1">پوشه‌های پروژه</div>
            <button
              type="button"
              onClick={() => setSelectedFolderId('all')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold ${
                selectedFolderId === 'all'
                  ? 'bg-[#E6F6F3] text-[#0D7A72]'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-2">
                <Folder className="w-4 h-4" />
                <span>همه فایل‌ها</span>
              </span>
              <span className="tabular-nums">
                {toPersianDigits(state.files.filter((f) => f.projectId === projectId).length)}
              </span>
            </button>

            {folders.map((fld) => {
              const count = state.files.filter(
                (f) => f.projectId === projectId && f.folderId === fld.id
              ).length;
              return (
                <button
                  key={fld.id}
                  type="button"
                  onClick={() => setSelectedFolderId(fld.id)}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium ${
                    selectedFolderId === fld.id
                      ? 'bg-[#E6F6F3] text-[#0D7A72] font-semibold'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Folder className="w-4 h-4 shrink-0" />
                    <span className="truncate">{fld.name}</span>
                  </span>
                  <span className="tabular-nums">{toPersianDigits(count)}</span>
                </button>
              );
            })}

            {canUpload && (
              <form onSubmit={handleCreateFolder} className="pt-3 border-t border-slate-100 space-y-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="نام پوشه جدید..."
                  aria-label="نام پوشه جدید"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  <span>ایجاد پوشه</span>
                </button>
              </form>
            )}
          </div>

          {canUpload && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
              <label htmlFor="file-note" className="block text-xs font-semibold text-slate-700">
                توضیح نسخه پیش از بارگذاری (اختیاری)
              </label>
              <input
                id="file-note"
                type="text"
                value={uploadNote}
                onChange={(e) => setUploadNote(e.target.value)}
                placeholder="مثلاً: اصلاح تراز بازشوها"
                className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
              />
            </div>
          )}
        </aside>

        {/* Files List & Version History */}
        <div className="lg:col-span-9 space-y-5">
          {files.length === 0 ? (
            <EmptyState
              title="فایلی در این پوشه ثبت نشده است"
              description="فایل‌های PDF، DWG، IFC و مدل‌های سه‌بعدی پروژه را بارگذاری و نسخه‌بندی کنید."
            />
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="py-3 px-4 font-semibold">نام فایل</th>
                      <th className="py-3 px-4 font-semibold">فرمت</th>
                      <th className="py-3 px-4 font-semibold">نسخه جاری</th>
                      <th className="py-3 px-4 font-semibold">آخرین بروزرسانی</th>
                      <th className="py-3 px-4 font-semibold">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {files.map((file) => {
                      const isSel = activeFile?.id === file.id;
                      const isModel = file.fileType === 'IFC' || file.fileType === '3D' || file.fileType === 'DWG';
                      return (
                        <tr
                          key={file.id}
                          onClick={() => setSelectedFileId(file.id)}
                          className={`cursor-pointer ${
                            isSel ? 'bg-[#E6F6F3]/50' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2 font-semibold text-[#0F2537]">
                              {isModel ? (
                                <Box className="w-4 h-4 text-sky-600 shrink-0" />
                              ) : (
                                <FileText className="w-4 h-4 text-[#0E7C7B] shrink-0" />
                              )}
                              <span dir="ltr" className="truncate max-w-xs">
                                {file.name}
                              </span>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                              {file.fileType}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs font-semibold tabular-nums text-[#0E7C7B]">
                            نسخه {toPersianDigits(file.currentVersion)}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-500 tabular-nums">
                            {formatJalaliDateTime(file.updatedAt)}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              <a
                                href={`/api/files/${file.id}?version=${file.currentVersion}`}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-[#0E7C7B] hover:text-[#0E7C7B]"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>دانلود</span>
                              </a>
                              {file.fileType === 'IFC' && (
                                <Link
                                  href={`/projects/${projectId}/bim`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="px-2.5 py-1.5 rounded-lg bg-sky-50 text-sky-700 text-xs font-semibold hover:bg-sky-100"
                                >
                                  نمایش در BIM
                                </Link>
                              )}
                              {canUpload && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setVersionTargetFileId(file.id);
                                    versionInputRef.current?.click();
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#E6F6F3] text-[#0D7A72] text-xs font-semibold hover:bg-[#d2f0ea]"
                                >
                                  نسخه جدید
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Selected File Version History */}
          {activeFile && (
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#0E7C7B]" />
                  <h2 className="text-sm font-bold text-[#0F2537]">
                    تاریخچه نسخه‌های <span dir="ltr">{activeFile.name}</span>
                  </h2>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {toPersianDigits(activeFile.versions.length)} نسخه ثبت‌شده
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {[...activeFile.versions].reverse().map((v) => (
                  <div
                    key={v.version}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[#0F2537]">
                        نسخه {toPersianDigits(v.version)} ·{' '}
                        <span className="font-normal text-slate-600">{v.note || '—'}</span>
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        بارگذاری توسط {getUser(v.uploadedBy)?.fullName || '—'} ·{' '}
                        <span className="tabular-nums">{formatJalaliDateTime(v.uploadedAt)}</span> ·{' '}
                        <span className="tabular-nums">{formatBytesPersian(v.sizeBytes)}</span>
                      </div>
                    </div>
                    {canUpload && <details className="max-w-xs">
                      <summary className="cursor-pointer py-2 text-teal-800">{v.taskIds ? 'دسترسی محدود' : 'همهٔ اعضای داخلی'} · تغییر دسترسی نسخه</summary>
                      <form key={activeFile.id + ':' + v.version} className="space-y-2 rounded-lg border p-2" onSubmit={async event => {
                        event.preventDefault();
                        const fields = new FormData(event.currentTarget);
                        const result = await apiFetch('/api/files', {method:'POST', headers:{'Content-Type':'application/json'},
                          body:JSON.stringify({action:'scope_version',projectId,fileId:activeFile.id,version:v.version,
                            taskIds: fields.get('scope') === 'all' ? null : fields.getAll('taskIds')})});
                        if (!result.ok) {setError((await result.json()).error);return;}
                        await refresh(); showToast('دسترسی نسخه ذخیره شد.');
                      }}>
                        <select name="scope" aria-label="دامنهٔ نمایش نسخه" defaultValue={v.taskIds ? 'tasks':'all'} className="w-full rounded border p-2">
                          <option value="all">همهٔ اعضای داخلی</option><option value="tasks">مدیران اسناد، تأییدکنندگان و مجریان منتخب</option>
                        </select>
                        <p>در حالت محدود، فعالیت‌های مجاز را انتخاب کنید.</p>
                        {state.tasks.filter(t => t.projectId === projectId).map(t => <label key={t.id} className="block">
                          <input type="checkbox" name="taskIds" value={t.id} defaultChecked={v.taskIds?.includes(t.id)}/> {t.title}
                        </label>)}
                        <button className="rounded bg-teal-800 px-3 py-2 text-white">ذخیرهٔ دسترسی</button>
                      </form>
                    </details>}
                    <a
                      href={`/api/files/${activeFile.id}?version=${v.version}`}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 font-semibold hover:border-[#0E7C7B] hover:text-[#0E7C7B] w-fit"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>دانلود نسخه {toPersianDigits(v.version)}</span>
                    </a>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

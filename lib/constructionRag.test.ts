import test from 'node:test';
import { areas, areaForPath, usedIn } from './knowledgeRoutes';
import { selectedExcerpts,localPrompt,projectBook } from './knowledgeAi';
import type { Hit } from './knowledge';
import assert from 'node:assert/strict';
import {
  CONSTRUCTION_RAG_CORPUS,
  EXECUTION_WORK_PACKAGES,
  STANDARD_LIFECYCLE_PHASES,
  detectPhaseStage,
  filterDuplicateSuggestedTasks,
  getDeterministicRagBlueprints,
  getRecommendedExecutionWorkPackageIds,
  normalizePersianText,
  retrieveConstructionRagContext,
} from './constructionRag';

test('Construction RAG defines canonical Phase 0, 1, 2, and Execution stages with 10 site work packages', () => {
  assert.equal(STANDARD_LIFECYCLE_PHASES.length, 4);
  assert.deepEqual(
    STANDARD_LIFECYCLE_PHASES.map((p) => p.stageKey),
    ['phase_0', 'phase_1', 'phase_2', 'execution']
  );
  assert.equal(EXECUTION_WORK_PACKAGES.length, 10);
  const executionChunks = CONSTRUCTION_RAG_CORPUS.filter((c) => c.stage === 'execution');
  assert.equal(executionChunks.length, 10);
});

test('getRecommendedExecutionWorkPackageIds adapts site work packages to project type', () => {
  const villaWps = getRecommendedExecutionWorkPackageIds('ویلایی', 'ویلا دوبلکس با استخر و محوطه‌سازی');
  assert.ok(villaWps.includes('villa_pool_landscape'));
  assert.ok(!villaWps.includes('excavation_shoring'));

  const shedWps = getRecommendedExecutionWorkPackageIds('صنعتی', 'ساخت سوله کارخانه با کفسازی اپوکسی');
  assert.ok(shedWps.includes('industrial_steel_flooring'));
  assert.ok(!shedWps.includes('villa_pool_landscape'));

  const renoWps = getRecommendedExecutionWorkPackageIds('بازسازی', 'بازسازی داخلی دفتر اداری با کناف و کابینت');
  assert.ok(renoWps.includes('interior_renovation_fitout'));
  assert.ok(!renoWps.includes('foundation_structure'));
});

test('detectPhaseStage accurately classifies Persian and English phase titles across all 4 stages', () => {
  assert.equal(detectPhaseStage('فاز ۰ — مطالعات پایه و امکان‌سنجی'), 'phase_0');
  assert.equal(detectPhaseStage('فاز صفر: شناخت سایت'), 'phase_0');
  assert.equal(detectPhaseStage('فاز ۱: طراحی پایه و کانسپت'), 'phase_1');
  assert.equal(detectPhaseStage('فاز ۲ — نقشه‌های اجرایی و اسناد مناقصه'), 'phase_2');
  assert.equal(detectPhaseStage('اجرا و کارگاه — عملیات ساختمانی'), 'execution');
  assert.equal(detectPhaseStage('فاز ۳ — اسکلت و سفت‌کاری'), 'execution');
  assert.equal(detectPhaseStage('عنوان دلخواه', 'phase_1'), 'phase_1');
});

test('retrieveConstructionRagContext retrieves phase-specific standards and adapts to project scope', () => {
  const p0 = retrieveConstructionRagContext({
    projectTitle: 'برج مسکونی پارس',
    projectType: 'مسکونی',
    projectDescription: 'برج ۱۰ طبقه مسکونی با ۲ طبقه پارکینگ زیرزمین و نمای سنگ تراورتن',
    phaseTitle: 'فاز ۰ — مطالعات پایه',
  });
  assert.equal(p0.detectedStage, 'phase_0');
  assert.ok(p0.chunks.length >= 2);
  assert.ok(p0.standardRefs.some((r) => r.includes('ضابطه ۸۵۵')));
  assert.ok(p0.formattedPromptContext.includes('ژئوتکنیک'));

  const exec = retrieveConstructionRagContext({
    projectTitle: 'برج مسکونی پارس',
    projectType: 'مسکونی',
    projectDescription: 'برج ۱۰ طبقه مسکونی با گودبرداری عمیق، اسکلت بتنی، آسانسور و نمای سنگ',
    phaseTitle: 'اجرا و کارگاه',
  });
  assert.equal(exec.detectedStage, 'execution');
  assert.equal(exec.chunks.length, 7);
  assert.ok(exec.standardRefs.some((r) => r.includes('مبحث ۱۲')));
  assert.ok(exec.standardRefs.some((r) => r.includes('۲۸۰۰')));
  assert.ok(exec.formattedPromptContext.includes('سازه نگهبان'));
  assert.ok(exec.formattedPromptContext.includes('آسانسور'));

  // Filtering by selected work packages returns only requested site packages
  const filteredExec = retrieveConstructionRagContext({
    projectTitle: 'برج مسکونی پارس',
    projectType: 'مسکونی',
    projectDescription: 'اسکلت بتنی و گودبرداری',
    phaseTitle: 'اجرا و کارگاه',
    selectedWorkPackageIds: ['excavation_shoring', 'foundation_structure'],
  });
  assert.equal(filteredExec.chunks.length, 2);
  assert.deepEqual(
    filteredExec.chunks.map((c) => c.chunk.workPackageId),
    ['excavation_shoring', 'foundation_structure']
  );
});

test('normalizePersianText & filterDuplicateSuggestedTasks remove already existing tasks cleanly', () => {
  assert.equal(normalizePersianText('فاز ۰ — مطالعه‌ي سايت'), 'فاز 0 مطالعه ی سایت');
  const bp = getDeterministicRagBlueprints({
    projectTitle: 'مجتمع آفتاب',
    projectType: 'مسکونی',
    projectDescription: 'ساختمان مسکونی ۶ طبقه',
    phaseTitle: 'فاز ۰ — مطالعات پایه',
    existingTaskTitles: ['مطالعات اقلیمی سایت و تحلیل محیطی'],
  });
  assert.ok(bp.tasks.length >= 3);
  assert.ok(!bp.tasks.some((t) => t.title === 'مطالعات اقلیمی سایت و تحلیل محیطی'));

  const deduped = filterDuplicateSuggestedTasks(
    [{ title: 'اجرای فونداسیون' }, { title: 'اجراي فونداسيون' }, { title: 'اجرای اسکلت' }],
    []
  );
  assert.equal(deduped.length, 2);
});

test('all 15 public banks are mapped and nested project pages keep the right scope',()=>{
  for(let n=1;n<=15;n++)assert.ok(usedIn(n).length);
  for(const area of Object.values(areas))assert.ok(area.groups.every(g=>g>0&&g<=15));
  assert.equal(areaForPath('/projects/x/tasks/new'),'tasks');
  assert.equal(areaForPath('/projects/y/files/evidence'),'files');
  assert.equal(areaForPath('/projects/z/bim?tab=cost'),'bim');
  assert.equal(areaForPath('/teams/skills'),'team');
  assert.equal(areaForPath('/workspace/gantt'),'gantt');
  assert.equal(areaForPath('/projects/bim'),'projects');
  assert.equal(areaForPath('/projects/x/meetings/record'),'meetings');
  assert.equal(areaForPath('/projects/x/client'),'client');
  assert.equal(areaForPath('/__proto__'),'home');
});

test('project template follows the actual building when the category is broad',()=>{
  assert.equal(projectBook('ویلای شمال','مسکونی'),'villa');
  assert.equal(projectBook('ساختمان اداری','اداری و تجاری'),'office');
  assert.equal(projectBook('مدرسه','درمانی و آموزشی'),undefined);
  assert.equal(projectBook('نمونه','مسکونی'),'residential');
});

test('local answers only use known passages and reject unsupported model choices',()=>{
  const h:Hit={id:'a',title:'تحویل',text:'متن شاهد',source:'sample',group:14,kind:'guide'};
  const items=[h,{...h,id:'b',kind:'pending'},{...h,id:'c',method:'ocr'}];
  assert.deepEqual(selectedExcerpts(items,[0,1,1,2,3,7,-1,'1']),[h]);
  assert.deepEqual(selectedExcerpts(items,{answer:'ساختگی'}),[]);
  assert.deepEqual(selectedExcerpts(items,[]),[]);
  assert.equal(localPrompt('original',[]),'original');
  assert.ok(localPrompt('original',[h]).includes(h.text));
});

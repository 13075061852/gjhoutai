// @vitest-environment happy-dom
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
let app:any;
beforeEach(async()=>{
 vi.resetModules();localStorage.clear();
 document.body.innerHTML='<section class="business-page active"><div id="businessPageContent"></div></section>';
 const root=document.getElementById('businessPageContent')!;
 app={currentUser:{id:'lab',department:'测试部'},refs:{businessPageContent:root,placeholderPageSection:root.parentElement},constants:{NAV_PAGE_KEY:'active-page'},utils:{escapeHtml:(v:unknown)=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),readJson:(key:string,fallback:any)=>key==='gjh-office-records-v1'?[{id:'sample1',type:'sampling',project:'保留的送样项目',date:'2026-10-21',tableColumns:['编号','型号'],tableRows:[['1','320G6']]}]:key==='gjh-ash-records-v1'?[{id:'ash1',name:'灰份材料',date:'2026-10-21',rows:[{content:'25%'}]}]:fallback,writeJson:vi.fn()},permissions:{canCurrentUserEditPage:()=>true}};
 window.GJHApp=app;await import('./index');app.officeRecords.init();app.officeRecords.render('office-records');
});
afterEach(()=>{app.officeRecords.cleanup();vi.restoreAllMocks();});
it('renders sampling and ash records without initializing any retired module',async()=>{
 expect(document.body.textContent).toContain('保留的送样项目');
 (document.querySelector('[data-office-type="ash"]') as HTMLButtonElement).click();
 await new Promise(resolve=>setTimeout(resolve,240));
 expect(document.body.textContent).toContain('灰份材料');
 expect(app.businessPages).toBeUndefined();expect(document.querySelector('[data-order-new]')).toBeNull();
});
it('preserves the record editor and rebinds events without duplicate listeners',()=>{
 app.officeRecords.cleanup();app.officeRecords.init();
 (document.querySelector('[data-office-new]') as HTMLButtonElement).click();
 expect(document.querySelector('[data-office-modal]')).not.toBeNull();
 (document.querySelector('[data-office-cancel]') as HTMLButtonElement).click();
 expect(document.body.textContent).toContain('保留的送样项目');
});
it('does not allow read-only accounts to open mutation controls',()=>{
 app.permissions.canCurrentUserEditPage=()=>false;app.officeRecords.render('office-records');
 const button=document.querySelector('[data-office-new]') as HTMLButtonElement;
 expect(button.disabled).toBe(true);button.dispatchEvent(new MouseEvent('click',{bubbles:true}));
 expect(document.querySelector('[data-office-modal]')).toBeNull();expect(app.utils.writeJson).not.toHaveBeenCalled();
});

const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)!.click();
const input = (selector: string) => document.querySelector<HTMLInputElement>(selector)!;
const fill = (selector: string, value: string) => {
  input(selector).value = value;
  input(selector).dispatchEvent(new Event('input', { bubbles: true }));
};
const officeKey = 'gjh-office-records-v1';
const ashKey = 'gjh-ash-records-v1';

it('preserves a partially completed draft after validation and failed local writes', () => {
  click('[data-office-new]');
  fill('[data-office-field="project"]', '新送样项目');
  click('[data-office-save]');
  expect(app.utils.writeJson).not.toHaveBeenCalled();
  expect(document.querySelector('[data-office-modal] [role="alert"]')!.textContent).toContain('一行明细');
  expect(input('[data-office-field="project"]').value).toBe('新送样项目');
  fill('[data-office-table-cell="1"]', 'PA-66');
  app.utils.writeJson.mockReturnValue(false);
  click('[data-office-save]');
  expect(input('[data-office-table-cell="1"]').value).toBe('PA-66');
  expect(document.querySelector('[data-office-modal] [role="alert"]')!.textContent).toContain('保存失败');
  expect(document.querySelectorAll('.biz-office-record-card')).toHaveLength(1);
  app.utils.writeJson.mockReturnValue(true);
  click('[data-office-save]');
  const [key, records] = app.utils.writeJson.mock.lastCall;
  expect(key).toBe(officeKey);
  expect(records).toHaveLength(2);
  expect(records[0].project).toBe('新送样项目');
});

it('resets results after clearing a weight and preserves imported standalone readings', () => {
  click('[data-office-type="ash"]');
  expect(document.body.textContent).toContain('均值 25%');
  click('[data-ash-new]');
  fill('[data-ash-field="name"]', '试样');
  fill('[data-ash-row-field="cupWeight"]', '10.5');
  fill('[data-ash-row-field="materialWeight"]', '5');
  fill('[data-ash-row-field="residueWeight"]', '11.5');
  expect(input('[data-ash-row-field="content"]').value).toBe('20%');
  fill('[data-ash-row-field="residueWeight"]', '');
  expect(input('[data-ash-row-field="content"]').value).toBe('');
  expect(input('[data-ash-row-field="residueMaterialWeight"]').value).toBe('');
  click('[data-ash-save]');
  const [key, records] = app.utils.writeJson.mock.lastCall;
  expect(key).toBe(ashKey);
  expect(records[0].rows[0].content).toBe('');
  expect(records[1].rows[0].content).toBe('25%');
});

it('retains a draft during hydration and blocks overwriting a conflicting edit', () => {
  click('[data-office-edit]');
  fill('[data-office-field="project"]', '未完成的修改');
  app.officeRecords.refreshFromLocalStorage([officeKey]);
  expect(input('[data-office-field="project"]').value).toBe('未完成的修改');
  const originalRead = app.utils.readJson;
  app.utils.readJson = (key: string) => originalRead(key).map(record => ({ ...record, project: '云端修改' }));
  app.officeRecords.refreshFromLocalStorage([officeKey]);
  click('[data-office-save]');
  expect(app.utils.writeJson).not.toHaveBeenCalled();
  expect(input('[data-office-field="project"]').value).toBe('未完成的修改');
  expect(document.querySelector('[data-office-modal] [role="alert"]')!.textContent).toContain('已在其他位置变更');
});

it('displays sync failure, retries the latest saved data and clears warnings only for matching keys', () => {
  const emit = (type: string, key: string) => window.dispatchEvent(new CustomEvent(type, { detail: { key } }));
  const banner = document.querySelector<HTMLElement>('[data-office-sync]')!;
  emit('gjh:cloud-sync-error', officeKey);
  expect(banner.hidden).toBe(false);
  click('[data-office-retry]');
  expect(app.utils.writeJson).toHaveBeenCalledWith(officeKey, app.utils.readJson(officeKey));
  expect(input('[data-office-retry]').disabled).toBe(true);
  emit('gjh:cloud-sync-success', ashKey);
  expect(banner.hidden).toBe(false);
  emit('gjh:cloud-sync-success', officeKey);
  expect(banner.hidden).toBe(true);
});

it('activates the next category without a timer and retains the selected view', () => {
  click('[data-office-layout="list"]');
  const selected = document.querySelector('[aria-selected="true"]')!;
  selected.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  expect(document.activeElement?.getAttribute('data-office-type')).toBe('coloring');
  expect(document.querySelector('.biz-office-record-list.is-compact')).not.toBeNull();
  expect(document.querySelector('[data-office-layout="list"]')?.getAttribute('aria-pressed')).toBe('true');
  click('.biz-office-empty-list [data-office-new]');
  expect(document.getElementById('officeRecordModalTitle')?.textContent).toBe('新建配色记录');
});

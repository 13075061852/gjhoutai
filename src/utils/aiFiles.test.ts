// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { parseAiFile, renderAiFileCard } from './aiFiles';
import { renderAiMarkdown } from './aiMarkdown';
const file = { id:'12345678-1234-1234-1234-123456789abc',name:'分析.xlsx',url:'/gjhoutai/api/ai/files/12345678-1234-1234-1234-123456789abc',type:'application/octet-stream',size:1024 };
describe('AI file contracts',() => {
  it('accepts server artifact records and rejects unsafe history metadata',() => {
    expect(parseAiFile(file)).toEqual(file);
    for (const change of [{url:'javascript:alert(1)'},{url:'https://other.test'+file.url},{size:-1},{name:''},{id:'../../x'}]) expect(parseAiFile({...file,...change})).toBeNull();
  });
  it('escapes names, presents size and exposes separate accessible preview/download controls',() => {
    const root = document.createElement('div'); root.innerHTML = renderAiFileCard({...file,name:'<img src=x onerror=alert(1)>.xlsx'});
    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('1.0 KB');
    expect(root.querySelector('[data-ai-file-preview]')?.getAttribute('aria-label') || root.querySelector('.ai-file-card-name')?.textContent).toContain('<img');
    expect(root.querySelector('[data-ai-file-download]')?.getAttribute('download')).toContain('.xlsx');
    expect(renderAiFileCard({...file,url:'javascript:alert(1)'})).toBe('');
  });
  it('does not duplicate a generated file already displayed in the output shelf',() => {
    const html = renderAiMarkdown(`[分析.xlsx](${file.url})`,{managedFileUrls:[file.url]});
    expect(html).not.toContain('ai-file-card');
  });
});

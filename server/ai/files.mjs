/** Durable, account-scoped output files. No caller-supplied paths; never execute documents. */
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile, readFile, readdir, stat, rm } from 'node:fs/promises';
import path from 'node:path';
import { Type } from 'typebox';
import { config } from './config.mjs';
import { safeAttachmentName } from './attachments.mjs';
import { encodeDocument, OUTPUT_FORMATS } from './documents.mjs';
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export function createOutputStore(root) {
  const locks = new Map();
  const ownerDir = (userId) => {
    const owner = String(userId ?? '');
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(owner)) fail('文件账号无效', 403);
    return path.join(root, owner);
  };
  return {
    async save(userId, { name, format, content, template }, context = {}) {
      const dir = ownerDir(userId);
      // Quotas are checked under an account lock, including concurrent runs.
      const previous = locks.get(dir) || Promise.resolve();
      const task = previous.catch(() => {}).then(async () => {
        await mkdir(dir, { recursive: true, mode: 0o700 });
        const existing = (await readdir(dir)).filter(value => value.endsWith('.bin'));
        const sizes = await Promise.all(existing.map(value => stat(path.join(dir,value)).then(info => info.size)));
        if (existing.length >= 500 || sizes.reduce((a,b) => a+b,0) >= 200*1024*1024) fail('个人文件空间已满，请联系管理员', 413);
        const encoded = await encodeDocument({ format, content, template }, context);
        if (encoded.data.length > 8*1024*1024 || sizes.reduce((a,b) => a+b,0)+encoded.data.length > 200*1024*1024) fail('文件或个人文件空间超过上限', 413);
        const base = safeAttachmentName(name, '分析结果').replace(/\.[a-zA-Z0-9]{1,10}$/, '');
        const record = { id: randomUUID(), name: `${base}.${format}`, type: encoded.type, size: encoded.data.length, createdAt: Date.now() };
        const file = path.join(dir,record.id);
        try {
          await writeFile(file+'.bin', encoded.data, { mode: 0o600, flag: 'wx' });
          await writeFile(file+'.json', JSON.stringify(record), { mode: 0o600, flag: 'wx' });
        } catch (error) { await rm(file+'.bin', { force: true }); await rm(file+'.json', { force: true }); throw error; }
        return { ...record, url: `${config.appBasePath}/api/ai/files/${record.id}` };
      });
      locks.set(dir,task);
      try { return await task; } finally { if (locks.get(dir) === task) locks.delete(dir); }
    },
    async read(userId, id) {
      if (!UUID.test(String(id))) return null;
      const file = path.join(ownerDir(userId),id);
      try {
        const record = JSON.parse(await readFile(file+'.json','utf8'));
        const data = await readFile(file+'.bin');
        return { record, data };
      } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    },
  };
}
let store;
export const outputStore = () => store ??= createOutputStore(path.join(config.agentDir,'files'));
export const outputFileTools = (context = {}) => [{
  name: 'create_output_file', label: '生成文件',
  description: '生成真实可下载、可预览的文件并按当前账号持久保存。支持 txt/md/csv/json/html/svg/docx/xlsx/pptx/pdf。docx/pdf 内容为纯文字或 Markdown 标题；xlsx 内容为 JSON {"sheets":[{"name":"分析","rows":[["型号","数值"],["示例",123]]}]}；pptx 内容为 JSON {"slides":[{"title":"标题","body":["要点"]}]}。HTML 不允许脚本、远程资源或表单，预览会禁止执行。不要伪造二进制、base64 或文件地址。工具成功后界面自动展示文件卡片。产品/材料/样品分析报告使用内置 template="product-analysis"，PDF或Word，content按系统中的模板JSON结构组织，可按实际数据裁剪章节；支持嵌入本轮已读取的真实PNG/JPEG谱图，不复制参考样品的事实。',
  parameters: Type.Object({ name: Type.String({ maxLength: 160 }), template: Type.Optional(Type.Literal('product-analysis')), format: Type.Union(OUTPUT_FORMATS.map(value => Type.Literal(value))), content: Type.String({ minLength: 1, maxLength: 1024*1024 }) }, { additionalProperties: false }),
  execute: async (_id, params, signal) => {
    try {
      signal?.throwIfAborted();
      if (!context.user?.id) fail('未登录，不能生成文件',403);
      if ((context.generatedFiles || 0) >= 8) fail('本轮最多生成 8 个文件');
      context.generatedFiles = (context.generatedFiles || 0) + 1;
      const artifact = await outputStore().save(context.user.id, params, { images: context.reportImages || new Map() });
      return { content: [{ type: 'text', text: JSON.stringify({ file: artifact, message: '文件已生成；界面已提供预览和下载，不必重复文件链接。' }) }], details: { artifact } };
    } catch (error) { return { content: [{ type: 'text', text: `文件生成失败：${error.message}` }], isError: true }; }
  },
}];

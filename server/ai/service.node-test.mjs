/**
 * 网关集成测试：真起一个 HTTP 服务，验证鉴权、附件上传/回读与拒绝策略，
 * 顺便挡住「漏 import 导致运行时 ReferenceError」这类只靠 node --check 发现不了的错误。
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';

const TOKEN = 'test-session-token';
const PORT = 18790 + Math.floor(Math.random() * 40);
const BASE = `http://127.0.0.1:${PORT}/gjhoutai`;
let dir = '';
let server;
let provider;
let providerResponses = [];
const modelRequests = [];

const json = async (response) => ({ status: response.status, body: await response.json().catch(() => null) });

before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'gjh-ai-service-'));
  const db = new DatabaseSync(path.join(dir, 'gjhoutai.sqlite'));
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT, display_name TEXT, role TEXT, department TEXT, is_active INTEGER);
    CREATE TABLE sessions (user_id TEXT, token_hash TEXT, expires_at TEXT);
    CREATE TABLE property_data (id INTEGER PRIMARY KEY, data_json TEXT, source_file_name TEXT, updated_at TEXT);
    CREATE TABLE app_state (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE inspection_reports (id TEXT PRIMARY KEY, title TEXT, category TEXT, file_name TEXT, file_size INTEGER, notes TEXT, created_at TEXT);
  `);
  db.prepare('INSERT INTO property_data VALUES (1,?,?,?)').run(JSON.stringify({ sheets: { raw: {
    PA6: [{ 型号: 'PA-NOT-SELECTED', 批次: 'X001' }],
    PBT: [{ 型号: 'PBT-TEST', 批次: 'B002', '拉伸强度[MPa]': [120, 124, 122] }],
  } } }), 'sample.xlsx', '2026-01-10');
  db.prepare('INSERT INTO app_state VALUES (?,?)').run('gjh-ash-records-v1', JSON.stringify(JSON.stringify([
    { id: 'a1', name: '灰分试料', rows: [{ cupWeight: 7, materialWeight: 10, residueWeight: 9 }] },
  ])));
  db.prepare('INSERT INTO app_state VALUES (?,?)').run('gjh-spectrum-user-images-v2', JSON.stringify(
    ['d1','d2','d3','unselected'].map(id => ({ id, title: '读图测试-' + id, spectrumType: 'DSC', imageStored: true }))));
  db.prepare('INSERT INTO users VALUES (?,?,?,?,?,1)').run('u1', 'kingpolymer', '管理员', 'system_admin', '系统管理员');
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run('u1', createHash('sha256').update(TOKEN).digest('hex'), new Date(Date.now() + 3600_000).toISOString());
  db.prepare('INSERT INTO users VALUES (?,?,?,?,?,1)').run('u2', 'other', '其他用户', 'user', '测试');
  db.prepare('INSERT INTO sessions VALUES (?,?,?)').run('u2', createHash('sha256').update('other-token').digest('hex'), new Date(Date.now() + 3600_000).toISOString());
  db.close();

  provider = createServer((request, response) => {
    const body = [];
    request.on('data', chunk => body.push(chunk));
    request.on('end', () => {
      const { model, messages, tools } = JSON.parse(Buffer.concat(body).toString('utf8'));
      modelRequests.push({ model, messages, tools: (tools || []).map(tool => tool.function?.name) });
      const reply = providerResponses.shift() ?? 500;
      const status = typeof reply === 'string' ? 200 : reply;
      if (status !== 200) {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ error: { message: 'mock upstream error details' } }));
        return;
      }
      const chunk = { id: 'mock', object: 'chat.completion.chunk', created: 1, model };
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { content: typeof reply === 'string' ? reply : '回复正常' }, finish_reason: null }] })}\n\n`);
      response.write(`data: ${JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
      response.end('data: [DONE]\n\n');
    });
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');

  process.env.DATA_DIR = dir;
  process.env.AI_AGENT_DIR = path.join(dir, 'pi');
  process.env.AI_PORT = String(PORT);
  process.env.AI_HOST = '127.0.0.1';
  process.env.APP_BASE_PATH = '/gjhoutai';
  process.env.AI_PROVIDER_ID = 'deepseek';
  process.env.AI_MODEL = 'deepseek:deepseek-flash';
  process.env.AI_EXTRA_MODELS = 'deepseek-v4-pro';
  process.env.AI_BASE_URL = `http://127.0.0.1:${provider.address().port}/v1`;
  process.env.AI_API_KEY = 'test-key';
  process.env.CORS_ORIGINS = 'http://127.0.0.1:5001';
  ({ server } = await import('./service.mjs'));
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`${BASE}/api/ai/health`);
      if (response.ok) return;
    } catch { /* 还没起来 */ }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('AI 服务未在预期时间内启动');
});

after(async () => {
  await new Promise((resolve) => { server?.close(resolve); server?.closeAllConnections(); });
  await new Promise((resolve) => { provider.close(resolve); provider.closeAllConnections(); });
  const { closeHistoryStore } = await import('./history.mjs');
  closeHistoryStore();
  const { closeDataConnection } = await import('./data.mjs');
  closeDataConnection();
  await new Promise((resolve) => setTimeout(resolve, 100));
  await rm(dir, { recursive: true, force: true, maxRetries: 5 }).catch(() => {});
});

test('health 公开可读，其它接口必须登录', async () => {
  const health = await json(await fetch(`${BASE}/api/ai/health`));
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  assert.equal(health.body.capabilities.materialContext, 1);
  const anonymous = await json(await fetch(`${BASE}/api/ai/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: 'hi' }),
  }));
  assert.equal(anonymous.status, 401);
});

test('云端历史要求登录、校验来源与账号，并按账户隔离、支持读取和删除', async () => {
  const endpoint = `${BASE}/api/ai/history`;
  const headers = { cookie: `gjh_session=${TOKEN}`, origin: 'http://127.0.0.1:5001', 'content-type': 'application/json' };
  const session = { id: 'test-thread', title: '跨设备记录', updatedAt: Date.now(), turns: [{ role: 'user', text: '私密问题' }] };
  assert.equal((await fetch(`${endpoint}?ownerId=u1`)).status, 401);
  assert.equal((await fetch(endpoint, { method: 'POST', headers: { cookie: headers.cookie, 'content-type': 'application/json' }, body: JSON.stringify({ ownerId: 'u1', sessions: [session] }) })).status, 403);
  assert.equal((await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ ownerId: 'u2', sessions: [session] }) })).status, 403);
  assert.equal((await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ ownerId: 'u1', sessions: [session] }) })).status, 200);
  const history = await json(await fetch(`${endpoint}?ownerId=u1`, { headers }));
  assert.equal(history.body.sessions[0].title, '跨设备记录');
  assert.equal((await fetch(`${endpoint}?ownerId=u2`, { headers })).status, 403);
  const other = await json(await fetch(`${endpoint}?ownerId=u2`, { headers: { cookie: 'gjh_session=other-token' } }));
  assert.deepEqual(other.body.sessions, []);
  assert.equal((await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify({ ownerId: 'u1', sessions: [], deletedIds: [session.id] }) })).status, 200);
  assert.deepEqual((await json(await fetch(`${endpoint}?ownerId=u1`, { headers }))).body.sessions, []);
});

test('跨域上传预检放行文件名请求头，同时保持来源白名单与凭据限制', async () => {
  const origin = 'http://127.0.0.1:5001';
  const headers = {
    origin,
    'access-control-request-method': 'POST',
    'access-control-request-headers': 'content-type,x-file-name',
  };
  const response = await fetch(`${BASE}/api/ai/uploads`, { method: 'OPTIONS', headers });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
  const allowed = response.headers.get('access-control-allow-headers').toLowerCase().split(',').map((value) => value.trim());
  for (const header of ['content-type', 'x-file-name']) assert.ok(allowed.includes(header));
  assert.equal(response.headers.get('vary'), 'Origin');
  const rejected = await fetch(`${BASE}/api/ai/uploads`, {
    method: 'OPTIONS', headers: { ...headers, origin: 'https://untrusted.example' },
  });
  assert.equal(rejected.status, 403);
  assert.equal(rejected.headers.get('access-control-allow-origin'), null);
  const anonymous = await fetch(`${BASE}/api/ai/uploads`, {
    method: 'POST', headers: { origin, 'content-type': 'image/png', 'x-file-name': 'test.png' }, body: Buffer.from([1]),
  });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.headers.get('access-control-allow-origin'), origin);
});

test('active HTML attachments are downloaded with sandbox/no-sniff instead of executing on the application origin', async () => {
  const uploaded = await json(await fetch(`${BASE}/api/ai/uploads`, {
    method:'POST',headers:{cookie:`gjh_session=${TOKEN}`,origin:'http://127.0.0.1:5001','content-type':'text/html','x-file-name':'unsafe.html'},body:'<script>fetch("/api/auth/me")</script>',
  }));
  assert.equal(uploaded.status,201);
  const response = await fetch(`${BASE}/api/ai/uploads/${uploaded.body.attachment.id}`,{headers:{cookie:`gjh_session=${TOKEN}`}});
  assert.equal(response.status,200);
  assert.match(response.headers.get('content-disposition'),/^attachment;/);
  assert.match(response.headers.get('content-security-policy'),/sandbox/);
  assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  assert.equal(response.headers.get('cache-control'),'private, no-store');
});

test('output files require login, survive store recreation and always use safe download headers', async () => {
  const { outputStore } = await import('./files.mjs');
  const file = await outputStore().save('u1', { name: '内容.html', format: 'html', content: '<script>fetch("/api/auth/me")</script><h1>报告</h1>' });
  const endpoint = `${BASE}/api/ai/files/${file.id}`;
  assert.equal((await fetch(endpoint)).status, 401);
  assert.equal((await fetch(endpoint, { headers: { cookie: 'gjh_session=other-token' } })).status, 404);
  const response = await fetch(endpoint, { headers: { cookie: `gjh_session=${TOKEN}` } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition'), /^attachment;/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.match(response.headers.get('content-security-policy'), /sandbox/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.match(await response.text(), /<h1>报告<\/h1>/);
});

test('上传图片与文本附件后可回读，并按归属隔离', async () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4]);
  const uploaded = await json(await fetch(`${BASE}/api/ai/uploads`, {
    method: 'POST',
    headers: {
      cookie: `gjh_session=${TOKEN}`,
      'content-type': 'image/png',
      'x-file-name': encodeURIComponent('图谱 图.png'),
      'content-length': String(png.length),
      origin: 'http://127.0.0.1:5001',
    },
    body: png,
  }));
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.body.attachment.name, '图谱 图.png');
  assert.equal(uploaded.body.attachment.kind, 'image');
  assert.equal(uploaded.body.attachment.url, `/gjhoutai/api/ai/uploads/${uploaded.body.attachment.id}`);

  const fetched = await fetch(`${BASE}/api/ai/uploads/${uploaded.body.attachment.id}`, {
    headers: { cookie: `gjh_session=${TOKEN}` },
  });
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await fetched.arrayBuffer()), png);

  const anonymous = await fetch(`${BASE}/api/ai/uploads/${uploaded.body.attachment.id}`);
  assert.equal(anonymous.status, 401);
  const unknown = await fetch(`${BASE}/api/ai/uploads/00000000-0000-0000-0000-000000000000`, {
    headers: { cookie: `gjh_session=${TOKEN}` },
  });
  assert.equal(unknown.status, 404);
});

test('文本附件按扩展名识别类型，空附件被拒绝', async () => {
  const csv = Buffer.from('型号,批号\n320G6-B1S,A604201\n', 'utf8');
  const uploaded = await json(await fetch(`${BASE}/api/ai/uploads`, {
    method: 'POST',
    headers: {
      cookie: `gjh_session=${TOKEN}`,
      'content-type': 'application/octet-stream',
      'x-file-name': encodeURIComponent('data.csv'),
      'content-length': String(csv.length),
    },
    body: csv,
  }));
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.body.attachment.kind, 'text');
  assert.equal(uploaded.body.attachment.type, 'text/csv; charset=utf-8');

  const empty = await json(await fetch(`${BASE}/api/ai/uploads`, {
    method: 'POST',
    headers: {
      cookie: `gjh_session=${TOKEN}`,
      'content-type': 'image/png',
      'x-file-name': 'empty.png',
      'content-length': '0',
    },
    body: Buffer.alloc(0),
  }));
  assert.equal(empty.status, 400);
  assert.match(String(empty.body.error), /附件/);
});

test('超过单文件上限的上传被拒绝', async () => {
  const big = Buffer.alloc(9 * 1024 * 1024, 1);
  const response = await fetch(`${BASE}/api/ai/uploads`, {
    method: 'POST',
    headers: {
      cookie: `gjh_session=${TOKEN}`,
      'content-type': 'application/pdf',
      'x-file-name': 'big.pdf',
      'content-length': String(big.length),
    },
    body: big,
  });
  assert.equal(response.status, 400);
  assert.match(String((await response.json()).error), /8 MB/);
});

test('运行请求会校验附件归属，未上传的附件 id 被拒绝', async () => {
  const response = await json(await fetch(`${BASE}/api/ai/runs`, {
    method: 'POST',
    headers: { cookie: `gjh_session=${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: 'hi', attachments: [{ id: '11111111-2222-3333-4444-555555555555' }] }),
  }));
  assert.equal(response.status, 400);
  assert.match(String(response.body.error), /附件不存在|过期/);
});

test('模型调用失败通过事件流报告，重试成功仍返回完整回复', { timeout: 30_000 }, async () => {
  const headers = { cookie: `gjh_session=${TOKEN}`, 'content-type': 'application/json' };
  const runPrompt = async (prompt) => {
    const started = await json(await fetch(`${BASE}/api/ai/runs`, {
      method: 'POST', headers, body: JSON.stringify({ prompt, threadId: 'model-outcomes' }),
    }));
    assert.equal(started.status, 202);
    const response = await fetch(`${BASE}/api/ai/runs/${started.body.run.id}/events`, { headers });
    assert.equal(response.status, 200);
    return (await response.text()).split('\n')
      .filter((line) => line.startsWith('data: '))
      .map((line) => JSON.parse(line.slice(6)));
  };

  providerResponses = [401];
  const failed = await runPrompt('模拟调用失败');
  assert.equal(failed.at(-1).type, 'done');
  assert.equal(failed.at(-1).status, 'failed');
  assert.match(failed.at(-1).error, /模型调用失败/);
  assert.ok(!JSON.stringify(failed).includes('mock upstream error details'));

  providerResponses = [402];
  const insufficientBalance = await runPrompt('模拟模型服务余额不足');
  assert.equal(insufficientBalance.at(-1).status, 'failed');
  assert.match(insufficientBalance.at(-1).error, /账户余额不足/);

  providerResponses = [429, 200];
  const recovered = await runPrompt('模拟重试恢复');
  assert.ok(recovered.some((event) => event.type === 'status' && event.status === 'retrying'));
  assert.equal(recovered.filter((event) => event.type === 'text').map((event) => event.delta).join(''), '回复正常');
  assert.equal(recovered.at(-1).type, 'done');
  assert.equal(recovered.at(-1).status, 'completed');
});

test('同会话切换模型后使用新模型并保留上下文，未配置的模型不能调用', { timeout: 30_000 }, async () => {
  const health = await json(await fetch(BASE + '/api/ai/health'));
  assert.deepEqual(health.body.model.options.map(option => option.id), ['deepseek-flash', 'deepseek-v4-pro']);
  const headers = { cookie: `gjh_session=${TOKEN}`, 'content-type': 'application/json' };
  const start = (prompt, modelId) => fetch(BASE + '/api/ai/runs', {
    method: 'POST', headers, body: JSON.stringify({ prompt, threadId: 'model-switch', modelId }),
  });
  const firstRequest = modelRequests.length;
  assert.equal((await start('非法模型', 'other-model')).status, 400);
  providerResponses = [200, 200, 200];
  for (const [prompt, modelId] of [['记住上下文标记', undefined], ['使用第二个模型', 'deepseek-v4-pro'], ['切回默认模型', undefined]]) {
    const started = await json(await start(prompt, modelId));
    assert.equal(started.status, 202);
    const events = await fetch(`${BASE}/api/ai/runs/${started.body.run.id}/events`, { headers }).then(response => response.text());
    assert.match(events, /"type":"done","status":"completed"/);
  }
  assert.deepEqual(modelRequests.slice(firstRequest).map(request => request.model), ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-flash']);
  assert.match(JSON.stringify(modelRequests[firstRequest + 1].messages), /记住上下文标记/);
});

test('冷启动历史会话自动注入云端历史摘要，关闭联网搜索时不暴露 web_search 工具', { timeout: 30_000 }, async () => {
  const headers = { cookie: `gjh_session=${TOKEN}`, origin: 'http://127.0.0.1:5001', 'content-type': 'application/json' };
  const threadId = 'cold-hydrated-thread';
  const saved = {
    id: threadId,
    title: '历史延续测试',
    updatedAt: Date.now(),
    turns: [
      { role: 'user', text: '上次我们查了 320G6-N11 的灰份是 29.8%' },
      { role: 'assistant', text: '已记录 320G6-N11 灰份 29.8% 的测试结论。' },
    ],
  };
  assert.equal((await fetch(`${BASE}/api/ai/history`, {
    method: 'POST', headers, body: JSON.stringify({ ownerId: 'u1', sessions: [saved] }),
  })).status, 200);

  const reqStart = modelRequests.length;
  providerResponses = [200];
  const started = await json(await fetch(`${BASE}/api/ai/runs`, {
    method: 'POST', headers, body: JSON.stringify({ prompt: '继续对比它的拉伸强度', threadId, webSearch: false }),
  }));
  assert.equal(started.status, 202);
  const events = await fetch(`${BASE}/api/ai/runs/${started.body.run.id}/events`, { headers }).then(response => response.text());
  assert.match(events, /"type":"done","status":"completed"/);
  const sent = JSON.stringify(modelRequests[reqStart].messages);
  assert.match(sent, /320G6-N11/);
  assert.match(sent, /继续对比它的拉伸强度/);
});

test('选图报告通过真实网关传入指定图像及判读规则，禁止检索换图，所有读取失败时不请求模型', { timeout: 30000 }, async t => {
  const before = modelRequests.length;
  const requests = [];
  const original = globalThis.fetch;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMwjFsLRwzIHAB8mgnhhdoqtQAAAABJRU5ErkJggg==', 'base64');
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (!String(url).startsWith('http://127.0.0.1:8788/')) return original(url, opts);
    requests.push([String(url), opts.headers.cookie]);
    return String(url).includes('/d1?') ? new Response(null, { status: 403 }) : new Response(png, { headers: { 'content-type': 'image/png' } });
  });
  const headers = { cookie: 'gjh_session=' + TOKEN, 'content-type': 'application/json' };
  const run = async (ids, threadId, modelId, spectrumReport = false) => {
    const materialContext = { kind: 'spectrum', items: ids.map(id => ({ id, title: '客户端伪峰' })) };
    const start = await json(await fetch(BASE + '/api/ai/runs', {
      method: 'POST', headers, body: JSON.stringify({ threadId, modelId, prompt: '材料组成与含量分析报告', materialContext, spectrumReport }),
    }));
    if (start.status !== 202) return start.status;
    return fetch(BASE + '/api/ai/runs/' + start.body.run.id + '/events', { headers }).then(res => res.text());
  };
  assert.equal(await run(['d1'], 'img-none', 'deepseek-v4-pro'), 400);
  assert.equal(requests.length, 0);
  assert.match(await run(['d1'], 'img-denied'), /未提交模型/);
  assert.equal(modelRequests.length, before);
  requests.length = 0;
  providerResponses = [200];
  const ids = ['d3','d1','d2'];
  const events = await run(ids, 'img-scope');
  assert.match(events, /实际读取 2 张原图/);
  assert.match(events, /"status":"completed"/);
  assert.doesNotMatch(events, /iVBOR|test-session-token/);
  assert.deepEqual(requests, ids.map(id => ['http://127.0.0.1:8788/api/blob/spectrum/' + id + '?format=original', headers.cookie]));
  const request = modelRequests[before];
  assert.deepEqual(request.tools.slice().sort(), ['calculate_polymer_metrics','create_output_file']);
  const parts = request.messages.findLast(item => item.role === 'user').content;
  assert.equal(parts.filter(p => p.type === 'image_url').length, 2);
  const prompt = parts.find(p => p.type === 'text').text;
  assert.match(prompt, /读图测试-d3.*读图测试-d1.*读图测试-d2/);
  assert.match(prompt, /不同批次或对应不清时逐样/);
  assert.match(prompt, /kind="composition"/);
  assert.doesNotMatch(prompt, /读图测试-unselected|客户端伪峰|test-session-token/);
  const inline = '选图 1 的 DSC 只有熔融峰示例，无法据此确认配比。请提供独立的测量依据。\n|样品|组分|含量 wt%|\n|---|---|---|\n|A|未知|无法定量|';
  providerResponses = [inline, inline];
  const ordinary = await run(['d2'], 'img-inline');
  assert.doesNotMatch(ordinary, /"name":"create_output_file"/);
  const fallback = await run(['d2'], 'img-inline-pdf', undefined, true);
  const steps = fallback.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
  const files = steps.filter(item => item.type === 'tool_end' && item.name === 'create_output_file');
  assert.equal(files.length, 1);
  assert.equal(modelRequests.length, before + 3);
  const { reportFont } = await import('./report-renderer.mjs');
  if (reportFont()) {
    assert.ok(files[0].artifact, files[0].result);
    assert.equal(files[0].artifact.type, 'application/pdf');
    const pdf = await fetch(BASE + '/api/ai/files/' + files[0].artifact.id, { headers });
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(), '%PDF-');
  } else {
    assert.equal(files[0].isError, true);
    assert.match(files[0].result, /中文字体/);
  }
  assert.equal(steps.at(-1).status, 'completed');
});

test('所选记录使用服务端原始数据，模型不接收伪造读数、登录凭据或写入和搜索工具', { timeout: 30000 }, async () => {
  const headers = { cookie: 'gjh_session=' + TOKEN, 'content-type': 'application/json' };
  const send = async (materialContext, threadId = 'selected-test') => json(await fetch(BASE + '/api/ai/runs', {
    method: 'POST', headers, body: JSON.stringify({ prompt: '核验所选记录', threadId, webSearch: true, materialContext }),
  }));
  const events = async request => {
    assert.equal(request.status, 202, JSON.stringify(request.body));
    const response = await fetch(BASE + '/api/ai/runs/' + request.body.run.id + '/events', { headers });
    return (await response.text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)));
  };
  const ref = { sheet: 'PBT', index: 0, model: 'PBT-TEST', batch: 'B002', title: '客户伪造名称', '拉伸强度[MPa]': 92346 };
  const before = modelRequests.length;
  assert.equal((await send({ kind: 'property', items: [] })).status, 400);
  assert.equal((await send({ kind: 'report', items: [{ id: '../outside' }] })).status, 400);
  const stale = await events(await send({ kind: 'property', items: [{ ...ref, batch: 'X001' }] }));
  assert.equal(stale.at(-1).status, 'failed');
  assert.match(stale.at(-1).error, /重新勾选/);
  assert.equal(modelRequests.length, before);
  providerResponses = [200, 200, 200];
  const steps = await events(await send({ kind: 'property', items: [ref] }));
  assert.equal(steps.at(-1).status, 'completed', JSON.stringify(steps));
  const step = steps.find(item => item.type === 'tool_end' && item.name === 'analyze_material_properties');
  assert.match(step.result, /1 条原始物性/);
  assert.doesNotMatch(JSON.stringify(steps), /120,124/);
  const request = modelRequests[before];
  const messages = request.messages.map(item => JSON.stringify(item.content)).join('\n');
  assert.match(messages, /120,124,122/);
  assert.match(messages, /B002/);
  assert.doesNotMatch(messages, /PA-NOT-SELECTED|92346|客户伪造名称|test-session-token/);
  assert.ok(request.tools.includes('calculate_polymer_metrics'));
  assert.ok(request.tools.includes('read_inspection_report'));
  assert.deepEqual(request.tools.filter(name => /web_search|url_context|project|business_change|prepare_|write|delete/i.test(name)), []);
  assert.equal((await send(undefined)).status, 409);
  assert.equal((await send({ kind: 'ash', items: [{ id: 'a1' }] })).status, 409);
  const { historyStore } = await import('./history.mjs');
  historyStore().save('u1', { sessions: [{ id: 'restored-linked', updatedAt: Date.now(), title: '关联资料',
    materialContext: { kind: 'property', items: [ref] }, turns: [{ role: 'user', text: '复核' }] }] });
  assert.equal((await send(undefined, 'restored-linked')).status, 409);
  assert.equal(modelRequests.length, before + 1);
  const ash = await events(await send({ kind: 'ash', items: [{ id: 'a1' }] }, 'selected-ash'));
  assert.equal(ash.at(-1).status, 'completed', JSON.stringify(ash));
  assert.match(JSON.stringify(modelRequests[before + 1].messages), /ashPercent.{1,6}20/);
  const plain = await events(await send(undefined, 'ordinary-thread'));
  assert.equal(plain.at(-1).status, 'completed');
  assert.ok(modelRequests[before + 2].tools.includes('web_search'));
});

test('上传 XLSX 和 PDF 后向模型提供实际单元格与页码，事件只发送覆盖摘要', { timeout: 30000 }, async () => {
  const { default: ExcelJS } = await import('exceljs');
  const { default: PDF } = await import('pdfkit');
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('物性表').addRow(['CELL-PROOF-VALUE', 181.25]);
  const bytes = await new Promise((resolve, reject) => {
    const doc = new PDF();
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.text('PDF-PROOF-VALUE');
    doc.end();
  });
  const headers = { cookie: 'gjh_session=' + TOKEN, origin: 'http://127.0.0.1:5001' };
  const upload = async (name, body) => {
    const response = await json(await fetch(BASE + '/api/ai/uploads', {
      method: 'POST', headers: { ...headers, 'content-type': 'application/octet-stream', 'x-file-name': encodeURIComponent(name) }, body,
    }));
    assert.equal(response.status, 201);
    return { id: response.body.attachment.id };
  };
  const attachments = [await upload('实测.xlsx', await workbook.xlsx.writeBuffer()), await upload('技术资料.pdf', bytes),
    await upload('损坏.docx', Buffer.from('invalid'))];
  const n = modelRequests.length;
  providerResponses = [200];
  const started = await json(await fetch(BASE + '/api/ai/runs', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt: '请核对', threadId: 'material-docs', webSearch: false, attachments }),
  }));
  assert.equal(started.status, 202);
  const events = await fetch(BASE + '/api/ai/runs/' + started.body.run.id + '/events', { headers }).then(r => r.text());
  const details = await json(await fetch(BASE + '/api/ai/runs/' + started.body.run.id, { headers }));
  assert.doesNotMatch(JSON.stringify([started.body, details.body]) + events, /gjh-ai-service-|"path":|test-session-token/);
  assert.equal(started.body.run.attachments[0].url, '/gjhoutai/api/ai/uploads/' + attachments[0].id);
  assert.match(events, /实测.xlsx，已提取 1 行数据/);
  assert.match(events, /技术资料.pdf，共 1 页，提取 1 页文字/);
  assert.match(events, /损坏.docx 未能提取正文/);
  assert.doesNotMatch(events, /CELL-PROOF-VALUE|PDF-PROOF-VALUE/);
  const content = JSON.stringify(modelRequests[n].messages);
  assert.match(content, /CELL-PROOF-VALUE/);
  assert.match(content, /B1.{1,12}181.25/);
  assert.match(content, /PDF-PROOF-VALUE/);
  assert.match(content, /服务器无法解析其内容/);
  assert.doesNotMatch(content, /test-session-token|gjh-ai-service-/);
});

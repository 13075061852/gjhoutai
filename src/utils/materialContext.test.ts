import { expect, it } from 'vitest';
import { CONSULTATIONS, buildConsultation, sourceCard } from './materialGuide';
import { MATERIAL_SOURCES, materialTitle, parseMaterialContext, materialRequest, type MaterialContext } from './materialContext';

const source: MaterialContext = { kind: 'property', items: [{ sheet: '成品 <表>', index: 0, model: 'PA6', batch: 'B1' }], fields: ['熔指', '熔指'] };

it('只保留关联定位信息，不把显示名、地址或客户端原始值用作服务端证据', () => {
  const dirty = { ...source, items: [{ ...source.items[0], title: '客户 A', values: [999], url: '/x' }] };
  expect(materialRequest(dirty)).toEqual({ ...source, fields: ['熔指'] });
  expect(materialTitle(source)).toContain('PA6 / B1');
  expect(sourceCard(source)).toContain('成品 &lt;表&gt;');
  expect(sourceCard({ kind: 'ash', items: [{ id: 'x', title: '<img src=x>' }] })).not.toContain('<img');
});

it('来源数量与定位限制一致，未知页面、越界或重复来源不能发送', () => {
  for (const value of [undefined, { kind: 'constructor', items: [{ id: 'x' }] }, { ...source, items: [] },
    { ...source, items: [source.items[0], source.items[0]] }, { ...source, items: [{ ...source.items[0], index: -1 }] },
    { kind: 'spectrum', items: ['a','b','c','d'].map(id => ({ id })) }, { kind: 'report', items: [{ id: '/path' }] },
    { kind: 'ash', items: [{ id: 'x' }, { id: 'y' }] }, { kind: 'office', items: [{ id: 'x' }], fields: ['a'] }]) {
    expect(parseMaterialContext(value)).toBeUndefined();
  }
  expect(() => materialRequest({ kind: 'office', items: [] })).toThrow('失效');
  for (const kind of ['spectrum','report','office','ash'] as const) {
    const items = Array.from({ length: MATERIAL_SOURCES[kind].max }, (_, index) => ({ id: 'A-' + index }));
    expect(parseMaterialContext({ kind, items })).toEqual({ kind, items });
  }
});

it('十种提问场景保留用户数据与零值，没有填写的条件不使用示例代填', () => {
  expect(new Set(CONSULTATIONS.flat().map(item => item.title))).toHaveLength(10);
  for (const guide of CONSULTATIONS.flat()) {
    const q = buildConsultation(guide, ['0', '  ', '客户实测数据']);
    expect(q).toContain(guide.inputs[0][0] + '　0');
    expect(q).not.toContain(guide.inputs[1][0] + '　');
    expect(q).not.toContain(guide.inputs[0][1]);
    expect(buildConsultation(guide, [])).toBe(guide.question);
  }
});

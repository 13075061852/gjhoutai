// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mountConfigSections } from './config-sections';

let form: HTMLFormElement;
beforeEach(() => {
  document.body.innerHTML = `<form>
    <article class="config-module config-module-ai"><input id="key" value="test-secret" /></article>
    <article id="apimartConfigModule" class="config-module config-module-apimart"></article>
    <article class="config-module config-module-assistant"></article>
    <div class="config-actions-panel"><button type="submit">保存</button><div id="configStatus"></div></div>
  </form>`;
  form = document.querySelector('form')!;
});

describe('configuration workspace sections', () => {
  it('shows all three configuration modules together on a single page with shared save controls', () => {
    mountConfigSections(form);
    expect(form.querySelector('.config-section-nav')).toBeNull();
    expect(form.querySelectorAll('[role="tab"]')).toHaveLength(0);
    expect(form.querySelectorAll('.config-module')).toHaveLength(3);
    expect(form.querySelectorAll('.config-module[hidden]')).toHaveLength(0);
    expect(form.dataset.configLayout).toBe('single');
    expect(form.querySelector('#config-panel-models')).not.toBeNull();
    expect(form.querySelector('#apimartConfigModule')).not.toBeNull();
    expect(form.querySelector('#config-panel-assistant')).not.toBeNull();
    expect(form.querySelector('#configStatus')?.getAttribute('aria-live')).toBe('polite');
    expect(form.querySelectorAll('.config-actions-panel')).toHaveLength(1);
  });

  it('keeps existing values and event handlers when mounted, without submitting', () => {
    const input = form.querySelector<HTMLInputElement>('#key')!;
    const onChange = vi.fn();
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    input.addEventListener('change', onChange);
    form.addEventListener('submit', onSubmit);
    mountConfigSections(form);
    expect(form.querySelector('#key')).toBe(input);
    expect(input.value).toBe('test-secret');
    input.dispatchEvent(new Event('change'));
    expect(onChange).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('orders models, media, and assistant modules inside the content panel before actions', () => {
    mountConfigSections(form);
    const content = form.querySelector('.config-content-panel')!;
    const order = Array.from(content.querySelectorAll('.config-module')).map((el) => el.id);
    expect(order).toEqual(['config-panel-models', 'apimartConfigModule', 'config-panel-assistant']);
    expect(form.firstElementChild).toBe(content);
    expect(form.lastElementChild?.classList.contains('config-actions-panel')).toBe(true);
  });

  it('does not duplicate modules or wrapper when mounted twice', () => {
    mountConfigSections(form);
    mountConfigSections(form);
    expect(form.querySelectorAll('.config-content-panel')).toHaveLength(1);
    expect(form.querySelectorAll('.config-module')).toHaveLength(3);
    expect(form.querySelectorAll('#key')).toHaveLength(1);
  });
});

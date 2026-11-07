import { describe, expect, it } from 'vitest';
// @ts-expect-error Tests run in Node; browser app omits @types/node.
import { readFileSync, statSync } from 'node:fs';
const css = readFileSync(new URL('./pages/auth-home.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('illustrated login homepage', () => {
  it('loads a local, compact hero with accessible dimensions and caption', () => {
    expect(app).toContain("asset('images/polymer-lab-hero.webp')");
    expect(app).toContain('alt="实验室中的半透明聚合物粒子与玻璃器皿"');
    expect(app).toContain('width="1400" height="933" fetchPriority="high"');
    expect(app).toContain('<figcaption>');
    expect(statSync(new URL('../../public/images/polymer-lab-hero.webp', import.meta.url)).size).toBeLessThan(100_000);
  });
  it('scopes the new layout to login without changing other account screens', () => {
    expect(app).toContain('auth-shell auth-shell--login');
    expect(app).toContain('visual = false');
    expect(css).toContain('html .auth-shell--login .auth-brand');
    expect(app).toContain('authClient.login(username.trim(), password)');
    expect(app).toContain('event.nativeEvent.isComposing');
  });
  it('keeps mobile artwork from being cropped by a short viewport or keyboard', () => {
    expect(css).toContain('display: flex; flex-direction: column;');
    expect(css).toContain('display: block; flex: 0 0 auto; overflow: visible;');
    expect(css).toContain('.auth-panel { flex: 1 0 auto;');
    expect(css).toContain('max(28px, env(safe-area-inset-bottom))');
    expect(css).toContain('.auth-field__control input { font-size: 16px; }');
    expect(css).not.toContain('!important');
  });
});

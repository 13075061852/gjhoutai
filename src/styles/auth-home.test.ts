import { describe, expect, it } from 'vitest';
// @ts-expect-error Tests run in Node; browser app omits @types/node.
import { readFileSync, statSync } from 'node:fs';
const css = readFileSync(new URL('./pages/auth-home.css', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

describe('illustrated login homepage', () => {
  it('uses a compressed decorative image with fixed dimensions and a real heading', () => {
    expect(app).toContain("asset('images/polymer-wave.webp')");
    expect(app).toMatch(/className="auth-material"[^>]*alt=""[^>]*width="1254" height="1254"/);
    expect(app).toContain('<h1>{headline}</h1>');
    expect(statSync(new URL('../../public/images/polymer-wave.webp', import.meta.url)).size).toBeLessThan(200_000);
  });
  it('retains login recovery and composition-safe keyboard submission', () => {
    expect(app).toContain('auth-shell auth-shell--login');
    expect(app).toContain('aria-controls="password-help"');
    expect(css).toContain('html .auth-shell:not(.auth-shell--error)');
    expect(app).toContain('authClient.login(username.trim(), password)');
    expect(app).toContain('event.nativeEvent.isComposing');
  });
  it('keeps mobile artwork from being cropped by a short viewport or keyboard', () => {
    expect(css).toContain('display: flex; flex-direction: column;');
    expect(css).toContain('flex: none; min-height: 0; border-radius: 18px;');
    expect(css).toContain('.auth-panel { flex: 1 0 auto;');
    expect(css).toContain('max(28px, env(safe-area-inset-bottom))');
    expect(css).toContain('.auth-field__control input { font-size: 16px; }');
    expect(css).not.toContain('!important');
  });
});

// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountAccountMenu } from './mountAccountMenu';
import { workspaceSidebarMarkup, workspaceTopbarMarkup } from '../../legacy/shell/workspace-markup';
import { authClient } from '../../services/auth';

vi.mock('../../services/auth', () => ({ authClient: { logout: vi.fn() } }));
let events: AbortController;
let menu: ReturnType<typeof mountAccountMenu>;
let toggle: HTMLButtonElement;
const onLoggedOut = vi.fn();
beforeEach(() => {
  events = new AbortController();
  document.body.innerHTML = workspaceSidebarMarkup + workspaceTopbarMarkup;
  menu = mountAccountMenu({
    user: { username: 'lab', displayName: '陈晓', department: '测试部', mustChangePassword: false, id: '1' },
    initialAvatarUrl: null, signal: events.signal, isDisposed: () => events.signal.aborted,
    onAvatarChange: vi.fn(), onLoggedOut,
  });
  toggle = document.querySelector<HTMLButtonElement>('.sidebar-footer .top-auth-trigger')!;
});
afterEach(() => {
  events.abort();
  menu?.cleanup();
  document.body.replaceChildren();
  vi.resetAllMocks();
});

describe('topbar account controls', () => {
  it('shows the signed-in name with a fallback avatar and supports keyboard dismissal', () => {
    expect(toggle.querySelector('.top-auth-label')?.textContent).toBe('陈晓');
    expect(toggle.querySelector('.top-auth-avatar')?.textContent).toBe('陈');
    toggle.focus();
    toggle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement?.textContent).toBe('设置头像');
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });
  it('preserves login and shows a retryable error if logout is not confirmed', async () => {
    vi.mocked(authClient.logout).mockResolvedValue(false);
    toggle.click();
    const logout = document.querySelector<HTMLButtonElement>('.top-auth-menu-item--danger')!;
    logout.click();
    await vi.waitFor(() => expect(logout.disabled).toBe(false));
    expect(document.querySelector('.top-auth-feedback')?.textContent).toContain('退出失败');
    expect(onLoggedOut).not.toHaveBeenCalled();
    document.querySelector<HTMLButtonElement>('#sidebarToggle')!.focus();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});

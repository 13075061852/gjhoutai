import { authClient, type AppUser } from '../../services/auth';
import { normalizeSafeAvatarUrl } from '../../utils/avatarSecurity';

const DEPARTMENT_LABELS: Record<AppUser['department'], string> = {
  系统管理员: '系统管理员',
  研发部: '研发部',
  测试部: '测试部',
  销售部: '销售部',
  生产部: '生产部',
  生产部主管: '生产部主管',
};

export interface MountAccountMenuOptions {
  user: AppUser;
  initialAvatarUrl: string | null;
  signal: AbortSignal;
  isDisposed: () => boolean;
  onAvatarChange: (url: string | null) => void;
  onLoggedOut: () => void;
}

export interface MountedAccountMenu {
  renderAvatar: (url: string | null) => void;
  cleanup: () => void;
}

export function mountAccountMenu(options: MountAccountMenuOptions): MountedAccountMenu | null {
  const { user, initialAvatarUrl, signal, isDisposed, onAvatarChange, onLoggedOut } = options;
  const topActions = document.querySelector('.top-actions');
  const topActionsHome = topActions?.parentElement ?? null;
  const topActionsNextSibling = topActions?.nextSibling ?? null;
  const sidebarMobileActions = document.querySelector('[data-sidebar-mobile-actions]');

  // Tablet uses the compact rail, whose mobile action area is hidden.
  // Only move the account actions into the navigation drawer on actual phones.
  const mobileActionsQuery = window.matchMedia('(max-width: 720px)');
  const placeTopActions = () => {
    if (!topActions || !topActionsHome) return;
    if (mobileActionsQuery.matches && sidebarMobileActions) {
      sidebarMobileActions.append(topActions);
      return;
    }
    topActionsHome.insertBefore(topActions, topActionsNextSibling);
  };
  placeTopActions();
  mobileActionsQuery.addEventListener('change', placeTopActions);

  const cleanupPlacement = () => {
    mobileActionsQuery.removeEventListener('change', placeTopActions);
    if (topActions && topActionsHome) {
      topActionsHome.insertBefore(topActions, topActionsNextSibling);
    }
  };

  const accountButton = topActions?.querySelector<HTMLButtonElement>('.icon-btn');
  if (!accountButton || !topActions) {
    return { renderAvatar: () => {}, cleanup: cleanupPlacement };
  }

  const accountWrap = document.createElement('div');
  accountWrap.className = 'top-auth-menu';
  accountButton.replaceWith(accountWrap);
  accountButton.className = 'top-auth-trigger';
  accountButton.type = 'button';
  accountButton.setAttribute('aria-haspopup', 'menu');
  accountButton.setAttribute('aria-expanded', 'false');
  accountButton.setAttribute('aria-label', '账户菜单');

  const createAccountAvatar = (url: string | null) => {
    const avatar = document.createElement('span');
    avatar.className = 'top-auth-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    const safeUrl = normalizeSafeAvatarUrl(url, window.location.href);
    if (safeUrl) {
      const image = document.createElement('img');
      image.src = safeUrl;
      image.alt = '';
      avatar.append(image);
    } else {
      const icon = document.createElement('i');
      icon.className = 'ti ti-user';
      avatar.append(icon);
    }
    return avatar;
  };

  const renderAvatar = (url: string | null) => {
    const label = document.createElement('span');
    label.className = 'top-auth-label';
    label.textContent = '账户';
    accountButton.replaceChildren(createAccountAvatar(url), label);
  };
  renderAvatar(initialAvatarUrl);

  const menu = document.createElement('div');
  menu.className = 'top-auth-panel';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;

  const meta = document.createElement('div');
  meta.className = 'top-auth-meta';
  const usernameEl = document.createElement('strong');
  usernameEl.textContent = user.username;
  const departmentEl = document.createElement('span');
  departmentEl.textContent = DEPARTMENT_LABELS[user.department];
  meta.append(usernameEl, departmentEl);
  menu.append(meta);

  const feedback = document.createElement('div');
  feedback.className = 'top-auth-feedback';
  feedback.setAttribute('role', 'alert');
  feedback.hidden = true;
  const setFeedback = (message = '') => {
    feedback.textContent = message;
    feedback.hidden = !message;
  };

  const createMenuItem = (label: string, iconClass: string, extraClass = '') => {
    const button = document.createElement('button');
    button.className = extraClass ? `top-auth-menu-item ${extraClass}` : 'top-auth-menu-item';
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    const icon = document.createElement('i');
    icon.className = `ti ${iconClass}`;
    icon.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.textContent = label;
    button.append(icon, text);
    return button;
  };

  const avatarInput = document.createElement('input');
  avatarInput.type = 'file';
  avatarInput.accept = 'image/png,image/jpeg,image/webp';
  avatarInput.hidden = true;

  const avatarButton = createMenuItem('添加头像', 'ti-photo-up');
  avatarButton.addEventListener('click', () => {
    setFeedback('');
    avatarInput.click();
  });

  avatarInput.addEventListener('change', async () => {
    const file = avatarInput.files?.[0];
    if (!file) return;
    setFeedback('');
    avatarButton.disabled = true;
    let ok = false;
    try {
      ok = await authClient.uploadAvatar(file);
      if (!ok) setFeedback('头像上传失败，请检查图片格式和大小（最大 2MB）。');
    } catch {
      setFeedback('头像上传失败，请检查网络和图片大小（最大 2MB）。');
    } finally {
      avatarButton.disabled = false;
      avatarInput.value = '';
    }
    if (!ok || isDisposed()) return;
    const previewUrl = URL.createObjectURL(file);
    renderAvatar(previewUrl);
    onAvatarChange(previewUrl);
  });

  const resetAvatarButton = createMenuItem('恢复默认头像', 'ti-refresh');
  resetAvatarButton.addEventListener('click', async () => {
    setFeedback('');
    resetAvatarButton.disabled = true;
    let ok = false;
    try {
      ok = await authClient.clearAvatar();
      if (!ok) setFeedback('恢复头像失败，请稍后重试。');
    } catch {
      setFeedback('恢复头像失败，请稍后重试。');
    } finally {
      resetAvatarButton.disabled = false;
    }
    if (!ok || isDisposed()) return;
    renderAvatar(null);
    onAvatarChange(null);
  });

  const logoutButton = createMenuItem('退出登录', 'ti-arrow-back-up', 'top-auth-menu-item--danger');
  logoutButton.addEventListener('click', async () => {
    setFeedback('');
    logoutButton.disabled = true;
    try {
      if (!(await authClient.logout())) throw new Error('logout_failed');
      onLoggedOut();
      // Reload to discard account-specific legacy module state and event closures.
      window.location.reload();
    } catch {
      setFeedback('退出失败，服务器尚未确认会话失效，请重试。');
      logoutButton.disabled = false;
    }
  });

  const divider = document.createElement('div');
  divider.className = 'top-auth-divider';
  divider.setAttribute('role', 'separator');

  menu.append(feedback, avatarButton, resetAvatarButton, divider, logoutButton, avatarInput);

  const setOpen = (nextOpen: boolean) => {
    menu.hidden = !nextOpen;
    accountButton.setAttribute('aria-expanded', String(nextOpen));
    if (!nextOpen) setFeedback('');
  };

  accountButton.addEventListener('click', () => {
    setOpen(menu.hidden);
  });
  document.addEventListener('click', (event) => {
    if (!accountWrap.contains(event.target as Node)) setOpen(false);
  }, { signal });
  accountWrap.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    setOpen(false);
    accountButton.focus();
  }, { signal });

  accountWrap.append(accountButton, menu);

  return {
    renderAvatar,
    cleanup: cleanupPlacement,
  };
}

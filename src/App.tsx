import { type Dispatch, type FormEvent, type ReactNode, type SetStateAction, useCallback, useEffect, useRef, useState } from 'react';
import { Attention, ArrowRight, Key, Lock, PreviewClose, PreviewOpen, Shield, User } from '@icon-park/svg';
import { LegacyShell } from './pages/LegacyShell';
import { Button } from './components/ui/Button';
import { mountAccountMenu } from './components/auth/mountAccountMenu';
import { authClient, type AppUser } from './services/auth';
import { hydrateCloudBackedLocalStorage } from './services/cloud-sync';
import { mountIconParkAdapter } from './utils/iconParkAdapter';

const ASSET_BASE_URL = String(import.meta.env.BASE_URL || '/');
const asset = (name: string): string => `${ASSET_BASE_URL}${name}`;

type AuthIconRenderer = (props: {
  size?: string | number;
  strokeWidth?: number;
  theme?: 'outline' | 'filled' | 'two-tone' | 'multi-color';
  fill?: string | string[];
}) => string;

type AuthUserState = AppUser | null | undefined;

function AuthIcon({ icon, size = 20, strokeWidth = 4, className }: { icon: AuthIconRenderer; size?: number; strokeWidth?: number; className?: string }) {
  const markup = String(icon({ theme: 'outline', size: String(size), strokeWidth })).replace(/^<\?xml[^>]*\?>/, '');
  return (
    <span
      className={['auth-icon', className].filter(Boolean).join(' ')}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}

function AuthBrandPanel({ headline, description }: { headline: ReactNode; description: string }) {
  return (
    <section className="auth-brand">
      <img
        className="auth-material"
        src={asset('images/polymer-wave.webp')}
        alt=""
        width="1254" height="1254"
      />
      <div className="auth-brand__content">
        <div className="auth-brand__logo">
          <img src={asset('logo.webp')} width="40" height="48" alt="" />
          <span className="auth-brand__names">
            <strong>广俊塑料科技</strong>
            <em>GJUN POLYMER</em>
          </span>
        </div>
        <div className="auth-brand__copy">
          <h1>{headline}</h1>
          <p>{description}</p>
        </div>
      </div>
    </section>
  );
}

function LoginScreen({ onAuthenticated }: { onAuthenticated: (user: AppUser) => void }) {
  const [username, setUsername] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError('');
    try {
      const user = await authClient.login(username.trim(), password);
      if (!user) return setError('账号或密码不正确，或登录尝试过多，请稍后重试');
      onAuthenticated(user);
    } catch {
      setError('无法连接服务器，请检查网络后重试');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-shell auth-shell--login">
      <AuthBrandPanel
        headline={<>塑料粒子<br />测试分析平台</>}
        description="物性分析　/　图谱比对　/　报告管理"
      />
      <section className="auth-panel">
        <div className="auth-card">
          <header className="auth-card__head">
            <h2>登录工作台</h2>
            <p>欢迎回来，请使用工作账号登录</p>
          </header>
          <form
            className="auth-form"
            onSubmit={handleSubmit}
            aria-busy={submitting}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
            }}
          >
            <div className="auth-field">
              <label className="auth-field__label" htmlFor="auth-username">账号</label>
              <span className="auth-field__control">
                <AuthIcon icon={User} className="auth-field__leading" />
                <input
                  id="auth-username"
                  name="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="请输入账号"
                  required
                />
              </span>
            </div>
            <div className="auth-field">
              <div className="auth-field__heading">
                <label className="auth-field__label" htmlFor="auth-password">密码</label>
                <button type="button" className="auth-help-trigger" aria-controls="password-help" aria-expanded={showHelp} onClick={() => setShowHelp(!showHelp)}>
                  忘记密码？
                </button>
              </div>
              <p className="auth-help" id="password-help" hidden={!showHelp}>
                请联系系统管理员重置密码。使用初始密码登录后，按提示设置新密码。
              </p>
              <span className="auth-field__control">
                <AuthIcon icon={Lock} className="auth-field__leading" />
                <input
                  id="auth-password"
                  name="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyDown={(event) => setCapsLock(event.getModifierState('CapsLock'))}
                  onKeyUp={(event) => setCapsLock(event.getModifierState('CapsLock'))}
                  onBlur={() => setCapsLock(false)}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="请输入密码"
                  required
                />
                <button
                  type="button"
                  className="auth-field__toggle"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  aria-pressed={showPassword}
                >
                  <AuthIcon icon={showPassword ? PreviewClose : PreviewOpen} size={18} />
                </button>
              </span>
            </div>
            {capsLock && <span className="auth-caps-lock" role="status">大写锁定已开启</span>}
            {error ? (
              <div className="auth-alert" role="alert">
                <AuthIcon icon={Attention} size={18} />
                <span>{error}</span>
              </div>
            ) : null}
            <Button type="submit" variant="primary" size="lg" className="auth-submit" loading={submitting}>
              {submitting ? '登录中…' : (
                <>
                  <span>进入工作台</span>
                  <AuthIcon icon={ArrowRight} size={18} />
                </>
              )}
            </Button>
          </form>
          <div className="auth-home-security">
            <AuthIcon icon={Shield} size={16} />
            <span>仅限广俊授权成员访问</span>
          </div>
        </div>
      </section>
    </main>
  );
}

function PasswordResetScreen({ user, onComplete }: { user: AppUser; onComplete: Dispatch<SetStateAction<AuthUserState>> }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError('');
    if (currentPassword === nextPassword) return setError('新密码不能与当前密码相同');
    setSubmitting(true);
    try {
      const ok = await authClient.changePassword(currentPassword, nextPassword);
      if (!ok) return setError('修改失败，请确认原密码正确，且新密码为 10–128 位。');
      onComplete({ ...user, mustChangePassword: false });
    } catch {
      setError('无法连接服务器，请检查网络后重试');
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <main className="auth-shell">
      <AuthBrandPanel
        headline={<>先完成一次<br />安全设置</>}
        description="设置新密码后即可进入工作台。"
      />
      <section className="auth-panel">
        <div className="auth-card">
          <header className="auth-card__head">
            <span className="auth-card__eyebrow">安全设置</span>
            <h2>请先修改初始密码</h2>
            <p>新密码需为 10–128 位，设置后可用于日常登录</p>
          </header>
          <form
            className="auth-form"
            onSubmit={handleSubmit}
            aria-busy={submitting}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) event.preventDefault();
            }}
          >
            <div className="auth-field">
              <label className="auth-field__label" htmlFor="auth-current-password">当前密码</label>
              <span className="auth-field__control">
                <AuthIcon icon={Lock} className="auth-field__leading" />
                <input
                  id="auth-current-password"
                  name="currentPassword"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  type="password"
                  autoComplete="current-password"
                  placeholder="请输入当前密码"
                  maxLength={128}
                  required
                />
              </span>
            </div>
            <div className="auth-field">
              <label className="auth-field__label" htmlFor="auth-next-password">新密码</label>
              <span className="auth-field__control">
                <AuthIcon icon={Key} className="auth-field__leading" />
                <input
                  id="auth-next-password"
                  name="nextPassword"
                  value={nextPassword}
                  onChange={(event) => setNextPassword(event.target.value)}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="至少 10 位"
                  minLength={10}
                  maxLength={128}
                  required
                />
                <button
                  type="button"
                  className="auth-field__toggle"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={showPassword ? '隐藏密码' : '显示密码'}
                  aria-pressed={showPassword}
                >
                  <AuthIcon icon={showPassword ? PreviewClose : PreviewOpen} size={18} />
                </button>
              </span>
            </div>
            {error ? (
              <div className="auth-alert" role="alert">
                <AuthIcon icon={Attention} size={18} />
                <span>{error}</span>
              </div>
            ) : null}
            <Button type="submit" variant="primary" size="lg" className="auth-submit" loading={submitting}>
              {submitting ? '保存中…' : (
                <>
                  <span>保存并进入系统</span>
                  <AuthIcon icon={ArrowRight} size={18} />
                </>
              )}
            </Button>
          </form>
          <p className="auth-card__note">请勿使用与其他平台相同的密码。</p>
        </div>
      </section>
    </main>
  );
}

function App() {
  const [user, setUser] = useState<AuthUserState>(undefined);
  const [startupError, setStartupError] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const avatarUrlRef = useRef<string | null>(null);
  const accountAvatarRendererRef = useRef<((url: string | null) => void) | null>(null);
  const [hasSessionOnLoad] = useState(() => authClient.hasSessionMarker());
  const setManagedAvatarUrl = useCallback((nextUrl: string | null) => {
    const previousUrl = avatarUrlRef.current;
    if (previousUrl && previousUrl !== nextUrl) URL.revokeObjectURL(previousUrl);
    avatarUrlRef.current = nextUrl;
    setAvatarUrl(nextUrl);
  }, []);

  useEffect(() => {
    return () => {
      if (avatarUrlRef.current) URL.revokeObjectURL(avatarUrlRef.current);
      avatarUrlRef.current = null;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    void authClient.me().then((nextUser) => {
      if (!disposed) setUser(nextUser);
    }).catch(() => {
      if (!disposed) setStartupError('暂时无法验证登录状态，请检查网络后重试。');
    });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const refreshCurrentUser = () => {
      void authClient.me(true).then((nextUser) => {
        if (!disposed) setUser(nextUser);
      }).catch(() => {
        if (!disposed) setStartupError('无法刷新账户状态，请重新验证登录。');
      });
    };
    window.addEventListener('gjh:auth-users-changed', refreshCurrentUser);
    return () => {
      disposed = true;
      window.removeEventListener('gjh:auth-users-changed', refreshCurrentUser);
    };
  }, []);
  useEffect(() => {
    if (!user || user.mustChangePassword) {
      setManagedAvatarUrl(null);
      return;
    }
    let disposed = false;
    void authClient.getAvatarUrl().then((nextUrl) => {
      if (disposed) {
        if (nextUrl) URL.revokeObjectURL(nextUrl);
        return;
      }
      setManagedAvatarUrl(nextUrl);
    }).catch(() => {
      if (!disposed) setManagedAvatarUrl(null);
    });
    return () => {
      disposed = true;
    };
  }, [user, setManagedAvatarUrl]);
  useEffect(() => {
    accountAvatarRendererRef.current?.(avatarUrl);
  }, [avatarUrl]);
  useEffect(() => {
    if (!user || user.mustChangePassword || startupError) return;
    let cleanup: (() => void) | undefined;
    let cleanupAccountMenu: (() => void) | undefined;
    const events = new AbortController();
    let disposed = false;
    const cleanupIcons = mountIconParkAdapter();
    window.GJHApp = window.GJHApp || {};
    window.GJHApp.currentUser = user;
    void hydrateCloudBackedLocalStorage(events.signal).then((result) => {
      if (disposed || !result.changedKeys.length) return;
      window.GJHApp?.officeRecords?.refreshFromLocalStorage?.(result.changedKeys);
    }).catch((error) => {
      console.warn('[startup] Cloud-backed localStorage hydration failed.', error);
    });
    void (async () => {
      const legacyModule = await import('./legacy/bootstrap');
      if (disposed) return;
      const { bootLegacyApp, teardownLegacyApp } = legacyModule;
      cleanup = await bootLegacyApp();
      if (disposed) {
        cleanup?.();
        return;
      }
      document.getElementById('shell')?.classList.remove('legacy-shell-booting');
      const accountMenu = mountAccountMenu({
        user,
        initialAvatarUrl: avatarUrlRef.current,
        signal: events.signal,
        isDisposed: () => disposed,
        onAvatarChange: setManagedAvatarUrl,
        onLoggedOut: () => {
          setUser(null);
          setManagedAvatarUrl(null);
        },
      });
      if (accountMenu) {
        accountAvatarRendererRef.current = accountMenu.renderAvatar;
        cleanupAccountMenu = accountMenu.cleanup;
      }
      if (disposed) {
        cleanup?.();
        teardownLegacyApp();
      }
    })().catch(() => {
      if (!disposed) setStartupError('页面初始化失败，请重新加载。');
    });
    return () => {
      disposed = true;
      events.abort();
      if (window.GJHApp) delete window.GJHApp.currentUser;
      accountAvatarRendererRef.current = null;
      cleanupAccountMenu?.();
      cleanupIcons();
      cleanup?.();
      void import('./legacy/bootstrap').then(({ teardownLegacyApp }) => teardownLegacyApp());
    };
  }, [user, setManagedAvatarUrl, startupError]);

  if (startupError) return (
    <main className="auth-shell auth-shell--error">
      <section className="auth-card app-error-card" role="alert">
        <span className="auth-card__eyebrow">访问受限</span>
        <h2>暂时无法进入系统</h2>
        <p>{startupError}</p>
        <button className="ui-button ui-button--primary auth-submit" onClick={() => window.location.reload()}>重新加载</button>
      </section>
    </main>
  );
  if (user === undefined && hasSessionOnLoad) return <LegacyShell booting />;
  if (user === undefined) return (
    <main className="auth-shell">
      <AuthBrandPanel
        headline={<>塑料粒子<br />测试分析平台</>}
        description="物性分析　/　图谱比对　/　报告管理"
      />
      <section className="auth-panel">
        <div className="auth-card auth-card--status">
          <span className="auth-spinner" aria-hidden="true" />
          <h2>正在验证登录状态</h2>
          <p>请稍候，不要关闭当前页面</p>
        </div>
      </section>
    </main>
  );
  if (!user) return <LoginScreen onAuthenticated={setUser} />;
  if (user.mustChangePassword) return <PasswordResetScreen user={user} onComplete={setUser} />;
  return <LegacyShell booting />;
}

export default App;

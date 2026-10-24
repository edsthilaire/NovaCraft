import React, { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  CheckCircle2,
  Check,
  ChevronDown,
  CircleUserRound,
  Gamepad2,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { Modal } from '../components/Modal';
import { useAuth } from '../hooks/useAuth';
import type { AccountSummary, ExternalAuthProvider, ExternalProfileChoice, OfflineProfile } from '../../shared/types';

type AuthService = 'microsoft' | 'offline' | ExternalAuthProvider;

const serviceOrder: AuthService[] = ['microsoft', 'offline', 'littleskin', 'elyby'];

export const AccountsPage: React.FC = () => {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const {
    profile,
    accounts,
    offlineProfiles,
    loading,
    offlineLaunchMode,
    loginMicrosoft,
    logout,
    createOfflineProfile,
    deleteOfflineProfile,
    refreshAuth,
    setOfflineMode,
  } = useAuth();

  const [selectedService, setSelectedService] = useState<AuthService>('microsoft');
  const [serviceMenuOpen, setServiceMenuOpen] = useState(false);
  const [externalUsername, setExternalUsername] = useState('');
  const [externalPassword, setExternalPassword] = useState('');
  const [externalTotp, setExternalTotp] = useState('');
  const [externalBusy, setExternalBusy] = useState(false);
  const [offlineUsername, setOfflineUsername] = useState('');
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [selectingAccountId, setSelectingAccountId] = useState<string | null>(null);
  const [accountToLogout, setAccountToLogout] = useState<{ id: string; username: string } | null>(null);
  const [pendingProfiles, setPendingProfiles] = useState<{
    flowId: string;
    choices: ExternalProfileChoice[];
  } | null>(null);
  const [selectingProfileId, setSelectingProfileId] = useState<string | null>(null);

  const getServiceName = (service: AuthService) => {
    const keys: Record<AuthService, string> = {
      microsoft: 'accounts.providerMicrosoft',
      offline: 'accounts.providerOffline',
      littleskin: 'accounts.providerLittleSkin',
      elyby: 'accounts.providerElyBy',
    };
    return t(keys[service]);
  };

  const handleMicrosoftLogin = async () => {
    setAuthError(null);
    setStatusMessage(null);
    const result = await loginMicrosoft();
    if (!result.success) {
      setAuthError(result.error || t('accounts.authFailed'));
    } else {
      setStatusMessage(`¡Bienvenido, ${result.profile?.username}!`);
      setSelectedService('microsoft');
    }
  };

  const handleExternalLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (selectedService !== 'elyby' && selectedService !== 'littleskin') return;
    setAuthError(null);
    setStatusMessage(null);
    setExternalBusy(true);
    try {
      const result = await window.api.auth.loginExternal(
        selectedService,
        externalUsername.trim(),
        externalPassword,
        externalTotp.trim() || undefined
      );
      setExternalPassword('');
      setExternalTotp('');
      if (result.success && result.profile) {
        setExternalUsername('');
        setStatusMessage(`¡Bienvenido, ${result.profile.username}!`);
        await refreshAuth();
      } else if (result.flowId && result.choices?.length) {
        setPendingProfiles({ flowId: result.flowId, choices: result.choices });
      } else {
        setAuthError(result.error || t('accounts.authFailed'));
      }
    } catch (error) {
      setExternalPassword('');
      const message = error instanceof Error ? error.message : t('accounts.authFailed');
      setAuthError(message);
    } finally {
      setExternalBusy(false);
    }
  };

  const handlePickExternalProfile = async (choice: ExternalProfileChoice) => {
    if (!pendingProfiles) return;
    setSelectingProfileId(choice.id);
    setAuthError(null);
    try {
      const result = await window.api.auth.selectExternalProfile(pendingProfiles.flowId, choice.id);
      if (!result.success || !result.profile) throw new Error(result.error || t('accounts.authFailed'));
      setPendingProfiles(null);
      setStatusMessage(`¡Bienvenido, ${result.profile.username}!`);
      await refreshAuth();
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : t('accounts.authFailed'));
    } finally {
      setSelectingProfileId(null);
    }
  };

  const handleToggleOfflineMode = async () => {
    setAuthError(null);
    setStatusMessage(null);
    try {
      await setOfflineMode(!offlineLaunchMode);
      setStatusMessage(t(offlineLaunchMode ? 'accounts.offlineDisabled' : 'accounts.offlineEnabled'));
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : t('accounts.authFailed'));
    }
  };

  const handleCreateOfflineProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    const username = offlineUsername.trim();
    if (!username) return;

    setAuthError(null);
    setStatusMessage(null);
    setOfflineBusy(true);
    try {
      const result = await createOfflineProfile(username);
      if (!result.success || !result.profile) {
        setAuthError(result.error || t('accounts.authFailed'));
        return;
      }
      setOfflineUsername('');
      setStatusMessage(t('accounts.profileCreated'));
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : t('accounts.authFailed'));
    } finally {
      setOfflineBusy(false);
    }
  };

  const handleSelectAccount = async (account: AccountSummary | OfflineProfile) => {
    setAuthError(null);
    setStatusMessage(null);
    setSelectingAccountId(account.id);
    try {
      if (!window.api?.auth?.selectAccount) throw new Error('La selección segura de cuentas no está disponible. Reinicia el launcher.');
      await window.api.auth.selectAccount(account.id);
      await refreshAuth();
      setStatusMessage(t('accounts.activeSet', { username: account.username }));
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'No se pudo seleccionar la cuenta.');
    } finally {
      setSelectingAccountId(null);
    }
  };

  const handleLogout = async () => {
    if (!accountToLogout) return;
    await logout(accountToLogout.id);
    setAccountToLogout(null);
  };

  const providerIcon = (service: AuthService, compact = false) => {
    const size = compact ? 'w-4 h-4' : 'w-5 h-5';
    if (service === 'microsoft') {
      return (
        <svg className={compact ? 'w-4 h-4' : 'w-8 h-8'} viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#f25022" d="M1 1h10v10H1z" />
          <path fill="#7fba00" d="M13 1h10v10H13z" />
          <path fill="#00a4ef" d="M1 13h10v10H1z" />
          <path fill="#ffb900" d="M13 13h10v10H13z" />
        </svg>
      );
    }
    if (service === 'offline') return <WifiOff className={`${size} text-slate-300`} />;
    if (service === 'littleskin') {
      return <span className={`inline-flex items-center justify-center rounded-full bg-cyan-500 text-white font-bold ${compact ? 'w-5 h-5 text-[10px]' : 'w-8 h-8 text-xs'}`}>LS</span>;
    }
    return <span className={`inline-flex items-center justify-center rounded-full bg-emerald-600 text-white font-bold ${compact ? 'w-5 h-5 text-[10px]' : 'w-8 h-8 text-xs'}`}>E</span>;
  };

  const providerColor: Record<AuthService, string> = {
    microsoft: 'text-blue-300',
    offline: 'text-slate-300',
    littleskin: 'text-cyan-300',
    elyby: 'text-emerald-300',
  };

  const motionTransition = reduceMotion ? { duration: 0 } : { duration: 0.2, ease: 'easeOut' as const };

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto p-6 gap-6">
      <div className="flex items-center justify-between gap-4 shrink-0">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-blue-400" />
            {t('accounts.title')}
          </h1>
          <p className="text-xs text-slate-400 mt-1">{t('accounts.subtitle')}</p>
        </div>
        {offlineLaunchMode && (
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/25 bg-amber-400/10 px-3 py-1.5 text-[11px] font-semibold text-amber-200">
            <WifiOff className="w-3.5 h-3.5" /> {t('accounts.providerOffline')}
          </span>
        )}
      </div>

      <AnimatePresence mode="wait">
        {authError && (
          <motion.div
            key="auth-error"
            initial={reduceMotion ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -5 }}
            transition={motionTransition}
            role="alert"
            className="p-3.5 bg-red-950/60 border border-red-700/60 rounded-xl flex items-center gap-3 text-red-200 text-xs shrink-0"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" /> <span>{authError}</span>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence mode="wait">
        {statusMessage && (
          <motion.div
            key="auth-success"
            initial={reduceMotion ? false : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -5 }}
            transition={motionTransition}
            role="status"
            className="p-3.5 bg-emerald-950/60 border border-emerald-700/60 rounded-xl flex items-center gap-3 text-emerald-200 text-xs shrink-0"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> <span>{statusMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
        <section className="lg:col-span-2 flex flex-col gap-4 min-h-[300px]">
          <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-blue-400" /> {t('accounts.accountsList')}
          </h2>
          <div className="flex-1 overflow-y-auto space-y-3 pr-1 border border-slate-800 rounded-xl bg-slate-900/40 p-3">
            {accounts.length === 0 && offlineProfiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-slate-500 text-xs text-center px-6">
                <Users className="w-8 h-8 mb-2 opacity-50" />
                <span>{t('accounts.noAccountsDesc')}</span>
              </div>
            ) : (
              <>
                {accounts.map((account, index) => {
                  const isActive = profile?.id === account.id || account.isActive;
                  const provider = account.type as AuthService;
                  return (
                    <motion.div
                      layout
                      key={account.id}
                      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ ...motionTransition, delay: reduceMotion ? 0 : Math.min(index * 0.035, 0.18) }}
                      className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${isActive ? 'bg-blue-950/30 border-blue-500/50 shadow-md shadow-blue-500/10' : 'bg-slate-900 border-slate-800 hover:border-slate-700'} transition-colors`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        {account.skinUrl ? (
                          <img src={account.skinUrl} alt="" className="w-10 h-10 rounded-lg object-cover border border-slate-700 shrink-0" />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
                            {providerIcon(provider, true)}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-white truncate max-w-[180px]">{account.username}</span>
                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 ${providerColor[provider]}`}>
                              {provider === 'microsoft' && <ShieldCheck className="w-3 h-3" />}
                              {provider === 'littleskin' || provider === 'elyby' ? t('accounts.serviceAccount', { provider: getServiceName(provider) }) : getServiceName(provider)}
                            </span>
                            {isActive && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500 text-white">{t('accounts.activeAccount')}</span>}
                          </div>
                          <span className="text-[11px] text-slate-400 block truncate">
                            {account.authServer || (provider === 'microsoft' ? t('accounts.microsoftType') : getServiceName(provider))}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!isActive && (
                          <Button variant="secondary" size="sm" loading={selectingAccountId === account.id} disabled={selectingAccountId !== null} onClick={() => handleSelectAccount(account)}>
                            {t('accounts.setActive')}
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => setAccountToLogout({ id: account.id, username: account.username })} icon={<LogOut className="w-3.5 h-3.5" />}>
                          {t('accounts.logout')}
                        </Button>
                      </div>
                    </motion.div>
                  );
                })}

                {offlineProfiles.map((offline) => {
                  const isActive = profile?.id === offline.id;
                  return (
                    <motion.div
                      layout
                      key={offline.id}
                      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={motionTransition}
                      className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${isActive ? 'bg-slate-800 border-slate-600' : 'bg-slate-900 border-slate-800'} transition-colors`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-400 shrink-0"><Gamepad2 className="w-5 h-5" /></div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold text-sm text-white truncate">{offline.username}</span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">{t('accounts.providerOffline')}</span>
                            {isActive && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-600 text-white">{t('accounts.activeAccount')}</span>}
                          </div>
                          <span className="text-[11px] text-slate-400 block truncate">{t('accounts.localProfileWarning')}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {!isActive && <Button variant="secondary" size="sm" loading={selectingAccountId === offline.id} disabled={selectingAccountId !== null} onClick={() => handleSelectAccount(offline)}>{t('accounts.setActive')}</Button>}
                        <button aria-label={t('accounts.profileDeleted')} onClick={() => deleteOfflineProfile(offline.id)} className="p-2 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    </motion.div>
                  );
                })}
              </>
            )}
          </div>
        </section>

        <section className="relative flex flex-col gap-4 min-h-[420px]">
          <div>
            <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2"><KeyRound className="w-4 h-4 text-purple-400" /> {t('accounts.authService')}</h2>
            <p className="text-[11px] text-slate-500 mt-1">{t('accounts.serviceHint')}</p>
          </div>

          <div className="relative z-20">
            <button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={serviceMenuOpen}
              onClick={() => setServiceMenuOpen((open) => !open)}
              className="w-full rounded-xl border border-slate-700 bg-slate-900/95 px-3 py-2.5 flex items-center gap-3 text-left hover:border-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors"
            >
              {providerIcon(selectedService, true)}
              <span className="flex-1 min-w-0">
                <span className="block text-[10px] text-slate-500 uppercase tracking-wide">{t('accounts.authService')}</span>
                <span className={`block text-sm font-semibold ${providerColor[selectedService]}`}>{getServiceName(selectedService)}</span>
              </span>
              <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${serviceMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            <AnimatePresence>
              {serviceMenuOpen && (
                <motion.div
                  role="listbox"
                  initial={reduceMotion ? false : { opacity: 0, y: -6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -4, scale: 0.99 }}
                  transition={motionTransition}
                  className="absolute top-[calc(100%+6px)] left-0 right-0 rounded-xl border border-slate-700 bg-[#202020] p-1.5 shadow-2xl shadow-black/50 overflow-hidden"
                >
                  {serviceOrder.map((service, index) => (
                    <motion.button
                      key={service}
                      type="button"
                      role="option"
                      aria-selected={selectedService === service}
                      initial={reduceMotion ? false : { opacity: 0, x: -5 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ ...motionTransition, delay: reduceMotion ? 0 : index * 0.035 }}
                      whileHover={reduceMotion ? undefined : { x: 2 }}
                      onClick={() => {
                        setSelectedService(service);
                        setServiceMenuOpen(false);
                        setAuthError(null);
                        setStatusMessage(null);
                      }}
                      className={`w-full rounded-lg px-2.5 py-2 flex items-center gap-3 text-left transition-colors ${selectedService === service ? 'bg-slate-700/90' : 'hover:bg-slate-800/80'}`}
                    >
                      <span className="w-8 h-8 flex items-center justify-center shrink-0">{providerIcon(service)}</span>
                      <span className="flex-1 text-sm font-semibold text-slate-100">{getServiceName(service)}</span>
                      {selectedService === service && <Check className="w-4 h-4 text-blue-300" />}
                    </motion.button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex-1 rounded-xl border border-slate-800 bg-slate-900/60 p-4 overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={selectedService}
                initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? undefined : { opacity: 0, y: -5 }}
                transition={motionTransition}
                className="h-full flex flex-col gap-4"
              >
                {selectedService === 'microsoft' && (
                  <>
                    <div className="flex items-center gap-3">
                      {providerIcon('microsoft')}
                      <div><h3 className="text-sm font-semibold text-white">{t('accounts.externalLoginTitle', { provider: getServiceName('microsoft') })}</h3><p className="text-[11px] text-slate-400">Minecraft Java con autenticación Microsoft.</p></div>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">Se abrirá el navegador oficial de Microsoft. NovaCraft no solicita ni guarda tu contraseña Microsoft.</p>
                    <Button variant="primary" loading={loading} onClick={handleMicrosoftLogin} icon={<ShieldCheck className="w-4 h-4" />} className="w-full mt-auto">{t('accounts.loginMicrosoft')}</Button>
                  </>
                )}

                {selectedService === 'offline' && (
                  <>
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-amber-500/10 border border-amber-400/20 flex items-center justify-center"><WifiOff className="w-5 h-5 text-amber-300" /></div>
                      <div><h3 className="text-sm font-semibold text-white">{t('accounts.addOfflineProfile')}</h3><p className="text-[11px] text-slate-400">{t('accounts.offlineProfileDescription')}</p></div>
                    </div>
                    <form onSubmit={handleCreateOfflineProfile} className="space-y-3">
                      <Input
                        label={t('accounts.offlineUsername')}
                        placeholder={t('accounts.offlineUsernamePlaceholder')}
                        value={offlineUsername}
                        onChange={(event) => setOfflineUsername(event.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={16}
                        pattern="[A-Za-z0-9_]{1,16}"
                        required
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        loading={offlineBusy}
                        disabled={!offlineUsername.trim() || offlineBusy}
                        className="w-full"
                      >
                        {t('accounts.addOfflineButton')}
                      </Button>
                    </form>
                    <div className="rounded-lg border border-amber-400/15 bg-amber-500/5 p-3 text-[11px] text-slate-400 leading-relaxed">
                      {t('accounts.offlineProfileInfo')}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-relaxed">{t('accounts.offlineNeedsAccount')}</p>
                    <Button
                      variant={offlineLaunchMode ? 'secondary' : 'primary'}
                      loading={loading}
                      disabled={!profile || profile.type === 'offline'}
                      onClick={handleToggleOfflineMode}
                      icon={offlineLaunchMode ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
                      className="w-full"
                    >
                      {offlineLaunchMode ? t('accounts.offlineDisable') : t('accounts.offlineEnable')}
                    </Button>
                  </>
                )}

                {(selectedService === 'littleskin' || selectedService === 'elyby') && (
                  <>
                    <div className="flex items-center gap-3">
                      {providerIcon(selectedService)}
                      <div><h3 className="text-sm font-semibold text-white">{t('accounts.externalLoginTitle', { provider: getServiceName(selectedService) })}</h3><p className="text-[11px] text-slate-400">External Login · authlib-injector</p></div>
                    </div>
                    <form onSubmit={handleExternalLogin} className="flex flex-col gap-3">
                      <Input label={t('accounts.externalUsername')} autoComplete="username" value={externalUsername} onChange={(event) => setExternalUsername(event.target.value)} required maxLength={256} />
                      <Input label={t('accounts.externalPassword')} type="password" autoComplete="current-password" value={externalPassword} onChange={(event) => setExternalPassword(event.target.value)} required maxLength={4096} />
                      {selectedService === 'elyby' && <Input label={t('accounts.externalTotp')} helperText={t('accounts.externalTotpHint')} inputMode="numeric" autoComplete="one-time-code" value={externalTotp} onChange={(event) => setExternalTotp(event.target.value.replace(/\D/g, '').slice(0, 8))} maxLength={8} />}
                      <p className="text-[10px] text-slate-500 leading-relaxed">{t('accounts.externalSecurity')}</p>
                      <Button type="submit" variant="primary" loading={externalBusy} disabled={!externalUsername.trim() || !externalPassword} icon={<KeyRound className="w-4 h-4" />} className="w-full">{t('accounts.externalLogin')}</Button>
                    </form>
                  </>
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </section>
      </div>

      <Modal
        isOpen={Boolean(accountToLogout)}
        onClose={() => setAccountToLogout(null)}
        title={t('accounts.logout')}
        maxWidth="sm"
        footer={<>
          <Button variant="ghost" size="sm" onClick={() => setAccountToLogout(null)}>{t('common.cancel')}</Button>
          <Button variant="danger" size="sm" onClick={handleLogout}>{t('accounts.logout')}</Button>
        </>}
      >
        <p className="text-xs text-slate-300">{t('accounts.confirmLogout', { name: accountToLogout?.username })}</p>
      </Modal>

      <Modal
        isOpen={Boolean(pendingProfiles)}
        onClose={() => setPendingProfiles(null)}
        title={t('accounts.chooseProfile')}
        subtitle={selectedService === 'elyby' || selectedService === 'littleskin' ? getServiceName(selectedService) : undefined}
        maxWidth="sm"
      >
        <div className="space-y-2">
          {pendingProfiles?.choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              disabled={selectingProfileId !== null}
              onClick={() => handlePickExternalProfile(choice)}
              className="w-full flex items-center gap-3 rounded-xl border border-slate-700 bg-slate-950/50 p-3 text-left hover:border-blue-500/60 hover:bg-blue-950/20 disabled:opacity-60 transition-colors"
            >
              <span className="w-9 h-9 rounded-lg bg-slate-800 flex items-center justify-center"><CircleUserRound className="w-5 h-5 text-slate-300" /></span>
              <span className="flex-1"><span className="block text-sm font-semibold text-white">{choice.name}</span><span className="block text-[10px] text-slate-500">{choice.id}</span></span>
              {selectingProfileId === choice.id ? <Loader2 className="w-4 h-4 animate-spin text-blue-400" /> : <Check className="w-4 h-4 text-slate-500" />}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
};

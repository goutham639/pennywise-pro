import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, CheckCheck, ChevronDown, LogOut, Menu, Moon, Settings, Snowflake, Sun } from 'lucide-react';
import { toggleFestiveMode, useFestiveMode } from '../../utils/festive';
import type { AppMode, PortalNotification, UserProfile } from '../../types';
import { formatDisplayName, formatFirstName, formatShortDate } from '../../utils/finance';
import { useTopBar } from './TopBarContext';
import { localizeNotificationMessage, localizeNotificationTitle } from '../../utils/notificationText';
import { ConfirmDialog } from '../shared/UiPrimitives';

export interface HeaderProps {
  mode: AppMode;
  currentUser: UserProfile;
  isAdmin: boolean;
  darkMode: boolean;
  notificationsOpen: boolean;
  notifications: PortalNotification[];
  unreadNotifCount: number;
  onOpenMobileMenu: () => void;
  onToggleNotifications: () => void;
  onOpenNotifications: () => void;
  onCloseNotifications: () => void;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onMarkAllNotificationsRead: () => Promise<void>;
  onToggleDarkMode: () => void;
  onNavigate: (section: string) => void;
  onLogout: () => void;
}

export function Header({
  mode,
  currentUser,
  isAdmin,
  darkMode,
  notificationsOpen,
  notifications,
  unreadNotifCount,
  onOpenMobileMenu,
  onToggleNotifications,
  onOpenNotifications,
  onCloseNotifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onToggleDarkMode,
  onNavigate,
  onLogout,
}: HeaderProps) {
  const { title } = useTopBar();
  const { t, i18n } = useTranslation();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [signOutModalOpen, setSignOutModalOpen] = useState(false);
  const festive = useFestiveMode();

  const currentLang = i18n.language ? (i18n.language.startsWith('fr') ? 'fr' : 'en') : 'en';

  const handleLanguageChange = (lng: 'en' | 'fr') => {
    i18n.changeLanguage(lng);
    localStorage.setItem('pennywise-pro-lng', lng);
  };

  const userMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!userMenuOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [userMenuOpen]);

  // Close the notifications panel on any click outside it, or on Escape.
  // (A fixed full-screen overlay doesn't work here: the header's backdrop-blur
  // makes it a containing block, so the overlay only covered the header strip.)
  const notifRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notificationsOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        onCloseNotifications();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseNotifications();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [notificationsOpen, onCloseNotifications]);

  const firstName = formatFirstName(currentUser.full_name, currentUser.email);
  const displayName = formatDisplayName(currentUser.full_name, currentUser.email);
  const initial = (firstName || currentUser.email).slice(0, 1).toUpperCase();

  return (
    <header className="no-print sticky top-0 z-25 flex h-16 shrink-0 items-center justify-between gap-4 border-b border-[#E5E1D8] bg-white/95 px-4 backdrop-blur sm:px-8 dark:border-[#223A34] dark:bg-[#132420]/95">
      <span aria-hidden="true" className="penny-festive-ribbon" />
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label={t('shell.header.openNav')}
          className="rounded-lg p-2 text-[#56615C] hover:bg-[#F7F5EF] lg:hidden dark:text-[#A5B9A5] dark:hover:bg-[#192F2A] shrink-0"
        >
          <Menu className="h-5 w-5" />
        </button>
        {title && (
          <h1 className="font-display text-[20px] sm:text-[22px] font-semibold leading-tight tracking-tight text-[#173D35] dark:text-[#F4F2EC] truncate">
            {title}
          </h1>
        )}
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {mode === 'demo' && (
          <span className="hidden text-xs font-medium text-[#9C6F1E] md:inline dark:text-[#D9B66F] whitespace-nowrap">
            {t('shell.header.demoMode')}
          </span>
        )}

        {/* Client Notifications Bell + Interactive Popover */}
        {!isAdmin && (
          <div ref={notifRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setUserMenuOpen(false);
                onToggleNotifications();
              }}
              aria-label={t('shell.header.openNotif')}
              aria-expanded={notificationsOpen}
              className="relative rounded-xl border border-[#E5E1D8] p-2 text-[#56615C] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] dark:border-[#223A34] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC]"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#C95A49] px-1 tabular-nums text-[10px] font-semibold text-white tabular-nums">
                  {unreadNotifCount}
                </span>
              )}
            </button>

            {notificationsOpen && (
              <>
                <div className="penny-pop-in absolute right-0 z-40 mt-2 w-80 sm:w-96 rounded-2xl border border-[#E5E1D8] bg-white shadow-xl dark:border-[#223A34] dark:bg-[#132420]">
                  <div className="flex items-center justify-between border-b border-[#EFECE3] px-4 py-3 dark:border-[#1E352F]">
                    <div>
                      <p className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                        {t('shell.header.notifications')}
                      </p>
                      <p className="text-[11px] text-[#6B7671] dark:text-[#A5B9A5]">
                        {unreadNotifCount > 0
                          ? unreadNotifCount === 1
                            ? t('shell.header.unreadUpdateOne')
                            : t('shell.header.unreadUpdates', { count: unreadNotifCount })
                          : t('shell.header.allCaughtUp')}
                      </p>
                    </div>
                    {unreadNotifCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void onMarkAllNotificationsRead()}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#173D35] hover:underline dark:text-[#D9B66F]"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        {t('shell.header.markAllRead')}
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                    {notifications.length === 0 ? (
                      <div className="p-5 text-center text-xs text-[#56615C] dark:text-[#A5B9A5]">
                        {t('shell.header.noNotifications')}
                      </div>
                    ) : (
                      notifications.slice(0, 8).map((notif) => (
                        <div
                          key={notif.id}
                          className={`p-4 transition-colors ${
                            notif.is_read
                              ? 'bg-white dark:bg-[#132420]'
                              : 'bg-[#FAF8F4] dark:bg-[#172B26]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                              {localizeNotificationTitle(notif.title, t)}
                            </p>
                            {!notif.is_read && (
                              <button
                                type="button"
                                onClick={() => void onMarkNotificationRead(notif.id)}
                                className="text-[11px] font-medium text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap shrink-0"
                              >
                                {t('shell.header.markRead')}
                              </button>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-[#56615C] dark:text-[#B3C1BA]">
                            {localizeNotificationMessage(notif.message, t, notif.title)}
                          </p>
                          <div className="mt-2 flex items-center justify-between text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
                            <span className="tabular-nums tabular-nums">
                              {formatShortDate(notif.created_at)}
                            </span>
                            {notif.type === 'missing_document_request' ? (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!notif.is_read) void onMarkNotificationRead(notif.id);
                                  onNavigate('documents');
                                }}
                                className="font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                              >
                                {t('shell.header.uploadDoc')}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!notif.is_read) void onMarkNotificationRead(notif.id);
                                  onNavigate('appointments');
                                }}
                                className="font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                              >
                                {t('shell.header.viewAppointments')}
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="border-t border-[#EFECE3] px-4 py-2.5 text-center dark:border-[#1E352F]">
                    <button
                      type="button"
                      onClick={() => onNavigate('settings')}
                      className="text-xs font-medium text-[#173D35] hover:underline dark:text-[#D9B66F]"
                    >
                      {t('shell.header.manageNotifSettings')}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* Compact EN | FR Segmented Toggle */}
        <div className="inline-flex items-center rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] p-0.5 text-xs font-semibold dark:border-[#223A34] dark:bg-[#0E1C18]">
          <button
            type="button"
            onClick={() => handleLanguageChange('en')}
            className={`rounded-lg px-2 py-1 transition-colors ${
              currentLang === 'en'
                ? 'bg-[#173D35] text-white shadow-sm dark:bg-[#2A6B5C] dark:text-white'
                : 'text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
            }`}
            aria-label={t('shell.header.switchToEnglish')}
          >
            EN
          </button>
          <span className="px-0.5 text-[#C2BCB0] dark:text-[#2A463F]">|</span>
          <button
            type="button"
            onClick={() => handleLanguageChange('fr')}
            className={`rounded-lg px-2 py-1 transition-colors ${
              currentLang === 'fr'
                ? 'bg-[#173D35] text-white shadow-sm dark:bg-[#2A6B5C] dark:text-white'
                : 'text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
            }`}
            aria-label={t('shell.header.switchToFrench')}
          >
            FR
          </button>
        </div>

        <button
          type="button"
          onClick={toggleFestiveMode}
          aria-label={festive ? t('shell.festive.turnOff') : t('shell.festive.turnOn')}
          aria-pressed={festive}
          title={festive ? t('shell.festive.turnOff') : t('shell.festive.turnOn')}
          className={`rounded-xl border p-2 transition-colors ${
            festive
              ? 'border-[#E8C4C9] bg-[#FBF1F2] text-[#9B1B30] hover:bg-[#F6E3E6] dark:border-[#5A2A33] dark:bg-[#2A1519] dark:text-[#F0A3AE] dark:hover:bg-[#351B20]'
              : 'border-[#E5E1D8] text-[#56615C] hover:bg-[#F7F5EF] hover:text-[#173D35] dark:border-[#223A34] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC]'
          }`}
        >
          <Snowflake className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={t('shell.header.toggleTheme')}
          className="rounded-xl border border-[#E5E1D8] p-2 text-[#56615C] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] dark:border-[#223A34] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC]"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        {/* User Chip + Account Dropdown Menu */}
        <div ref={userMenuRef} className="relative">
          <button
            type="button"
            onClick={() => {
              if (notificationsOpen) onCloseNotifications();
              setUserMenuOpen((prev) => !prev);
            }}
            aria-label={t('shell.header.openAccount')}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            className="inline-flex items-center gap-2 rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#223A34] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:hover:bg-[#192F2A] whitespace-nowrap shrink-0"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#173D35] font-display text-[11px] font-bold text-white dark:bg-[#2A6B5C]">
              {initial}
            </span>
            <span className="hidden sm:inline max-w-[110px] truncate">{firstName}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[#6B7671] transition-transform dark:text-[#A5B9A5] ${
                userMenuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {userMenuOpen && (
            <>
              <div
                role="menu"
                aria-label={t('shell.header.accountMenu')}
                className="penny-pop-in absolute right-0 z-40 mt-2 w-56 rounded-2xl border border-[#E5E1D8] bg-white py-1.5 shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
              >
                <div className="border-b border-[#EFECE3] px-3.5 py-2.5 dark:border-[#1E352F]">
                  <p className="truncate text-xs font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                    {displayName}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-[#6B7671] dark:text-[#A5B9A5]">
                    {currentUser.email}
                  </p>
                </div>

                <div className="p-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onNavigate('settings');
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] dark:text-[#E5ECE6] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC]"
                  >
                    <Settings className="h-3.5 w-3.5 text-[#6B7671] dark:text-[#86A092]" />
                    <span>{t('shell.header.profileAndSettings')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      if (!isAdmin) {
                        onOpenNotifications();
                      } else {
                        onNavigate('settings');
                      }
                    }}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] dark:text-[#E5ECE6] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Bell className="h-3.5 w-3.5 text-[#6B7671] dark:text-[#86A092]" />
                      <span>{t('shell.header.notifications')}</span>
                    </span>
                    {!isAdmin && unreadNotifCount > 0 && (
                      <span className="tabular-nums text-[11px] font-semibold tabular-nums text-[#C95A49] dark:text-[#F4A28C]">
                        {unreadNotifCount}
                      </span>
                    )}
                  </button>
                </div>

                <div className="border-t border-[#EFECE3] p-1 dark:border-[#1E352F]">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setSignOutModalOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#56615C] transition-colors hover:bg-[#FDF3F0] hover:text-[#B84C35] dark:text-[#A5B9A5] dark:hover:bg-[#2F1814] dark:hover:text-[#F4A28C]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{t('shell.header.signOut')}</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={signOutModalOpen}
        title={t('shell.header.signOutConfirmTitle')}
        description={t('shell.header.signOutConfirmDesc')}
        confirmLabel={t('shell.header.signOut')}
        cancelLabel={t('shell.header.cancel')}
        onCancel={() => setSignOutModalOpen(false)}
        onConfirm={() => {
          setSignOutModalOpen(false);
          onLogout();
        }}
      />
    </header>
  );
}

export default Header;

import React from 'react';
import { useTranslation } from 'react-i18next';
import { PanelLeftClose, PanelLeftOpen, Users, X } from 'lucide-react';
import type { AppMode } from '../../types';
import { BrandMark } from '../shared/UiPrimitives';

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export interface SidebarProps {
  mode: AppMode;
  isAdmin: boolean;
  navItems: NavItem[];
  activeNav: string;
  collapsed: boolean;
  mobileMenuOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobileMenu: () => void;
  onSelectNav: (navId: string) => void;
  onSwitchDemoRole: () => void;
}

const TOOLTIP_CLASSES =
  'pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 rounded-lg bg-[#173D35] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 whitespace-nowrap dark:bg-[#F4F2EC] dark:text-[#122621]';

export function Sidebar({
  mode,
  isAdmin,
  navItems,
  activeNav,
  collapsed,
  mobileMenuOpen,
  onToggleCollapse,
  onCloseMobileMenu,
  onSelectNav,
  onSwitchDemoRole,
}: SidebarProps) {
  const { t } = useTranslation();

  const renderSidebarContent = (isCollapsed: boolean, isMobileDrawer: boolean) => {
    const demoSwitchLabel = isAdmin
      ? t('shell.sidebar.switchToDemoClient')
      : t('shell.sidebar.switchToDemoAdmin');
    const collapseLabel = isCollapsed
      ? t('shell.sidebar.expandSidebar')
      : t('shell.sidebar.collapseSidebar');

    return (
      <div className="flex h-full flex-col">
        {/* Brand Header */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-[#E5E1D8] dark:border-[#223A34] ${
            isCollapsed ? 'justify-center px-2' : 'justify-between px-5'
          }`}
        >
          <div className="group relative flex items-center gap-2.5 whitespace-nowrap">
            <BrandMark className="h-8 w-8 shrink-0" />
            {!isCollapsed && (
              <div className="leading-tight">
                <span className="block font-display text-base font-bold tracking-tight text-[#173D35] dark:text-[#F4F2EC]">
                  PennyWise Pro
                </span>
              </div>
            )}
            {isCollapsed && (
              <span role="tooltip" className={TOOLTIP_CLASSES}>
                PennyWise Pro
              </span>
            )}
          </div>
          {isMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobileMenu}
              aria-label={t('shell.sidebar.closeNav')}
              className="rounded-lg p-1 text-[#56615C] hover:bg-[#F7F5EF] lg:hidden dark:text-[#A5B9A5] dark:hover:bg-[#192F2A]"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav
          className={`flex-1 space-y-1 py-4 ${
            isCollapsed ? 'overflow-visible px-2' : 'overflow-y-auto px-3'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav === item.id;
            const hasBadge = typeof item.badge === 'number' && item.badge > 0;
            const tooltipLabel = hasBadge ? `${item.label} (${item.badge})` : item.label;

            return (
              <button
                key={item.id}
                type="button"
                aria-label={item.label}
                onClick={() => onSelectNav(item.id)}
                className={`group relative flex w-full items-center rounded-xl py-2.5 text-sm font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173D35] dark:focus-visible:outline-[#D9B66F] ${
                  isCollapsed ? 'justify-center px-0' : 'justify-between px-3'
                } ${
                  active
                    ? 'bg-[#173D35] text-white shadow-[0_2px_8px_rgba(23,61,53,0.18)] dark:bg-[#D9B66F] dark:text-[#122621]'
                    : 'text-[#394540] hover:bg-[#F7F5EF] hover:text-[#173D35] dark:text-[#C5D2C7] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#D9B66F] dark:text-[#122621]' : 'text-[#73827B] dark:text-[#86A092]'
                    }`}
                  />
                  {!isCollapsed && <span>{item.label}</span>}
                </span>

                {!isCollapsed && hasBadge && (
                  <span className="tabular-nums text-xs font-semibold tabular-nums opacity-90">{item.badge}</span>
                )}

                {isCollapsed && hasBadge && (
                  <span
                    aria-hidden="true"
                    className={`absolute right-2.5 top-2 h-1.5 w-1.5 rounded-full ${
                      active ? 'bg-[#D9B66F] dark:bg-[#122621]' : 'bg-[#C95A49]'
                    }`}
                  />
                )}

                {isCollapsed && (
                  <span role="tooltip" className={TOOLTIP_CLASSES}>
                    {tooltipLabel}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Footer Controls */}
        {(mode === 'demo' || !isMobileDrawer) && (
          <div className={`shrink-0 space-y-1 border-t border-[#E5E1D8] dark:border-[#223A34] ${isCollapsed ? 'p-2' : 'p-3'}`}>
            {mode === 'demo' && (
              <button
                type="button"
                aria-label={demoSwitchLabel}
                onClick={onSwitchDemoRole}
                className={`group relative flex w-full items-center rounded-xl py-2 text-xs font-semibold text-[#173D35] transition-colors hover:bg-[#F4F8F4] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173D35] dark:text-[#D9B66F] dark:hover:bg-[#192F2A] dark:focus-visible:outline-[#D9B66F] whitespace-nowrap ${
                  isCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                }`}
              >
                <Users className="h-4 w-4 shrink-0" />
                {!isCollapsed && <span>{demoSwitchLabel}</span>}
                {isCollapsed && (
                  <span role="tooltip" className={TOOLTIP_CLASSES}>
                    {demoSwitchLabel}
                  </span>
                )}
              </button>
            )}

            {!isMobileDrawer && (
              <button
                type="button"
                aria-label={collapseLabel}
                aria-expanded={!isCollapsed}
                onClick={onToggleCollapse}
                className={`group relative flex w-full items-center rounded-xl py-2 text-xs font-medium text-[#56615C] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC] dark:focus-visible:outline-[#D9B66F] whitespace-nowrap ${
                  isCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                }`}
              >
                {isCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4 shrink-0" />
                ) : (
                  <PanelLeftClose className="h-4 w-4 shrink-0" />
                )}
                {!isCollapsed && <span>{t('shell.sidebar.collapse')}</span>}
                {isCollapsed && (
                  <span role="tooltip" className={TOOLTIP_CLASSES}>
                    {collapseLabel}
                  </span>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-30 hidden border-r border-[#E5E1D8] bg-white transition-[width] duration-200 lg:block dark:border-[#223A34] dark:bg-[#132420] ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        {renderSidebarContent(collapsed, false)}
      </aside>

      {/* Mobile Sidebar Drawer (Always Expanded) */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-[#0A1613]/60 backdrop-blur-[1px]"
            onClick={onCloseMobileMenu}
          />
          <aside className="fixed inset-y-0 left-0 w-60 border-r border-[#E5E1D8] bg-white shadow-2xl dark:border-[#223A34] dark:bg-[#132420]">
            {renderSidebarContent(false, true)}
          </aside>
        </div>
      )}
    </>
  );
}

export default Sidebar;

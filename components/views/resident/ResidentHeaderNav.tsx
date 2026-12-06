import React from 'react';
import { HelpCircle, LogOut } from 'lucide-react';
import type { Apartment, Building, Resident, UserProfile } from '../../../types';
import NotificationBell from '../../common/NotificationBell';
import LanguageToggle from '../../common/LanguageToggle';
import BrandLogo from '../../common/BrandLogo';
import { useI18n } from '../../../hooks/useI18n';
import type { ResidentMembership, ResidentTab } from './residentTypes';

interface ResidentHeaderNavProps {
  userProfile: UserProfile | null;
  currentResident: Resident;
  currentApartment?: Apartment;
  activeBuilding: Building;
  residentMemberships: ResidentMembership[];
  isOwnerResident: boolean;
  activeTab: ResidentTab;
  unvotedResolutionsCount: number;
  requestsCount: number;
  onSelectBuilding: (buildingId: string) => void;
  onSelectTab: (tab: ResidentTab) => void;
  onOpenPasswordModal: () => void;
  onOpenHelp: () => void;
  onLogout: () => void;
}

/** Top bar, temporary-password banner, and horizontal feature navigation for the Resident Portal. */
const ResidentHeaderNav: React.FC<ResidentHeaderNavProps> = ({
  userProfile,
  currentResident,
  currentApartment,
  activeBuilding,
  residentMemberships,
  isOwnerResident,
  activeTab,
  unvotedResolutionsCount,
  requestsCount,
  onSelectBuilding,
  onSelectTab,
  onOpenPasswordModal,
  onOpenHelp,
  onLogout,
}) => {
  const { t, tr } = useI18n();

  return (
    <>
    {/* Top Navbar */}
    <nav className="bg-slate-900 text-white shadow-sm">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex justify-between h-16 items-center gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo variant="lockup" theme="dark" size="xs" />
            <span
              className={`hidden sm:inline-flex text-xs px-2.5 py-0.5 rounded-full font-bold whitespace-nowrap ${
                isOwnerResident
                  ? 'bg-emerald-600/30 text-emerald-200 border border-emerald-500/40'
                  : 'bg-sky-600/30 text-sky-200 border border-sky-500/40'
              }`}
            >
              {isOwnerResident ? t('residentPortal.ownerBadge') : t('residentPortal.tenantBadge')}
            </span>
            {residentMemberships.length > 1 ? (
              <select
                aria-label={tr('Changer de résidence', 'تغيير الإقامة')}
                value={activeBuilding?.id || ''}
                onChange={(e) => onSelectBuilding(e.target.value)}
                className="text-xs bg-slate-800 text-slate-100 border border-slate-700 rounded-lg px-2 py-1.5 min-h-[36px] font-medium focus:outline-none focus:ring-2 focus:ring-teal-500 max-w-[140px] sm:max-w-none truncate"
              >
                {residentMemberships.map((m) => (
                  <option key={m.building.id} value={m.building.id}>
                    {m.building.name}
                  </option>
                ))}
              </select>
            ) : (
              activeBuilding && (
                <span className="text-xs text-slate-300 font-medium hidden md:inline truncate">
                  • {activeBuilding.name}
                  {currentApartment
                    ? ` (${t('residentPortal.lotLabel', { number: currentApartment.number })})`
                    : ''}
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <span className="text-xs sm:text-sm text-slate-300 hidden md:inline">
              <strong>{currentResident?.name || userProfile?.displayName}</strong>
            </span>

            <button
              type="button"
              onClick={onOpenPasswordModal}
              aria-label={t('residentPortal.passwordBtn')}
              className="inline-flex items-center justify-center gap-1 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-2 sm:px-2.5 py-1.5 min-w-[36px] min-h-[36px] rounded-lg border border-slate-700 font-medium"
              title={t('residentPortal.passwordBtn')}
            >
              <span aria-hidden="true">🔑</span>
              <span className="hidden sm:inline">{t('residentPortal.passwordBtn')}</span>
            </button>

            <button
              type="button"
              onClick={onOpenHelp}
              aria-label={tr('Guide Résident', 'دليل الساكن')}
              className="inline-flex items-center justify-center gap-1 text-xs bg-slate-800 hover:bg-slate-700 text-teal-200 px-2 sm:px-2.5 py-1.5 min-w-[36px] min-h-[36px] rounded-lg border border-slate-700 font-bold"
            >
              <HelpCircle className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{tr('Aide', 'مساعدة')}</span>
            </button>

            <NotificationBell />

            <LanguageToggle variant="dark" compactMobile />

            <button
              type="button"
              onClick={onLogout}
              aria-label={t('header.logout')}
              className="inline-flex items-center justify-center gap-1.5 text-xs text-rose-400 hover:text-rose-200 hover:bg-slate-800 transition-colors font-semibold px-2 min-w-[36px] min-h-[36px] rounded-lg"
            >
              <LogOut className="w-4 h-4 shrink-0 sm:hidden" />
              <span className="hidden sm:inline">{t('header.logout')}</span>
            </button>
          </div>
        </div>
      </div>
    </nav>

    {/* First-Login Temporary Password Notice */}
    {userProfile?.mustChangePassword && (
      <div className="bg-amber-50 border-b border-amber-200 px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="text-xs text-amber-950">
            <span className="font-bold">🔐 {t('residentPortal.tempPasswordTitle')}</span>{' '}
            {t('residentPortal.tempPasswordDesc')}
          </div>
          <button
            type="button"
            onClick={onOpenPasswordModal}
            className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
          >
            {t('residentPortal.customizePasswordBtn')}
          </button>
        </div>
      </div>
    )}

    {/* Sub Navigation Bar for Resident Features */}
    <div className="bg-white border-b border-slate-200 sticky top-0 z-10 shadow-xs">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-1.5 sm:gap-3 overflow-x-auto no-scrollbar py-2.5">
          <button
            onClick={() => onSelectTab('overview')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
              activeTab === 'overview'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>🏠</span>
            <span>{t('residentPortal.tabOverview')}</span>
          </button>

          {isOwnerResident && (
            <button
              onClick={() => onSelectTab('voting')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'voting'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <span>🗳️</span>
              <span>{t('residentPortal.tabAg')}</span>
              {unvotedResolutionsCount > 0 ? (
                <span className="text-[10px] bg-emerald-500 text-white px-2 py-0.5 rounded-full font-bold animate-pulse">
                  {unvotedResolutionsCount}
                </span>
              ) : (
                <span className="text-[10px] bg-teal-100 text-teal-800 px-1.5 py-0.2 rounded font-bold">
                  AG
                </span>
              )}
            </button>
          )}

          <button
            onClick={() => onSelectTab('maintenance')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
              activeTab === 'maintenance'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>🔧</span>
            <span>{t('residentPortal.tabMaintenance')}</span>
            <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded font-bold">
              {requestsCount}
            </span>
          </button>

          <button
            onClick={() => onSelectTab('chat')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
              activeTab === 'chat'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>💬</span>
            <span>{t('residentPortal.tabChat')}</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
          </button>

          <button
            onClick={() => onSelectTab('providers')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
              activeTab === 'providers'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <span>🛠️</span>
            <span>{t('sidebar.prestataires')}</span>
            <span className="text-[10px] bg-rose-100 text-rose-700 px-1.5 py-0.2 rounded font-bold">
              24/7
            </span>
          </button>
        </div>
      </div>
    </div>
    </>
  );
};

export default ResidentHeaderNav;

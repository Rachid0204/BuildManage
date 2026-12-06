import React from 'react';
import { useI18n } from '../../../hooks/useI18n';
import type { ResidentTab } from './residentTypes';

interface ResidentMobileNavProps {
  isOwnerResident: boolean;
  activeTab: ResidentTab;
  unvotedResolutionsCount: number;
  onSelectTab: (tab: ResidentTab) => void;
}

/** Fixed mobile bottom tab bar (< md) for the Resident Portal. */
const ResidentMobileNav: React.FC<ResidentMobileNavProps> = ({
  isOwnerResident,
  activeTab,
  unvotedResolutionsCount,
  onSelectTab,
}) => {
  const { t, tr } = useI18n();

  return (
    <>
    {/* Fixed Mobile Bottom Navigation Bar (< md) */}
    <nav
      aria-label={tr('Navigation mobile copropriétaire', 'تنقل الجوال للمالك المشترك')}
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 shadow-lg pb-safe"
    >
      <div className={`grid ${isOwnerResident ? 'grid-cols-5' : 'grid-cols-4'} h-16`}>
        <button
          type="button"
          onClick={() => onSelectTab('overview')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
            activeTab === 'overview' ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <span className="text-base leading-none">🏠</span>
          <span className="truncate max-w-[56px]">{t('residentPortal.mobileHome')}</span>
        </button>

        {isOwnerResident && (
          <button
            type="button"
            onClick={() => onSelectTab('voting')}
            className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
              activeTab === 'voting' ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <span className="text-base leading-none">🗳️</span>
            <span className="truncate max-w-[56px]">{t('residentPortal.mobileAg')}</span>
            {unvotedResolutionsCount > 0 && (
              <span className="absolute top-1.5 end-2.5 w-2 h-2 rounded-full bg-emerald-500"></span>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => onSelectTab('maintenance')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
            activeTab === 'maintenance' ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <span className="text-base leading-none">🔧</span>
          <span className="truncate max-w-[56px]">{t('residentPortal.mobileMaintenance')}</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('chat')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
            activeTab === 'chat' ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <span className="text-base leading-none">💬</span>
          <span className="truncate max-w-[56px]">{t('residentPortal.mobileChat')}</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('providers')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition-colors ${
            activeTab === 'providers' ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          <span className="text-base leading-none">🛠️</span>
          <span className="truncate max-w-[56px]">{tr('Services', 'الخدمات')}</span>
        </button>
      </div>
    </nav>
    </>
  );
};

export default ResidentMobileNav;

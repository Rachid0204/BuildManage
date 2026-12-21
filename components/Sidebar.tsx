import React from 'react';
import type { Building, Syndic } from '../types';
import { useI18n } from '../hooks/useI18n';
import {
  PLAN_CATALOG,
  SUBSCRIPTION_TRIAL_DAYS,
  getEffectiveSubscriptionStatus,
} from '../utils/subscriptionPolicy';
import {
  DashboardIcon,
  ResidentsIcon,
  ApartmentsIcon,
  AnnouncementsIcon,
  DocumentsIcon,
  FinancialsIcon,
  BuildingsIcon,
  WrenchIcon,
  SettingsIcon,
  AGIcon,
  PrestatairesIcon,
  ChatIcon,
} from './icons/IconComponents';
import BrandLogo from './common/BrandLogo';

type View =
  | 'dashboard'
  | 'residents'
  | 'apartments'
  | 'announcements'
  | 'documents'
  | 'financials'
  | 'buildings'
  | 'maintenance'
  | 'ag'
  | 'prestataires'
  | 'chat'
  | 'settings'
  | 'help';

interface SidebarProps {
  syndic: Syndic;
  activeView: View;
  onViewChange: (view: View) => void;
  selectedBuilding: Building | null;
  onBuildingChange: (building: Building) => void;
  isOpen?: boolean;
  onClose?: () => void;
}

type SidebarGroupKey = 'pilotage' | 'finances' | 'copropriete' | 'gouvernance';

const SIDEBAR_GROUP_KEYS: readonly SidebarGroupKey[] = [
  'pilotage',
  'finances',
  'copropriete',
  'gouvernance',
];

export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'syndicunion.sidebar.collapsedGroups';

function readCollapsedSidebarGroups(): SidebarGroupKey[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return SIDEBAR_GROUP_KEYS.filter((key) => parsed.includes(key));
  } catch {
    return [];
  }
}

function writeCollapsedSidebarGroups(keys: SidebarGroupKey[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, JSON.stringify(keys));
  } catch {
    // Storage may be unavailable (private mode / quota); collapse state is cosmetic.
  }
}

const NavLink: React.FC<{
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
  disabled?: boolean;
}> = ({ icon, label, isActive, onClick, disabled }) => {
  return (
    <button
      type="button"
      onClick={() => {
        if (!disabled) onClick();
      }}
      disabled={disabled}
      className={`w-full flex items-center px-3.5 py-2.5 lg:py-2 min-h-[44px] lg:min-h-[38px] text-sm font-medium transition-colors duration-150 rounded-lg text-start ${
        isActive
          ? 'text-white bg-primary-700 shadow-xs'
          : 'text-primary-100 hover:bg-primary-800'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
    >
      <span className="me-3 shrink-0">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
};

function parseSubscriptionExpiryMs(raw?: string): number {
  const trimmed = (raw || '').trim();
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? `${trimmed}T23:59:59.999Z`
    : trimmed;
  return Date.parse(normalized);
}

const SubscriptionFooterWidget: React.FC<{
  syndic: Syndic;
  onManageClick: () => void;
}> = ({ syndic, onManageClick }) => {
  const { t, tr, language } = useI18n();
  const effectiveStatus = getEffectiveSubscriptionStatus(syndic);
  const expiryMs = parseSubscriptionExpiryMs(syndic.subscriptionExpiry);
  const daysLeft = Number.isFinite(expiryMs)
    ? Math.max(0, Math.ceil((expiryMs - Date.now()) / 86_400_000))
    : 0;
  const planMeta = PLAN_CATALOG[syndic.subscriptionPlan];
  const planName = planMeta
    ? language === 'ar'
      ? planMeta.nameAr
      : planMeta.nameFr
    : syndic.subscriptionPlan;

  if (effectiveStatus === 'expired' || effectiveStatus === 'cancelled') {
    return (
      <button
        type="button"
        onClick={onManageClick}
        className="mt-auto px-4 py-3 bg-rose-950/70 hover:bg-rose-950/90 border border-rose-500/30 rounded-lg mx-3 mb-4 text-start transition-colors"
      >
        <div className="flex justify-between items-center">
          <span className="text-xs font-semibold text-rose-200 uppercase tracking-wider">
            {effectiveStatus === 'cancelled'
              ? tr('Compte suspendu', 'حساب معلق')
              : tr('Abonnement expiré', 'انتهى الاشتراك')}
          </span>
          <span className="text-[11px] font-bold text-rose-300">
            {planName}
          </span>
        </div>
        <p className="text-[11px] text-rose-200/90 font-semibold mt-1">
          {effectiveStatus === 'cancelled'
            ? tr('Contacter le support →', 'التواصل مع الدعم ←')
            : tr('Renouveler / Payer →', 'تجديد / دفع الاشتراك ←')}
        </p>
      </button>
    );
  }

  if (effectiveStatus === 'active') {
    const isRenewSoon = daysLeft <= 15;
    const progressPct = Math.max(8, Math.min(100, (daysLeft / 365) * 100));
    return (
      <button
        type="button"
        onClick={onManageClick}
        className="mt-auto px-4 py-3 bg-slate-950/60 hover:bg-slate-950/80 border border-slate-800 rounded-lg mx-3 mb-3 text-start transition-colors"
      >
        <div className="flex justify-between items-center mb-1.5">
          <span className="text-xs font-semibold text-teal-300 uppercase tracking-wider">
            {tr('Forfait', 'باقة')} {planName}
          </span>
          <span className="text-xs font-mono font-bold text-white">
            {daysLeft}
            {tr('j', 'ي')}
          </span>
        </div>
        <div className="w-full bg-slate-800 rounded-full h-1.5">
          <div
            className={`${isRenewSoon ? 'bg-amber-400' : 'bg-emerald-500'} h-1.5 rounded-full transition-all duration-500`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <p className="text-[11px] text-slate-300 mt-1.5">
          {t('subscription.expiresOn', {
            date: Number.isFinite(expiryMs)
              ? new Date(expiryMs).toLocaleDateString(
                  language === 'ar' ? 'ar-MA' : 'fr-MA'
                )
              : '—',
          })}
        </p>
        <p className="text-[10px] text-teal-300 font-semibold mt-1">
          {tr('Mes factures PDF · Renouveler / Payer →', 'الفواتير PDF · تجديد / دفع الاشتراك ←')}
        </p>
      </button>
    );
  }

  const percentage = Math.max(
    0,
    Math.min(100, (daysLeft / SUBSCRIPTION_TRIAL_DAYS) * 100)
  );
  let barColor = 'bg-emerald-500';
  if (daysLeft <= 7) barColor = 'bg-rose-500';
  else if (daysLeft <= 14) barColor = 'bg-amber-400';

  return (
    <button
      type="button"
      onClick={onManageClick}
      className="mt-auto px-4 py-3 bg-slate-950/60 hover:bg-slate-950/80 border border-slate-800 rounded-lg mx-3 mb-3 text-start transition-colors"
    >
      <div className="flex justify-between items-center mb-1.5">
        <span className="text-xs font-semibold text-primary-100 uppercase tracking-wider">
          {t('subscription.trial')}
        </span>
        <span className="text-xs font-mono font-bold text-white">
          {daysLeft}
          {tr('j', 'ي')}
        </span>
      </div>
      <div className="w-full bg-primary-900 rounded-full h-2">
        <div
          className={`${barColor} h-2 rounded-full transition-all duration-500`}
          style={{ width: `${percentage}%` }}
        />
      </div>
      <p className="text-[11px] text-primary-200 mt-1.5 text-center">
        {t('subscription.daysLeft', { count: String(daysLeft) })}
      </p>
      <p className="text-[10px] text-teal-300 font-semibold mt-1 text-center">
        {tr('Mes factures PDF · Renouveler / Payer →', 'الفواتير PDF · تجديد / دفع الاشتراك ←')}
      </p>
    </button>
  );
};

const Sidebar: React.FC<SidebarProps> = ({
  syndic,
  activeView,
  onViewChange,
  selectedBuilding,
  onBuildingChange,
  isOpen = false,
  onClose,
}) => {
  const { t, tr } = useI18n();
  const [collapsedGroups, setCollapsedGroups] = React.useState<SidebarGroupKey[]>(
    readCollapsedSidebarGroups
  );

  const updateCollapsedGroups = React.useCallback(
    (updater: (prev: SidebarGroupKey[]) => SidebarGroupKey[]) => {
      setCollapsedGroups((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        writeCollapsedSidebarGroups(next);
        return next;
      });
    },
    []
  );

  const toggleGroup = (key: SidebarGroupKey) => {
    updateCollapsedGroups((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const navGroups: Array<{
    key: SidebarGroupKey;
    title: string;
    items: Array<{
      id: View;
      label: string;
      icon: React.ReactNode;
      requiresBuilding: boolean;
    }>;
  }> = [
    {
      key: 'pilotage',
      title: tr('Pilotage', 'القيادة'),
      items: [
        {
          id: 'dashboard',
          label: t('sidebar.dashboard'),
          icon: <DashboardIcon />,
          requiresBuilding: true,
        },
        {
          id: 'buildings',
          label: t('sidebar.buildings'),
          icon: <BuildingsIcon />,
          requiresBuilding: false,
        },
      ],
    },
    {
      key: 'finances',
      title: tr('Finances & Quotidien', 'المالية واليومي'),
      items: [
        {
          id: 'financials',
          label: t('sidebar.financials'),
          icon: <FinancialsIcon />,
          requiresBuilding: true,
        },
        {
          id: 'maintenance',
          label: t('sidebar.maintenance'),
          icon: <WrenchIcon />,
          requiresBuilding: true,
        },
      ],
    },
    {
      key: 'copropriete',
      title: tr('Copropriété', 'الملكية المشتركة'),
      items: [
        {
          id: 'apartments',
          label: t('sidebar.apartments'),
          icon: <ApartmentsIcon />,
          requiresBuilding: true,
        },
        {
          id: 'residents',
          label: t('sidebar.residents'),
          icon: <ResidentsIcon />,
          requiresBuilding: true,
        },
        {
          id: 'prestataires',
          label: t('sidebar.prestataires'),
          icon: <PrestatairesIcon />,
          requiresBuilding: true,
        },
      ],
    },
    {
      key: 'gouvernance',
      title: tr('Gouvernance & Vie d’immeuble', 'الحكامة والتواصل'),
      items: [
        {
          id: 'ag',
          label: t('sidebar.ag'),
          icon: <AGIcon />,
          requiresBuilding: true,
        },
        {
          id: 'announcements',
          label: t('sidebar.announcements'),
          icon: <AnnouncementsIcon />,
          requiresBuilding: true,
        },
        {
          id: 'chat',
          label: t('sidebar.chat'),
          icon: <ChatIcon />,
          requiresBuilding: true,
        },
        {
          id: 'documents',
          label: t('sidebar.documents'),
          icon: <DocumentsIcon />,
          requiresBuilding: true,
        },
        {
          id: 'settings',
          label: t('sidebar.settings'),
          icon: <SettingsIcon />,
          requiresBuilding: false,
        },
      ],
    },
  ];

  // Always reveal the group that contains the current page (e.g. after a
  // deep link or programmatic navigation into a collapsed section).
  const activeGroupKey = navGroups.find((group) =>
    group.items.some((item) => item.id === activeView)
  )?.key;
  React.useEffect(() => {
    if (!activeGroupKey) return;
    updateCollapsedGroups((prev) =>
      prev.includes(activeGroupKey)
        ? prev.filter((k) => k !== activeGroupKey)
        : prev
    );
  }, [activeGroupKey, activeView, updateCollapsedGroups]);

  const handleSelectView = (view: View) => {
    onViewChange(view);
    if (onClose) onClose();
  };

  const activeBuildings = syndic.buildings.filter((b) => !b.archivedAt);

  const sidebarContent = (
    <div className="w-72 lg:w-64 h-full flex-shrink-0 bg-slate-900 text-white flex flex-col shadow-xl lg:shadow-none">
      <div className="h-16 lg:h-20 flex items-center justify-between px-5 border-b border-slate-800">
        <BrandLogo variant="lockup" theme="dark" size="sm" />
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t('header.closeMenu')}
            className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      <div className="px-4 my-3">
        <label
          htmlFor="building-select"
          className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5"
        >
          {t('sidebar.selectBuilding')}
        </label>
        <select
          id="building-select"
          value={selectedBuilding?.id || ''}
          onChange={(e) => {
            const building = activeBuildings.find(
              (b) => b.id === e.target.value
            );
            if (building) {
              onBuildingChange(building);
              if (onClose) onClose();
            }
          }}
          className="w-full bg-slate-800 border border-slate-700 rounded-lg py-2.5 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500 min-h-[44px]"
        >
          <option value="" disabled>
            {t('sidebar.selectBuildingPrompt')}
          </option>
          {activeBuildings.map((building) => (
            <option key={building.id} value={building.id}>
              {building.name}
            </option>
          ))}
        </select>
      </div>

      <nav className="flex-1 px-3 py-1 space-y-2 overflow-y-auto overscroll-contain">
        {navGroups.map((group) => {
          const isCollapsed = collapsedGroups.includes(group.key);
          const containsActive = group.items.some((item) => item.id === activeView);
          const panelId = `sidebar-group-${group.key}`;
          return (
            <div key={group.key} className="space-y-0.5">
              <button
                type="button"
                onClick={() => toggleGroup(group.key)}
                aria-expanded={!isCollapsed}
                aria-controls={panelId}
                data-testid={`sidebar-group-toggle-${group.key}`}
                className="w-full flex items-center justify-between gap-2 px-3 pt-1 pb-0.5 min-h-[28px] rounded-md text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 text-start transition-colors"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <span className="truncate">{group.title}</span>
                  {isCollapsed && containsActive && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-teal-400 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </span>
                <svg
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                    isCollapsed ? '-rotate-90 rtl:rotate-90' : ''
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              <div id={panelId} hidden={isCollapsed} className="space-y-0.5">
                {!isCollapsed &&
                  group.items.map((item) => (
                    <NavLink
                      key={item.id}
                      icon={item.icon}
                      label={item.label}
                      isActive={activeView === item.id}
                      onClick={() => handleSelectView(item.id)}
                      disabled={item.requiresBuilding && !selectedBuilding}
                    />
                  ))}
              </div>
            </div>
          );
        })}
      </nav>

      <SubscriptionFooterWidget
        syndic={syndic}
        onManageClick={() => {
          handleSelectView('buildings');
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('syndik-open-renewal'));
          }
        }}
      />
    </div>
  );

  return (
    <>
      {/* Desktop Static Sidebar */}
      <aside className="hidden lg:flex h-full flex-shrink-0">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs transition-opacity"
            onClick={onClose}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full max-w-full">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
};

export default Sidebar;

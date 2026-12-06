import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Building, Syndic, AGResolution } from '../../types';
import Card from '../common/Card';
import Button from '../common/Button';
import { useI18n } from '../../hooks/useI18n';
import { useLegalFramework } from '../../hooks/useLegalFramework';
import { AGIcon, PlusIcon, DocumentsIcon, WhatsAppIcon, PencilIcon } from '../icons/IconComponents';
import {
  getAssembleesGeneralesForBuilding,
  saveAssembleeGenerale,
  updateAGAttendee,
  toggleAGVoting,
  generateChargesFromAGResolution,
} from '../../firebase/services';
import { generatePvAgPDF, generateConvocationAgPDF } from '../../services/pdfOnDemand';
import { canonicalQuorum } from '../../shared/domain/voting';
import Loading from '../common/Loading';
import { useToast } from '../common/Toast';
import {
  buildAgConvocationWhatsApp,
  normalizeMoroccanWhatsAppNumber,
  openWhatsAppChat,
} from '../../utils/whatsapp';
import { formatMajorityLabel, getResolutionBallots, type AgVotingLot } from './ag/agHelpers';
import ResolutionBudgetEditor from './ag/ResolutionBudgetEditor';
import AgCreateModal from './ag/AgCreateModal';
import AgRecordVoteModal from './ag/AgRecordVoteModal';
import AgVotersModal from './ag/AgVotersModal';
import AgProxyModal from './ag/AgProxyModal';
import AgBureauModal from './ag/AgBureauModal';
import AgShowOfHandsModal from './ag/AgShowOfHandsModal';

interface AssembleeGeneraleProps {
  building: Building;
  syndic?: Syndic;
}

const AssembleeGeneraleView: React.FC<AssembleeGeneraleProps> = ({ building, syndic }) => {
  const { tr, isAr } = useI18n();
  const { legal } = useLegalFramework();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [issuingResolution, setIssuingResolution] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);

  // Bureau & PV Notes modal
  const [isBureauModalOpen, setIsBureauModalOpen] = useState(false);

  // Show-of-hands (Vote à main levée) modal
  const [showOfHandsResolution, setShowOfHandsResolution] = useState<AGResolution | null>(null);

  // In-session vote casting modal (keyed per lot so multi-lot owners can vote per lot)
  const [selectedResolutionForVote, setSelectedResolutionForVote] = useState<AGResolution | null>(null);

  // Resolution filtering & voters expansion state
  const [resolutionFilter, setResolutionFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [viewVotersResolution, setViewVotersResolution] = useState<AGResolution | null>(null);
  const [proxyAttendee, setProxyAttendee] = useState<{ residentId: string; residentName: string } | null>(null);
  const [proxyNameInput, setProxyNameInput] = useState('');

  const { data: agList = [], isLoading } = useQuery({
    queryKey: ['ag', building.id],
    queryFn: () => getAssembleesGeneralesForBuilding(building.id),
  });

  const activeAG = useMemo(() => {
    if (!agList.length) return null;
    if (activeSessionId) return agList.find((a) => a.id === activeSessionId) || agList[0];
    return agList[0];
  }, [agList, activeSessionId]);

  const isClosed = Boolean(activeAG && ['completed', 'closed'].includes(activeAG.status));
  const isVotingActive = Boolean(activeAG && activeAG.isVotingOpen === true && !isClosed);
  const effectiveTotalTantiemes = activeAG?.totalTantiemes || building.totalTantiemes || 1000;
  const effectiveQuorumRequired = activeAG?.quorumRequired || canonicalQuorum(effectiveTotalTantiemes);
  const isSecondConvocation = activeAG?.convocationNumber === 2;

  const attendeeMutation = useMutation({
    mutationFn: (data: { agId: string; residentId: string; status: 'present' | 'represented' | 'absent'; proxy?: string }) =>
      updateAGAttendee(data.agId, data.residentId, data.status, data.proxy),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ag', building.id] }),
    onError: (err: Error) => {
      showToast(err.message || tr("Impossible de mettre à jour la présence.", 'تعذر تحديث الحضور.'), 'error');
    },
  });

  const toggleVotingMutation = useMutation({
    mutationFn: (isOpen: boolean) => {
      if (!activeAG) throw new Error(tr('Aucune AG active', 'لا توجد جمعية عامة نشطة'));
      return toggleAGVoting(activeAG.id, isOpen);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['ag', building.id] }),
    onError: (err: Error) => {
      showToast(err.message || tr("Impossible de modifier l'état du scrutin.", 'تعذر تغيير حالة التصويت.'), 'error');
    },
  });

  const eligibleOwners = useMemo(
    () => building.residents.filter((res) => res.isOwner === true && !res.archivedAt),
    [building.residents]
  );

  // Per-lot eligible voters sourced from frozen votingSnapshot when open/closed, or from active attendees/building lots.
  const votingLots = useMemo((): AgVotingLot[] => {
    const attendees = activeAG?.attendees || [];
    if (activeAG?.votingSnapshot?.apartments?.length) {
      const snapshotResidents = activeAG.votingSnapshot.residents || [];
      return activeAG.votingSnapshot.apartments
        .filter((lot) => Boolean(lot.ownerId))
        .map((lot) => {
          const owner = snapshotResidents.find((r) => r.id === lot.ownerId);
          const attendee = attendees.find(
            (a) => (a.apartmentId && a.apartmentId === lot.id) || (a.residentId === lot.ownerId && a.apartmentNumber === lot.number)
          ) || attendees.find((a) => a.residentId === lot.ownerId);
          return {
            lotKey: lot.id || `${lot.ownerId}:${lot.number}`,
            apartmentId: lot.id,
            apartmentNumber: lot.number,
            residentId: lot.ownerId!,
            residentName: owner?.name || attendee?.residentName || tr('Copropriétaire', 'مالك مشترك'),
            tantiemes: lot.tantiemes || 0,
            attendanceStatus: attendee?.status ?? 'absent',
            proxyHolderName: attendee?.proxyHolderName,
          };
        });
    }
    if (attendees.length > 0) {
      return attendees.map((a) => {
        const apt = building.apartments.find(
          (ap) => (a.apartmentId && ap.id === a.apartmentId) || (ap.ownerId === a.residentId && ap.number === a.apartmentNumber)
        );
        return {
          lotKey: a.apartmentId || apt?.id || `${a.residentId}:${a.apartmentNumber}`,
          apartmentId: a.apartmentId || apt?.id || '',
          apartmentNumber: a.apartmentNumber,
          residentId: a.residentId,
          residentName: a.residentName,
          tantiemes: a.tantiemes,
          attendanceStatus: a.status,
          proxyHolderName: a.proxyHolderName,
        };
      });
    }
    return building.apartments
      .filter((apt) => !apt.archivedAt && eligibleOwners.some((o) => o.id === apt.ownerId))
      .map((apt) => {
        const owner = eligibleOwners.find((o) => o.id === apt.ownerId)!;
        return {
          lotKey: apt.id,
          apartmentId: apt.id,
          apartmentNumber: apt.number,
          residentId: owner.id,
          residentName: owner.name,
          tantiemes: apt.tantiemes || 0,
          attendanceStatus: 'absent' as const,
          proxyHolderName: undefined,
        };
      });
  }, [activeAG, building.apartments, eligibleOwners, tr]);

  const handleOpenRecordVoteModal = (resolution: AGResolution) => {
    setSelectedResolutionForVote(resolution);
  };

  // Filter resolutions
  const filteredResolutions = useMemo(() => {
    if (!activeAG) return [];
    if (resolutionFilter === 'all') return activeAG.resolutions;
    return activeAG.resolutions.filter((r) => r.status === resolutionFilter);
  }, [activeAG, resolutionFilter]);

  if (isLoading) return <Loading message={tr('Chargement des assemblées générales...', 'جاري تحميل الجمعيات العامة...')} />;

  // Calculate global digital voting participation per lot (multi-lot owners counted per lot)
  const votedLotsSet = new Set<string>();
  let totalUniqueVoterTantiemes = 0;
  if (activeAG) {
    activeAG.resolutions.forEach((res) => {
      getResolutionBallots(res).forEach((v) => {
        const lotKey = v.apartmentId || `${v.residentId}:${v.apartmentNumber}`;
        if (!votedLotsSet.has(lotKey)) {
          votedLotsSet.add(lotKey);
          totalUniqueVoterTantiemes += v.tantiemes;
        }
      });
    });
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <span className="shrink-0 flex items-center"><AGIcon /></span>
              <span>{tr('Gouvernance & Assemblées Générales', 'الحكامة والجمعيات العامة')}</span>
            </h1>
            <span className="text-xs bg-teal-50 text-teal-800 font-semibold px-2.5 py-0.5 rounded-full border border-teal-200 whitespace-nowrap">
              {tr('Scrutin pondéré par tantièmes', 'تصويت مرجح بالحصة الشائعة')}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {tr(
              `Copropriété ${building.name} · Feuille de présence, calcul automatique du quorum et vote électronique certifié`,
              `الملكية المشتركة ${building.name} · ورقة الحضور، حساب النصاب القانوني والتصويت الإلكتروني المعتمد`
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {agList.length > 1 && (
            <select
              value={activeAG?.id || ''}
              onChange={(e) => setActiveSessionId(e.target.value)}
              className="text-xs border border-slate-300 rounded-lg px-2.5 py-2 min-h-[36px] bg-white font-medium max-w-full"
            >
              {agList.map((ag) => (
                <option key={ag.id} value={ag.id}>
                  {ag.title} ({ag.date})
                </option>
              ))}
            </select>
          )}

          <Button onClick={() => setIsCreateModalOpen(true)} className="flex items-center gap-1.5 text-xs sm:text-sm min-h-[36px]">
            <PlusIcon />
            <span>{tr('Planifier une AG', 'برمجة جمع عام')}</span>
          </Button>
        </div>
      </div>

      {/* Quorum & Digital Voting Banner */}
      {activeAG && (
        <Card className="bg-gradient-to-r from-teal-900 via-teal-800 to-slate-900 text-white p-4 sm:p-6 border-none shadow-md">
          <div className="flex flex-col gap-4">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider bg-teal-700/80 text-teal-100 px-2.5 py-0.5 rounded-full border border-teal-500/30">
                  {activeAG.type === 'AGO'
                    ? tr('Assemblée Générale Ordinaire', 'جمع عام عادي (AGO)')
                    : tr('Assemblée Générale Extraordinaire', 'جمع عام استثنائي (AGE)')}
                </span>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border bg-indigo-500/20 text-indigo-200 border-indigo-400/30">
                  {isSecondConvocation
                    ? tr('2ème convocation (Art. 18 · sans quorum)', 'الدعوة الثانية (المادة 18 · بدون نصاب)')
                    : tr('1ère convocation (Art. 18)', 'الدعوة الأولى (المادة 18)')}
                </span>
                <span
                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border flex items-center gap-1.5 ${
                    isVotingActive
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      : 'bg-slate-700/60 text-slate-300 border-slate-600'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isVotingActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
                    }`}
                  ></span>
                  {isClosed
                    ? tr('Assemblée clôturée (PV validé)', 'جمعية مغلقة (محضر معتمد)')
                    : isVotingActive
                    ? tr('Vote en ligne actif', 'التصويت الإلكتروني مفعل')
                    : tr('Vote en ligne fermé', 'التصويت الإلكتروني مغلق')}
                </span>
                <span className="text-xs text-teal-200">
                  {new Date(activeAG.date).toLocaleDateString(isAr ? 'ar-MA' : 'fr-MA', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
                  {activeAG.time ? ` ${tr('à', 'على الساعة')} ${activeAG.time}` : ''}
                </span>
              </div>

              <h2 className="text-xl font-bold tracking-tight text-white">{activeAG.title}</h2>
              <p className="text-xs text-teal-100/90 max-w-3xl leading-relaxed">
                {tr('Lieu :', 'المكان:')} <strong>{activeAG.location}</strong> · {tr('Président de séance :', 'رئيس الجلسة:')}{' '}
                <strong>{activeAG.presidentName || tr('À élire en séance', 'يُنتخب في الجلسة')}</strong> · {tr('Secrétaire :', 'الكاتب:')}{' '}
                <strong>{activeAG.secretaryName || syndic?.name || tr('Le Syndic', 'وكيل الاتحاد')}</strong>
                {activeAG.scrutineerName ? (
                  <>
                    {' '}· {tr('Scrutateur :', 'الفاحص:')} <strong>{activeAG.scrutineerName}</strong>
                  </>
                ) : null}
              </p>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2">
              {!isClosed && (
                <button
                  type="button"
                  onClick={() => {
                    setIsBureauModalOpen(true);
                  }}
                  className="text-xs px-3 py-1.5 rounded-lg font-semibold bg-white/10 hover:bg-white/20 text-white border border-white/20 flex items-center gap-1.5"
                >
                  <PencilIcon />
                  <span>{tr('Bureau & Notes PV', 'مكتب الجلسة وملاحظات المحضر')}</span>
                </button>
              )}

              {!isClosed && (
                <button
                  onClick={() => toggleVotingMutation.mutate(!isVotingActive)}
                  disabled={
                    toggleVotingMutation.isPending ||
                    isClosing ||
                    (!isVotingActive &&
                      activeAG.resolutions.some(
                        (r) =>
                          (r.generatesCharges || r.budgetAmount !== undefined) &&
                          (!Number.isFinite(r.budgetAmount) || (r.budgetAmount ?? 0) <= 0)
                      ))
                  }
                  className={`text-xs px-3 py-1.5 rounded-lg font-bold transition-all shadow-xs disabled:opacity-50 disabled:cursor-not-allowed ${
                    isVotingActive
                      ? 'bg-amber-400 hover:bg-amber-500 text-slate-900'
                      : 'bg-emerald-500 hover:bg-emerald-600 text-white'
                  }`}
                  title={tr(
                    'Activer ou désactiver la possibilité pour les résidents de voter depuis leur portail',
                    'تفعيل أو إيقاف التصويت الإلكتروني للساكنة من بوابتهم'
                  )}
                >
                  {isVotingActive
                    ? tr('Clôturer le vote en ligne', 'إغلاق التصويت الإلكتروني')
                    : !activeAG.votingSnapshot
                    ? tr('Ouvrir le scrutin en ligne', 'فتح التصويت الإلكتروني')
                    : tr('Ouvrir le vote en ligne', 'فتح التصويت الإلكتروني')}
                </button>
              )}

              {(activeAG.status === 'in_progress' || (Boolean(activeAG.votingSnapshot) && !isClosed)) && (
                <button
                  type="button"
                  disabled={isClosing || toggleVotingMutation.isPending}
                  onClick={async () => {
                    setIsClosing(true);
                    try {
                      await saveAssembleeGenerale({
                        ...activeAG,
                        status: 'completed',
                        isVotingOpen: false,
                      });
                      await Promise.all([
                        queryClient.invalidateQueries({ queryKey: ['ag', building.id] }),
                        queryClient.invalidateQueries({ queryKey: ['syndics'] }),
                      ]);
                      showToast(
                        tr(
                          'Assemblée clôturée et PV archivé dans Documents.',
                          'تم إغلاق الجمع العام وأرشفة المحضر في الوثائق.',
                        ),
                        'success',
                      );
                    } catch (err: any) {
                      showToast(err?.message || tr("Impossible de clôturer l'AG.", 'تعذر إغلاق الجمع العام.'), 'error');
                    } finally {
                      setIsClosing(false);
                    }
                  }}
                  className="text-xs px-3 py-1.5 rounded-lg font-bold transition-all shadow-xs bg-teal-600 hover:bg-teal-500 text-white disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isClosing
                    ? tr('Clôture en cours...', 'جاري الإغلاق...')
                    : tr('Clôturer l’AG (Valider le PV)', 'إغلاق الجمع العام (اعتماد المحضر)')}
                </button>
              )}

              <Button
                variant="secondary"
                onClick={() => generateConvocationAgPDF(activeAG, building, syndic)}
                className="text-xs bg-white/10 hover:bg-white/20 text-white border-white/20 flex items-center gap-1.5"
              >
                <DocumentsIcon />
                <span>{tr('Convocation + Procuration (PDF)', 'الاستدعاء + الوكالة (PDF)')}</span>
              </Button>

              {eligibleOwners.some((o) => normalizeMoroccanWhatsAppNumber(o.phone)) && (
                <button
                  type="button"
                  onClick={() => {
                    const firstOwnerWithWa = eligibleOwners.find((o) =>
                      normalizeMoroccanWhatsAppNumber(o.phone),
                    );
                    if (!firstOwnerWithWa) return;
                    const msg = buildAgConvocationWhatsApp({
                      buildingName: building.name,
                      agTitle: activeAG.title,
                      dateLabel: new Date(activeAG.date).toLocaleDateString(
                        isAr ? 'ar-MA' : 'fr-MA',
                      ),
                      time: activeAG.time,
                      location: activeAG.location,
                      agendaSummary: activeAG.resolutions
                        .slice(0, 5)
                        .map((r) => `${r.number}. ${r.title}`)
                        .join('\n'),
                      syndicName: syndic?.name,
                      isAr,
                    });
                    openWhatsAppChat(firstOwnerWithWa.phone, msg);
                  }}
                  className="text-xs px-3 py-1.5 rounded-lg font-semibold bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-1.5"
                  title={tr(
                    'Préparer la convocation AG sur WhatsApp (+212)',
                    'إعداد استدعاء الجمع العام عبر واتساب (+212)',
                  )}
                >
                  <WhatsAppIcon />
                  <span>{tr('WhatsApp Convocation', 'استدعاء واتساب')}</span>
                </button>
              )}

              <Button
                variant="secondary"
                disabled={activeAG.status === 'planned'}
                title={
                  activeAG.status === 'planned'
                    ? tr(
                        "Ouvrez ou clôturez l'assemblée pour éditer le procès-verbal",
                        'افتح أو أغلق الجمع العام لإصدار المحضر',
                      )
                    : undefined
                }
                onClick={() => generatePvAgPDF(activeAG, building, syndic)}
                className="text-xs bg-white/10 hover:bg-white/20 text-white border-white/20 flex items-center gap-1.5 disabled:opacity-50"
              >
                <DocumentsIcon />
                <span>
                  {isClosed
                    ? tr('Télécharger le PV Officiel (PDF)', 'تحميل المحضر الرسمي (PDF)')
                    : tr('Télécharger le PV Officiel (Projet PDF)', 'تحميل المحضر الرسمي (مسودة PDF)')}
                </span>
              </Button>
            </div>
          </div>

          {/* Quorum & Turnout KPIs */}
          <div className="mt-5 pt-4 border-t border-teal-700/60 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-7 space-y-1.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-teal-200 font-medium">
                  {tr(`Quorum légal de copropriété (${legal.citations.statuteShortFr}) :`, `النصاب القانوني للملكية المشتركة (${legal.citations.statuteShortAr}):`)}
                </span>
                <span className="font-mono font-bold text-white">
                  {activeAG.presentTantiemes} / {effectiveTotalTantiemes} {tr('tantièmes', 'جزء')} (
                  {Math.round(((activeAG.presentTantiemes || 0) / effectiveTotalTantiemes) * 100)}%)
                </span>
              </div>
              <div className="w-full bg-teal-950/60 rounded-full h-2.5 overflow-hidden border border-teal-600/40">
                <div
                  className={`h-full transition-all duration-500 ${
                    activeAG.quorumReached || isSecondConvocation ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                  style={{
                    width: `${Math.min(
                      100,
                      ((activeAG.presentTantiemes || 0) / effectiveTotalTantiemes) * 100
                    )}%`,
                  }}
                />
              </div>
              <div className="flex justify-between items-center text-[11px] text-teal-300">
                <span>
                  {isSecondConvocation
                    ? tr('✓ 2ème convocation : délibération valable sans quorum (Art. 18)', '✓ الدعوة الثانية: المداولة صالحة بدون نصاب (المادة 18)')
                    : activeAG.quorumReached
                    ? tr('✓ Quorum de 1ère convocation atteint (> 50%)', '✓ تم بلوغ النصاب القانوني للدعوة الأولى (> 50%)')
                    : tr('⚠ Quorum non atteint (< 50% des tantièmes)', '⚠ لم يكتمل النصاب القانوني بعد (< 50% من الأجزاء)')}
                </span>
                <span>
                  {isSecondConvocation
                    ? tr('Seuil : aucun (2ème convocation)', 'العتبة: بدون نصاب (الدعوة الثانية)')
                    : tr(
                        `Seuil légal : ${effectiveQuorumRequired} / ${effectiveTotalTantiemes} tantièmes`,
                        `العتبة القانونية: ${effectiveQuorumRequired} / ${effectiveTotalTantiemes} جزء`
                      )}
                </span>
              </div>
            </div>

            <div className="md:col-span-5 grid grid-cols-2 gap-2.5">
              <div className="bg-teal-950/40 p-2.5 rounded-lg border border-teal-600/30">
                <span className="text-[10px] text-teal-300 uppercase tracking-wider block font-semibold">
                  {tr('Participation Digitale', 'المشاركة الرقمية')}
                </span>
                <span className="text-base font-bold text-white font-mono mt-0.5 block">
                  {votedLotsSet.size} {tr(votedLotsSet.size > 1 ? 'lots votants' : 'lot votant', 'وحدة مصوتة')} ({totalUniqueVoterTantiemes} t.)
                </span>
              </div>
              <div className="bg-teal-950/40 p-2.5 rounded-lg border border-teal-600/30">
                <span className="text-[10px] text-teal-300 uppercase tracking-wider block font-semibold">
                  {tr('Résolutions Votées', 'القرارات المصوت عليها')}
                </span>
                <span className="text-base font-bold text-white font-mono mt-0.5 block">
                  {activeAG.resolutions.filter((r) => r.status !== 'pending').length} / {activeAG.resolutions.length}
                </span>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Main Two-Column View */}
      {activeAG ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Column 1: Attendees Register (Feuille de présence) */}
          <div className="lg:col-span-5 space-y-4">
            <Card className="p-4 bg-white border border-slate-200">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">{tr('Feuille de Présence & Émargement', 'ورقة الحضور والتوقيع')}</h3>
                  <p className="text-xs text-slate-500">
                    {tr('Pondération légale des droits de vote par lot', 'الوزن القانوني لحقوق التصويت لكل وحدة')}
                  </p>
                </div>
                <span className="text-xs font-mono font-bold text-teal-800 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                  {activeAG.attendees.filter((a) => a.status !== 'absent').length} / {activeAG.attendees.length} {tr('lots présents', 'حاضرين')}
                </span>
              </div>

              <div className="divide-y divide-slate-100 mt-2 max-h-[560px] overflow-y-auto">
                {activeAG.attendees.map((attendee) => {
                  const attendeeLotKey = attendee.apartmentId || `${attendee.residentId}:${attendee.apartmentNumber}`;
                  return (
                    <div key={attendeeLotKey} className="py-2.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
                      <div>
                        <div className="font-bold text-slate-900 text-xs sm:text-sm flex items-center gap-1.5">
                          <span>{attendee.residentName}</span>
                          {votedLotsSet.has(attendeeLotKey) && (
                            <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded font-semibold">
                              {tr('Vote enregistré ✓', 'تم التصويت ✓')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="font-semibold text-slate-700">{tr('Lot', 'شقة')} {attendee.apartmentNumber}</span>
                          <span>·</span>
                          <span className="font-mono text-teal-800 font-bold">
                            {attendee.tantiemes} / {effectiveTotalTantiemes} {tr('tantièmes', 'جزء')}
                          </span>
                          {attendee.proxyHolderName && (
                            <span className="text-amber-700 bg-amber-50 px-1 rounded">
                              {tr('Mandat:', 'وكالة:')} {attendee.proxyHolderName}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Segmented status buttons */}
                      <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded text-xs shrink-0">
                        <button
                          disabled={isClosed || attendeeMutation.isPending}
                          onClick={() =>
                            attendeeMutation.mutate({
                              agId: activeAG.id,
                              residentId: attendee.residentId,
                              status: 'present',
                            })
                          }
                          className={`px-2 py-1 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                            attendee.status === 'present'
                              ? 'bg-teal-700 text-white font-bold shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                          title={tr('Copropriétaire présent physiquement en séance', 'حاضر شخصياً في الجلسة')}
                        >
                          {tr('Présent', 'حاضر')}
                        </button>
                        <button
                          disabled={isClosed || attendeeMutation.isPending}
                          onClick={() => {
                            setProxyAttendee({
                              residentId: attendee.residentId,
                              residentName: attendee.residentName,
                            });
                            setProxyNameInput(attendee.proxyHolderName || '');
                          }}
                          className={`px-2 py-1 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                            attendee.status === 'represented'
                              ? 'bg-amber-600 text-white font-bold shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                          title={tr('Copropriétaire représenté par procuration (Art. 16-6)', 'ممثل بتفويض قانوني (المادة 16-6)')}
                        >
                          {tr('Représenté', 'ممثل')}
                        </button>
                        <button
                          disabled={isClosed || attendeeMutation.isPending}
                          onClick={() =>
                            attendeeMutation.mutate({
                              agId: activeAG.id,
                              residentId: attendee.residentId,
                              status: 'absent',
                            })
                          }
                          className={`px-2 py-1 rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                            attendee.status === 'absent'
                              ? 'bg-slate-300 text-slate-800 font-bold'
                              : 'text-slate-400 hover:text-slate-700'
                          }`}
                          title={tr('Absent et non représenté', 'غائب وغير ممثل')}
                        >
                          {tr('Absent', 'غائب')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          {/* Column 2: Resolutions Voting & Scrutin Console */}
          <div className="lg:col-span-7 space-y-4">
            <Card className="p-4 bg-white border border-slate-200">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">{tr('Délibérations & Vote des Résolutions', 'المداولات والتصويت على القرارات')}</h3>
                  <p className="text-xs text-slate-500">
                    {tr(
                      `Calcul automatique des majorités légales selon le cadre en vigueur (${legal.citations.statuteShortFr})`,
                      `حساب تلقائي للأغلبيات القانونية وفق الإطار الجاري به العمل (${legal.citations.statuteShortAr})`
                    )}
                  </p>
                </div>

                {/* Filter Pills */}
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    onClick={() => setResolutionFilter('all')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                      resolutionFilter === 'all'
                        ? 'bg-teal-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tr('Toutes', 'الكل')} ({activeAG.resolutions.length})
                  </button>
                  <button
                    onClick={() => setResolutionFilter('pending')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                      resolutionFilter === 'pending'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tr('En délibération', 'قيد التداول')}
                  </button>
                  <button
                    onClick={() => setResolutionFilter('approved')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                      resolutionFilter === 'approved'
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tr('Adoptées', 'مصادق عليها')}
                  </button>
                  <button
                    onClick={() => setResolutionFilter('rejected')}
                    className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                      resolutionFilter === 'rejected'
                        ? 'bg-rose-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tr('Rejetées', 'مرفوضة')}
                  </button>
                </div>
              </div>

              {/* Resolutions List */}
              <div className="space-y-4 mt-4">
                {filteredResolutions.map((res) => {
                  const ballots = getResolutionBallots(res);
                  const totalVotes = res.votesFor + res.votesAgainst + res.votesAbstain;
                  const percentFor = totalVotes > 0 ? Math.round((res.votesFor / totalVotes) * 100) : 0;
                  const percentAgainst = totalVotes > 0 ? Math.round((res.votesAgainst / totalVotes) * 100) : 0;
                  const majorityLabel = formatMajorityLabel(res.majorityType, effectiveTotalTantiemes, tr);

                  return (
                    <div
                      key={res.id}
                      className="border border-slate-200 rounded-xl p-4 bg-white space-y-3 hover:border-slate-300 transition-all shadow-xs"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                              {tr('Résolution N°', 'القرار رقم')} {res.number}
                            </span>
                            <span className="text-[11px] text-slate-500 bg-slate-100 px-2 py-0.5 rounded font-medium">
                              {majorityLabel}
                            </span>
                          </div>
                          <h4 className="font-bold text-slate-900 text-sm mt-1">{res.title}</h4>
                          <p className="text-xs text-slate-600 leading-relaxed">{res.description}</p>
                        </div>

                        {/* Status Badge */}
                        <span
                          className={`text-xs px-2.5 py-1 rounded-full font-bold shrink-0 border ${
                            res.status === 'approved'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : res.status === 'rejected'
                              ? 'bg-rose-50 text-rose-800 border-rose-300'
                              : 'bg-amber-50 text-amber-800 border-amber-300'
                          }`}
                        >
                          {res.status === 'approved'
                            ? tr('✓ Adoptée', '✓ مصادق عليه')
                            : res.status === 'rejected'
                            ? tr('✗ Rejetée', '✗ مرفوض')
                            : tr('En délibération', 'قيد التداول')}
                        </span>
                      </div>

                      {!activeAG.votingSnapshot && activeAG.status === 'planned' && <ResolutionBudgetEditor
                        key={`${res.id}-${res.budgetAmount}-${res.generatesCharges}-${res.worksFundTarget ?? 'default'}-${res.budgetKind ?? 'exceptional_works'}-${res.installmentsCount ?? 1}`}
                        resolution={res}
                        onSave={async (enabled, budget, worksFundTarget, budgetKind, installmentsCount) => {
                          await saveAssembleeGenerale({
                            ...activeAG,
                            resolutions: activeAG.resolutions.map((r) =>
                              r.id === res.id
                                ? {
                                    ...r,
                                    generatesCharges: enabled,
                                    budgetAmount: budget,
                                    worksFundTarget,
                                    budgetKind,
                                    installmentsCount,
                                  }
                                : r,
                            ),
                          });
                          await queryClient.invalidateQueries({ queryKey: ['ag', building.id] });
                        }} />}
                      {res.budgetAmount !== undefined && (
                        <p className="text-xs flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-800">
                            {res.budgetKind === 'annual_operating'
                              ? tr('Budget annuel prévisionnel', 'الميزانية السنوية التوقعية')
                              : tr('Budget travaux voté', 'ميزانية الأشغال')}:{' '}
                            {res.budgetAmount} MAD
                          </span>
                          {(res.installmentsCount ?? 1) > 1 && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-medium">
                              {res.installmentsCount}× {tr('échéances', 'دفعات')}
                            </span>
                          )}
                          {(res.worksFundTarget === 'courant' || res.worksFundTarget === 'reserve') && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                              {res.worksFundTarget === 'reserve'
                                ? tr('Fonds de Réserve (100%)', 'صندوق الاحتياط (100%)')
                                : tr('Compte Courant (100%)', 'الحساب الجاري (100%)')}
                            </span>
                          )}
                        </p>
                      )}
                      {/* Vote tally bar weighted by tantièmes */}
                      <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1.5">
                        <div className="flex flex-wrap justify-between items-center text-xs font-mono">
                          <span className="text-emerald-700 font-bold">
                            {tr('POUR :', 'نعم (مع):')} {res.votesFor} {tr('tantièmes', 'جزء')} ({percentFor}%)
                          </span>
                          <span className="text-rose-700 font-bold">
                            {tr('CONTRE :', 'لا (ضد):')} {res.votesAgainst} ({percentAgainst}%)
                          </span>
                          <span className="text-slate-500 font-medium">
                            {tr('ABSTENTION :', 'امتناع:')} {res.votesAbstain}
                          </span>
                          <span className="text-slate-400 text-[11px]">
                            {tr('Exprimé :', 'المعبر عنه:')} <strong>{totalVotes} / {effectiveTotalTantiemes}</strong>
                          </span>
                        </div>

                        <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden flex shadow-inner">
                          <div className="bg-emerald-500 h-full transition-all duration-300" style={{ width: `${percentFor}%` }} />
                          <div className="bg-rose-500 h-full transition-all duration-300" style={{ width: `${percentAgainst}%` }} />
                          <div
                            className="bg-slate-400 h-full transition-all duration-300"
                            style={{
                              width: `${totalVotes > 0 ? Math.round((res.votesAbstain / totalVotes) * 100) : 0}%`,
                            }}
                          />
                        </div>
                      </div>

                      {/* Action triggers */}
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setViewVotersResolution(res)}
                            className="text-xs text-slate-600 hover:text-slate-900 hover:bg-slate-100 px-2 py-1 rounded border border-slate-200 font-medium transition-colors"
                          >
                            {tr('Consulter les votants', 'عرض المصوتين')} ({ballots.length})
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {res.status === 'approved' && (res.generatesCharges || (res.budgetAmount ?? 0) > 0) && (
                            <Button
                              variant="secondary"
                              disabled={!isClosed || !res.budgetAmount || !!res.chargesGeneratedAt || issuingResolution !== null}
                              title={!isClosed ? tr('Clôturez l’assemblée avant émission.', 'أغلق الجمعية قبل الإصدار.') : undefined}
                              onClick={async () => {
                                setIssuingResolution(res.id);
                                try {
                                  const out = await generateChargesFromAGResolution(
                                    activeAG.id,
                                    res.id
                                  );
                                  await queryClient.invalidateQueries({
                                    queryKey: ['charges', building.id],
                                  });
                                  await queryClient.invalidateQueries({
                                    queryKey: ['ag', building.id],
                                  });
                                  await queryClient.invalidateQueries({ queryKey: ['invoices', building.id] });
                                  await queryClient.invalidateQueries({ queryKey: ['notifications'] });
                                  showToast(
                                    tr(
                                      `${out.createdCharges.length} appels de fonds générés (${out.totalAllocatedMad} MAD répartis aux tantièmes).`,
                                      `تم إصدار ${out.createdCharges.length} طلبات مساهمة (${out.totalAllocatedMad} درهم موزعة حسب الحصص).`
                                    ),
                                    'success'
                                  );
                                } catch (err: any) {
                                  showToast(
                                    err?.message ||
                                      tr('Erreur lors de la répartition', 'خطأ أثناء التوزيع'),
                                    'error'
                                  );
                                } finally { setIssuingResolution(null); }
                              }}
                              className="text-xs border-teal-300 text-teal-800 hover:bg-teal-50 font-semibold px-3 py-1.5"
                            >
                              {res.chargesGeneratedAt
                                ? tr('✓ Appels de fonds émis', '✓ تم إصدار المساهمات')
                                : tr(
                                    '⚡ Générer Appels de Fonds (Tantièmes)',
                                    '⚡ إصدار المساهمات (حسب الحصص)'
                                  )}
                            </Button>
                          )}
                          {!isClosed && isVotingActive && (
                            <Button
                              type="button"
                              variant="secondary"
                              onClick={() => {
                                
                                setShowOfHandsResolution(res);
                              }}
                              className="text-xs border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold px-3 py-1.5"
                            >
                              ✋ {tr('Vote à main levée (1 clic)', 'تصويت برفع اليد (نقرة واحدة)')}
                            </Button>
                          )}
                          <Button
                            disabled={isClosed || !isVotingActive}
                            title={
                              isClosed
                                ? tr('Assemblée clôturée', 'الجمعية مغلقة')
                                : !isVotingActive
                                ? tr('Ouvrez le scrutin en ligne pour enregistrer un vote.', 'افتح التصويت لتسجيل الأصوات.')
                                : undefined
                            }
                            onClick={() => handleOpenRecordVoteModal(res)}
                            className="text-xs bg-teal-700 hover:bg-teal-800 text-white font-bold px-3 py-1.5 flex items-center gap-1.5"
                          >
                            <span>{tr('+ Enregistrer un vote en séance', '+ تسجيل تصويت في الجلسة')}</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                {filteredResolutions.length === 0 && (
                  <p className="text-center text-slate-400 text-xs py-8">
                    {tr('Aucune résolution ne correspond au filtre sélectionné.', 'لا يوجد أي قرار يطابق الفلتر المحدد.')}
                  </p>
                )}
              </div>
            </Card>
          </div>
        </div>
      ) : (
        <Card className="p-8 text-center space-y-3 bg-white border border-slate-200">
          <p className="text-slate-500 text-sm">
            {tr("Aucune assemblée générale n'a été planifiée pour cette copropriété.", 'لم تتم برمجة أي جمعية عامة لهذه الإقامة بعد.')}
          </p>
          <Button onClick={() => setIsCreateModalOpen(true)} className="text-sm">
            {tr('Planifier la 1ère Assemblée Générale', 'برمجة الجمع العام الأول')}
          </Button>
        </Card>
      )}

      {/* Modal: Schedule New AG */}
      <AgCreateModal
        isOpen={isCreateModalOpen}
        building={building}
        syndic={syndic}
        eligibleOwners={eligibleOwners}
        onClose={() => setIsCreateModalOpen(false)}
        onCreated={(agId) => {
          if (agId) setActiveSessionId(agId);
          setIsCreateModalOpen(false);
        }}
      />

      {/* Modal: Record Vote on behalf of a resident (En séance / Procuration) */}
      {selectedResolutionForVote && activeAG && (
        <AgRecordVoteModal
          key={selectedResolutionForVote.id}
          activeAG={activeAG}
          building={building}
          resolution={selectedResolutionForVote}
          votingLots={votingLots}
          effectiveTotalTantiemes={effectiveTotalTantiemes}
          onClose={() => setSelectedResolutionForVote(null)}
        />
      )}

      {/* Modal: View Voters for a Resolution */}
      {viewVotersResolution && (
        <AgVotersModal
          resolution={viewVotersResolution}
          effectiveTotalTantiemes={effectiveTotalTantiemes}
          onClose={() => setViewVotersResolution(null)}
        />
      )}

      {proxyAttendee && activeAG && (
        <AgProxyModal
          key={proxyAttendee.residentId}
          attendee={proxyAttendee}
          initialProxyName={proxyNameInput}
          busy={attendeeMutation.isPending}
          onSave={(proxy) =>
            attendeeMutation.mutateAsync({
              agId: activeAG.id,
              residentId: proxyAttendee.residentId,
              status: 'represented',
              proxy,
            })
          }
          onClose={() => {
            setProxyAttendee(null);
            setProxyNameInput('');
          }}
        />
      )}

      {/* Modal: Bureau de séance & Notes PV */}
      {isBureauModalOpen && activeAG && (
        <AgBureauModal
          activeAG={activeAG}
          building={building}
          syndic={syndic}
          eligibleOwners={eligibleOwners}
          onClose={() => setIsBureauModalOpen(false)}
        />
      )}

      {/* Modal: 1-Click Show of Hands (Vote à main levée) */}
      {showOfHandsResolution && activeAG && (
        <AgShowOfHandsModal
          key={showOfHandsResolution.id}
          activeAG={activeAG}
          building={building}
          resolution={showOfHandsResolution}
          votingLots={votingLots}
          onClose={() => setShowOfHandsResolution(null)}
        />
      )}
    </div>
  );
};

export default AssembleeGeneraleView;

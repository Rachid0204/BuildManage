import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { AGResolution, AssembleeGenerale, Building, Resident, Syndic } from '../../../types';
import Button from '../../common/Button';
import Modal from '../../common/Modal';
import { useI18n } from '../../../hooks/useI18n';
import { useLegalFramework } from '../../../hooks/useLegalFramework';
import { useToast } from '../../common/Toast';
import { createAssembleeGenerale } from '../../../firebase/services';
import { canonicalQuorum } from '../../../shared/domain/voting';

interface AgCreateModalProps {
  isOpen: boolean;
  building: Building;
  syndic?: Syndic;
  eligibleOwners: Resident[];
  onClose: () => void;
  onCreated: (agId: string | undefined) => void;
}

/** Schedule a new AGO/AGE: convocation, agenda lines, per-resolution majority and call-for-funds budgets. */
const AgCreateModal: React.FC<AgCreateModalProps> = ({
  isOpen,
  building,
  syndic,
  eligibleOwners,
  onClose,
  onCreated,
}) => {
  const { tr } = useI18n();
  const { legal } = useLegalFramework();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [newTitle, setNewTitle] = useState('');
  const [newType, setNewType] = useState<'AGO' | 'AGE'>('AGO');
  const [newConvocationNumber, setNewConvocationNumber] = useState<1 | 2>(1);
  const [newDate, setNewDate] = useState(new Date().toISOString().split('T')[0]);
  const [newTime, setNewTime] = useState('18:30');
  const [newLocation, setNewLocation] = useState(`Hall d'entrée - ${building.name}`);
  const [agendaInput, setAgendaInput] = useState(
    "1. Approbation du rapport moral et financier\n2. Quitus de gestion au Syndic\n3. Vote du budget prévisionnel de l'exercice\n4. Constitution du Fonds de réserve pour travaux\n5. Travaux d'étanchéité de la toiture-terrasse"
  );

  const [newBudgets, setNewBudgets] = useState<Record<number, string>>({});
  const [newBudgetKinds, setNewBudgetKinds] = useState<Record<number, NonNullable<AGResolution['budgetKind']>>>({});
  const [newInstallmentsCounts, setNewInstallmentsCounts] = useState<Record<number, number>>({});
  const [newWorksFundTargets, setNewWorksFundTargets] = useState<Record<number, NonNullable<AGResolution['worksFundTarget']>>>({});
  const [newMajorityTypes, setNewMajorityTypes] = useState<Record<number, AGResolution['majorityType']>>({});

  const saveAGMutation = useMutation({
    mutationFn: createAssembleeGenerale,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['ag', building.id] });
      onCreated(created?.id);
      setNewTitle('');
      setNewConvocationNumber(1);
      setNewBudgets({});
      setNewBudgetKinds({});
      setNewInstallmentsCounts({});
      setNewWorksFundTargets({});
      setNewMajorityTypes({});
    },
    onError: (err: Error) => {
      showToast(err.message || tr("Impossible de créer l'assemblée générale.", 'تعذر إنشاء الجمعية العامة.'), 'error');
    },
  });

  const handleCreateAG = async () => {
    if (!newTitle.trim()) throw new Error(tr("Veuillez renseigner le titre de l'assemblée.", 'يرجى إدخال عنوان الجمعية العامة.'));
    if (!newDate || !newTime || !newLocation.trim()) throw new Error(tr('La date, l’heure et le lieu sont obligatoires.', 'التاريخ والوقت والمكان مطلوبة.'));
    if (!agendaInput.trim()) throw new Error(tr('Ajoutez au moins un point à l’ordre du jour.', 'أضف نقطة واحدة على الأقل لجدول الأعمال.'));

    const ownerById = new Map(eligibleOwners.map((r) => [r.id, r]));
    const initialAttendees = building.apartments
      .filter((apt) => !apt.archivedAt && apt.ownerId && ownerById.has(apt.ownerId))
      .map((apt) => {
        const owner = ownerById.get(apt.ownerId!)!;
        return {
          residentId: owner.id,
          residentName: owner.name,
          apartmentId: apt.id,
          apartmentNumber: apt.number,
          tantiemes: apt.tantiemes || 0,
          status: 'absent' as const,
        };
      });

    const parsedAgenda = agendaInput
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    for (const budget of Object.values(newBudgets))
      if (!Number.isFinite(Number(budget)) || Number(budget) <= 0)
        throw new Error(tr('Définissez un budget positif pour chaque appel de fonds.', 'حدد ميزانية موجبة لكل طلب مساهمة.'));

    const buildingTotalTantiemes = building.totalTantiemes || 1000;
    const initialResolutions: AGResolution[] = parsedAgenda.map((item, idx) => ({
      id: `res-${Date.now()}-${idx}`,
      number: idx + 1,
      title: item.replace(/^\d+[\.\-]\s*/, ''),
      description: tr(
        `Délibération et vote de l'assemblée concernant : ${item.replace(/^\d+[\.\-]\s*/, '')}`,
        `مداولة وتصويت الجمعية العامة حول: ${item.replace(/^\d+[\.\-]\s*/, '')}`
      ),
      majorityType: newMajorityTypes[idx] ?? (idx === 4 ? 'absolute' : 'simple'),
      ...(newBudgets[idx] !== undefined
        ? {
            generatesCharges: true,
            budgetAmount: Number(newBudgets[idx]),
            budgetKind: newBudgetKinds[idx] ?? 'exceptional_works',
            installmentsCount: newInstallmentsCounts[idx] ?? 1,
            ...(newWorksFundTargets[idx] && newWorksFundTargets[idx] !== 'default'
              ? { worksFundTarget: newWorksFundTargets[idx] }
              : {}),
          }
        : {}),
      votesFor: 0,
      votesAgainst: 0,
      votesAbstain: 0,
      status: 'pending',
    }));

    const newAG: AssembleeGenerale = {
      id: `ag-${Date.now()}`,
      buildingId: building.id,
      syndicId: building.syndicId,
      title: newTitle.trim(),
      type: newType,
      convocationNumber: newConvocationNumber,
      date: newDate,
      time: newTime,
      location: newLocation.trim(),
      status: 'planned',
      isVotingOpen: false,
      quorumRequired: canonicalQuorum(buildingTotalTantiemes),
      totalTantiemes: buildingTotalTantiemes,
      presentTantiemes: 0,
      quorumReached: false,
      agendaItems: parsedAgenda,
      resolutions: initialResolutions,
      attendees: initialAttendees,
      presidentName: '',
      secretaryName: syndic?.name || tr('Le Syndic', 'وكيل الاتحاد (السنديك)'),
    };

    return saveAGMutation.mutateAsync(newAG);
  };

  return (
    <Modal
      isOpen={isOpen}
      onSubmit={handleCreateAG}
      busy={saveAGMutation.isPending}
      onClose={() => onClose()}
      title={tr('Planifier une Assemblée Générale', 'برمجة جمع عام')}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onClose()}>
            {tr('Annuler', 'إلغاء')}
          </Button>
          <Button type="submit" disabled={saveAGMutation.isPending}>{tr("Créer & Convoquer l'AG", 'إنشاء واستدعاء الجمع العام')}</Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs sm:text-sm">
        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr("Titre de l'Assemblée", 'عنوان الجمع العام')}
          </label>
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={tr('Ex: Assemblée Générale Ordinaire Annuelle (AGO 2026)', 'مثال: الجمع العام العادي السنوي 2026')}
            className="w-full px-3 py-2 border border-slate-300 rounded text-sm focus:ring-1 focus:ring-teal-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{tr('Type de réunion', 'نوع الاجتماع')}</label>
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as 'AGO' | 'AGE')}
              className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
            >
              <option value="AGO">{tr('Ordinaire (AGO - Bilan annuel & budget)', 'عادي (AGO - الحصيلة والميزانية السنوية)')}</option>
              <option value="AGE">{tr('Extraordinaire (AGE - Travaux urgents)', 'استثنائي (AGE - أشغال مستعجلة)')}</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{tr('Numéro de convocation', 'رقم الدعوة')}</label>
            <select
              value={newConvocationNumber}
              onChange={(e) => setNewConvocationNumber(Number(e.target.value) === 2 ? 2 : 1)}
              className="w-full px-3 py-2 border border-slate-300 rounded text-sm bg-white"
            >
              <option value={1}>{tr('1ère convocation (Quorum > 50% requis)', 'الدعوة الأولى (نصاب > 50% مطلوب)')}</option>
              <option value={2}>{tr('2ème convocation (Sans quorum · Art. 18)', 'الدعوة الثانية (بدون نصاب · المادة 18)')}</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{tr('Date', 'التاريخ')}</label>
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{tr('Heure de début', 'ساعة البداية')}</label>
            <input
              type="time"
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{tr('Lieu', 'المكان')}</label>
            <input
              type="text"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            {tr('Ordre du Jour & Résolutions (Une résolution par ligne)', 'جدول الأعمال والقرارات (قرار واحد في كل سطر)')}
          </label>
          <textarea
            rows={5}
            value={agendaInput}
            onChange={(e) => {
              setAgendaInput(e.target.value);
              setNewBudgets({});
              setNewBudgetKinds({});
              setNewInstallmentsCounts({});
              setNewWorksFundTargets({});
              setNewMajorityTypes({});
            }}
            className="w-full px-3 py-2 border border-slate-300 rounded text-xs font-mono"
          />
        </div>
        {agendaInput.split('\n').map(line => line.trim()).filter(Boolean).map((line, index) => (
          <div key={index} className="border rounded p-2 text-xs space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={newBudgets[index] !== undefined}
                  onChange={e => setNewBudgets(old => {
                    const next = { ...old };
                    if (e.target.checked) next[index] = '';
                    else delete next[index];
                    return next;
                  })}
                />
                <span>{line} — {tr('Appel de fonds', 'طلب مساهمة')}</span>
              </label>
              <select
                value={newMajorityTypes[index] ?? (index === 4 ? 'absolute' : 'simple')}
                onChange={e => setNewMajorityTypes(old => ({ ...old, [index]: e.target.value as AGResolution['majorityType'] }))}
                className="border rounded px-1.5 py-0.5 bg-white text-[11px]"
                aria-label={tr('Majorité requise', 'الأغلبية المطلوبة')}
              >
                <option value="simple">{tr(`Majorité simple (${legal.citations.agMajoritySimpleRefFr})`, `الأغلبية البسيطة (${legal.citations.agMajoritySimpleRefAr})`)}</option>
                <option value="absolute">{tr(`Majorité absolue (${legal.citations.agMajorityAbsoluteRefFr})`, `الأغلبية المطلقة (${legal.citations.agMajorityAbsoluteRefAr})`)}</option>
                <option value="three_quarters">{tr(`Majorité 3/4 (${legal.citations.agMajorityThreeQuartersRefFr})`, `أغلبية 3/4 (${legal.citations.agMajorityThreeQuartersRefAr})`)}</option>
                <option value="unanimity">{tr(`Unanimité (${legal.citations.agMajorityUnanimityRefFr})`, `الإجماع (${legal.citations.agMajorityUnanimityRefAr})`)}</option>
              </select>
            </div>
            {newBudgets[index] !== undefined && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={newBudgetKinds[index] ?? 'exceptional_works'}
                  onChange={e => setNewBudgetKinds(old => ({ ...old, [index]: e.target.value as NonNullable<AGResolution['budgetKind']> }))}
                  className="border rounded p-1 bg-white"
                >
                  <option value="exceptional_works">{tr('Travaux exceptionnels', 'أشغال استثنائية')}</option>
                  <option value="annual_operating">{tr('Budget annuel prévisionnel', 'ميزانية سنوية')}</option>
                </select>
                <label>{tr('Budget (MAD)', 'الميزانية (درهم)')}<input type="number" min="0.01" step="0.01" value={newBudgets[index]} onChange={e => setNewBudgets(old => ({ ...old, [index]: e.target.value }))} className="border rounded p-1 mx-1.5 w-24" /></label>
                <select
                  value={newInstallmentsCounts[index] ?? 1}
                  onChange={e => setNewInstallmentsCounts(old => ({ ...old, [index]: Number(e.target.value) || 1 }))}
                  className="border rounded p-1 bg-white"
                >
                  <option value={1}>1× ({tr('Unique', 'دفعة واحدة')})</option>
                  <option value={2}>2× ({tr('Semestriel', 'نصف سنوي')})</option>
                  <option value={4}>4× ({tr('Trimestriel', 'فصلي')})</option>
                  <option value={6}>6× ({tr('6 mensualités', '6 أشهر')})</option>
                  <option value={12}>12× ({tr('Mensuel', 'شهري')})</option>
                </select>
                <label className="inline-flex items-center gap-1.5">
                  <span>{tr('Affectation', 'التخصيص')}</span>
                  <select
                    value={newWorksFundTargets[index] ?? 'default'}
                    onChange={e => setNewWorksFundTargets(old => ({ ...old, [index]: e.target.value as NonNullable<AGResolution['worksFundTarget']> }))}
                    className="border rounded p-1 bg-white"
                  >
                    <option value="default">{tr('Taux de l’immeuble (défaut)', 'نسبة العمارة (افتراضي)')}</option>
                    <option value="courant">{tr('Compte Courant (100%)', 'الحساب الجاري (100%)')}</option>
                    <option value="reserve">{tr('Fonds de Réserve (100%)', 'صندوق الاحتياط (100%)')}</option>
                  </select>
                </label>
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
};

export default AgCreateModal;

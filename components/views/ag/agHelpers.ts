import type { AGResolution, AGVoteCast } from '../../../types';
import { getActiveLegalFramework } from '../../../shared/legalFramework';
import { canonicalQuorum } from '../../../shared/domain/voting';

/** One votable lot (multi-lot owners vote once per lot) as shown in the AG scrutin console. */
export interface AgVotingLot {
  lotKey: string;
  apartmentId: string;
  apartmentNumber: string;
  residentId: string;
  residentName: string;
  tantiemes: number;
  attendanceStatus: 'present' | 'represented' | 'absent';
  proxyHolderName?: string;
}

export function getResolutionBallots(res: AGResolution): AGVoteCast[] {
  return res.voterChoices ?? res.voters ?? [];
}

export function formatMajorityLabel(
  majorityType: AGResolution['majorityType'],
  totalTantiemes: number,
  tr: (fr: string, ar: string) => string
): string {
  const total = totalTantiemes || 1000;
  const absThreshold = canonicalQuorum(total);
  const threeQuartersThreshold = Math.ceil(total * 0.75);
  const { citations } = getActiveLegalFramework();
  switch (majorityType) {
    case 'simple':
    case 'simple_24':
      return tr(`Majorité simple (${citations.agMajoritySimpleRefFr}) · Pour > Contre`, `الأغلبية البسيطة (${citations.agMajoritySimpleRefAr}) · نعم > لا`);
    case 'absolute':
    case 'absolue_25':
      return tr(
        `Majorité absolue (${citations.agMajorityAbsoluteRefFr}) · min. ${absThreshold} / ${total} tantièmes`,
        `الأغلبية المطلقة (${citations.agMajorityAbsoluteRefAr}) · ${absThreshold} / ${total} جزء على الأقل`
      );
    case 'three_quarters':
    case 'trois_quarts_26':
      return tr(
        `Majorité 3/4 (${citations.agMajorityThreeQuartersRefFr}) · min. ${threeQuartersThreshold} / ${total} tantièmes`,
        `أغلبية 3/4 (${citations.agMajorityThreeQuartersRefAr}) · ${threeQuartersThreshold} / ${total} جزء على الأقل`
      );
    case 'unanimity':
    case 'unanimite':
      return tr(
        `Unanimité (${citations.agMajorityUnanimityRefFr}) · ${total} / ${total} tantièmes`,
        `الإجماع (${citations.agMajorityUnanimityRefAr}) · ${total} / ${total} جزء`
      );
    default:
      return tr(`Majorité simple (${citations.agMajoritySimpleRefFr}) · Pour > Contre`, `الأغلبية البسيطة (${citations.agMajoritySimpleRefAr}) · نعم > لا`);
  }
}

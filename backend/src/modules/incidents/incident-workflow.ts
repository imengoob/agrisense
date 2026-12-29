import { IncidentStatus } from '../../common/enums';

/** Allowed transitions. `resolved` is final: a recurrence opens a new incident, which keeps history truthful. */
const TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  [IncidentStatus.OPEN]: [IncidentStatus.ACKNOWLEDGED, IncidentStatus.RESOLVED],
  [IncidentStatus.ACKNOWLEDGED]: [IncidentStatus.RESOLVED],
  [IncidentStatus.RESOLVED]: [],
};

export const canTransition = (from: IncidentStatus, to: IncidentStatus): boolean =>
  TRANSITIONS[from].includes(to);

/** States from which `to` can be reached; used as the WHERE clause of the atomic update. */
export const sourcesOf = (to: IncidentStatus): IncidentStatus[] =>
  Object.values(IncidentStatus).filter((from) => canTransition(from, to));

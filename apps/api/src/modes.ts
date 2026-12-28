import type { GameModeId, TeamId } from './types';

export interface ModeDefinition {
  id: GameModeId;
  name: string;
  subtitle: string;
  description: string;
  tag: string;
  targetCount: number;
  /** Teams assigned to each target and to every non-target player. */
  targetTeam: TeamId;
  hunterTeam: TeamId;
  /** Roles allowed to mark a hunter as caught. */
  catchers: TeamId[];
  /** Whether the target sees hunter positions on the live map. */
  targetSeesHunters: boolean;
  /** Overrides the group's location update interval in seconds, if set. */
  locationIntervalOverride?: number;
  photoPoints: number;
  survivalPoints: number;
  catchPoints: number;
  rules: string[];
}

export const MODES: Record<GameModeId, ModeDefinition> = {
  classic: {
    id: 'classic',
    name: 'Hitman',
    subtitle: 'One target. Everyone is hunting.',
    description:
      'A single player is marked as the daily target. Everyone else tracks their live position and tries to get a verified photo before the day ends.',
    tag: 'STANDARD',
    targetCount: 1,
    targetTeam: 'target',
    hunterTeam: 'hitman',
    catchers: ['target'],
    targetSeesHunters: true,
    photoPoints: 100,
    survivalPoints: 120,
    catchPoints: 40,
    rules: [
      'One target selected each day inside the play area.',
      'Live GPS shared to all players; target also sees incoming hunters.',
      'Target verifies each circled photo at the end of the day.',
      'Target can mark any hunter within catch range as caught.',
    ],
  },
  csgo: {
    id: 'csgo',
    name: 'Terrorists vs Counter-Terrorists',
    subtitle: 'Escort the VIP. Stop the photographers.',
    description:
      'One player carries the VIP marker. Counter-Terrorists shield the VIP and eliminate Terrorists who get too close; Terrorists win with a verified photo.',
    tag: 'TEAM',
    targetCount: 1,
    targetTeam: 'counter_terrorist',
    hunterTeam: 'terrorist',
    catchers: ['counter_terrorist'],
    targetSeesHunters: true,
    photoPoints: 120,
    survivalPoints: 150,
    catchPoints: 50,
    rules: [
      'The VIP and all Counter-Terrorists can mark Terrorists as eliminated.',
      'A verified photo of the VIP is a Terrorist win.',
      'Counter-Terrorists earn survival points if no photo is approved.',
      'Eliminated players cannot submit photos or make catches.',
    ],
  },
  hostage: {
    id: 'hostage',
    name: 'Hostage',
    subtitle: 'Protectors vs Interceptors.',
    description:
      'A hostage is held by a protection detail. Interceptors must document the hostage with a verified photo to break the protection; protectors catch interceptors first.',
    tag: 'TEAM',
    targetCount: 1,
    targetTeam: 'protector',
    hunterTeam: 'interceptor',
    catchers: ['protector'],
    targetSeesHunters: true,
    photoPoints: 110,
    survivalPoints: 140,
    catchPoints: 40,
    rules: [
      'Protectors and the hostage share a team and live position feed.',
      'Interceptors must submit a circled photo of the hostage.',
      'Protectors can mark interceptors within catch range as caught.',
      'No approved photos means the protection detail wins the day.',
    ],
  },
  ghost: {
    id: 'ghost',
    name: 'Ghost Protocol',
    subtitle: 'Delayed signal. Blind target. Double stakes.',
    description:
      'The target location refreshes once a minute and the target cannot see hunters coming. Higher reward for a clean verified hit.',
    tag: 'HARD',
    targetCount: 1,
    targetTeam: 'target',
    hunterTeam: 'hitman',
    catchers: ['target'],
    targetSeesHunters: false,
    locationIntervalOverride: 60,
    photoPoints: 200,
    survivalPoints: 180,
    catchPoints: 60,
    rules: [
      'Target GPS broadcasts every 60 seconds instead of live.',
      'Target has no hunter location feed — only physical awareness.',
      'Approved photo pays double points.',
      'GPS proximity check still applies within 100m of the last ping.',
    ],
  },
  most_wanted: {
    id: 'most_wanted',
    name: 'Most Wanted',
    subtitle: 'Three targets. One day. Everyone else hunts.',
    description:
      'Three eligible players are marked simultaneously. Any approved photo counts, and hitting all three earns a sweep bonus.',
    tag: 'MULTI',
    targetCount: 3,
    targetTeam: 'target',
    hunterTeam: 'hitman',
    catchers: ['target'],
    targetSeesHunters: true,
    photoPoints: 80,
    survivalPoints: 90,
    catchPoints: 30,
    rules: [
      'Three targets selected from the play area each day.',
      'Each target independently verifies photos of themselves.',
      'Any target can catch a hunter who comes within range.',
      'Bonus awarded for approved photos of all three targets.',
    ],
  },
};

export const MODE_LIST = Object.values(MODES);

export function isGameMode(value: string): value is GameModeId {
  return Object.prototype.hasOwnProperty.call(MODES, value);
}

export function teamLabel(team: TeamId): string {
  switch (team) {
    case 'target':
      return 'TARGET';
    case 'hitman':
      return 'HITMAN';
    case 'counter_terrorist':
      return 'COUNTER-TERRORIST';
    case 'terrorist':
      return 'TERRORIST';
    case 'protector':
      return 'PROTECTOR';
    case 'interceptor':
      return 'INTERCEPTOR';
  }
}

export function isHunterTeam(team: TeamId): boolean {
  return (
    team === 'hitman' ||
    team === 'terrorist' ||
    team === 'interceptor'
  );
}

export function isTargetTeam(team: TeamId): boolean {
  return (
    team === 'target' ||
    team === 'counter_terrorist' ||
    team === 'protector'
  );
}

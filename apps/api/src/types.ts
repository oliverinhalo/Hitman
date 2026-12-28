export interface Env {
  DB: D1Database;
  PHOTOS: R2Bucket;
  GROUP_ROOM: DurableObjectNamespace;
  APP_NAME: string;
  INTERNAL_SECRET: string;
  WEB_ORIGIN?: string;
  ASSETS: Fetcher;
}

export type GameModeId =
  | 'classic'
  | 'csgo'
  | 'hostage'
  | 'ghost'
  | 'most_wanted';

export type TeamId =
  | 'target'
  | 'hitman'
  | 'counter_terrorist'
  | 'terrorist'
  | 'protector'
  | 'interceptor';

export interface UserRow {
  id: string;
  handle: string;
  email: string;
  password_hash: string;
  avatar_color: string;
  created_at: number;
}

export interface GroupRow {
  id: string;
  name: string;
  invite_code: string;
  mode: GameModeId;
  area_name: string;
  area_center_lat: number;
  area_center_lng: number;
  area_radius_m: number;
  area_polygon_json: string | null;
  location_interval_s: number;
  verification_radius_m: number;
  catch_radius_m: number;
  day_start_hour: number;
  created_by: string;
  created_at: number;
}

export interface MembershipRow {
  group_id: string;
  user_id: string;
  role: 'owner' | 'player';
  home_lat: number | null;
  home_lng: number | null;
  last_lat: number | null;
  last_lng: number | null;
  last_accuracy_m: number | null;
  last_location_at: number | null;
  last_zone: 'inside' | 'excluded' | 'outside' | 'unknown';
}

export interface ExcludeZoneRow {
  id: string;
  group_id: string;
  label: string;
  kind: 'circle' | 'polygon';
  center_lat: number | null;
  center_lng: number | null;
  radius_m: number | null;
  polygon_json: string | null;
  created_at: number;
}

export interface RoundRow {
  id: string;
  group_id: string;
  day_key: string;
  mode: GameModeId;
  phase: 'active' | 'review' | 'closed';
  started_at: number;
  review_at: number;
  closed_at: number;
  target_ids_json: string;
  selection_note: string;
  summary_json: string;
}

export interface AssignmentRow {
  round_id: string;
  user_id: string;
  team: TeamId;
  status: 'active' | 'caught' | 'excluded';
  caught_at: number | null;
  caught_by: string | null;
}

export interface SubmissionRow {
  id: string;
  round_id: string;
  group_id: string;
  hitman_id: string;
  target_id: string;
  photo_key: string;
  circle_json: string;
  hitman_lat: number;
  hitman_lng: number;
  hitman_accuracy_m: number;
  target_lat: number;
  target_lng: number;
  target_accuracy_m: number;
  distance_m: number;
  gps_within_radius: number;
  status: 'pending' | 'approved' | 'rejected';
  verdict_note: string | null;
  reviewed_by: string | null;
  reviewed_at: number | null;
  created_at: number;
}

export interface CatchRow {
  id: string;
  round_id: string;
  group_id: string;
  catcher_id: string;
  caught_id: string;
  distance_m: number;
  created_at: number;
}

export interface StatsRow {
  user_id: string;
  group_id: string;
  rounds_played: number;
  rounds_as_target: number;
  hits: number;
  photos_submitted: number;
  photos_rejected: number;
  times_caught: number;
  catches_made: number;
  days_survived: number;
  points: number;
  current_streak: number;
  best_streak: number;
  updated_at: number;
}

export interface CircleMark {
  x: number;
  y: number;
  r: number;
}

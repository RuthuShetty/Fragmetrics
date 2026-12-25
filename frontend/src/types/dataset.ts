export interface ColumnProfile {
  name: string;
  inferred_type: string;
  non_null_count: number;
  null_count: number;
  null_pct: number;
  distinct_count: number;
  sample_values: string[];
  is_potential_id: boolean;
  is_categorical: boolean;
  is_date_candidate: boolean;
  date_parse_rate?: number | null;
  numeric_stats?: {
    min: number;
    max: number;
    mean: number;
    median: number;
  } | null;
}

export interface MappingSuggestion {
  source_column: string;
  proposed_field: string | null;
  confidence: "High" | "Medium" | "Low";
  score: number;
  reason: string;
  inferred_type: string;
  sample_values: string[];
}

export interface ValidationIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  affected_rows: number;
  column?: string | null;
  proposed_action?: string | null;
  requires_confirmation: boolean;
}

export interface EtlStageRecord {
  id: string;
  label: string;
  status: "pending" | "running" | "completed" | "failed";
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number;
  detail: string;
  rows_in: number;
  rows_out: number;
}

export interface EtlRunRecord {
  run_id: string;
  dataset_id: string;
  dataset_name: string;
  owner_key: string;
  started_at: string;
  completed_at: string | null;
  duration_ms: number;
  rows_processed: number;
  rows_rejected: number;
  rows_loaded: number;
  postgres_persisted?: boolean;
  postgres_message?: string;
  validation_errors: ValidationIssue[];
  status: "awaiting_processing" | "completed" | "failed";
  stages: EtlStageRecord[];
  errors: ValidationIssue[];
}

export interface CleaningPreviewResponse {
  original_rows: number;
  projected_rows: number;
  duplicate_rows_detected: number;
  duplicates_to_remove: number;
  changed_values: number;
  actions_preview: string[];
  sample_diffs: Array<{
    row_index: number;
    column: string;
    before: string | null;
    after: string | null;
  }>;
  after_preview_rows: Record<string, unknown>[];
  missing_policy: string;
}

export interface DatasetSessionState {
  dataset_id: string;
  game_id: string;
  source: string;
  is_demo?: boolean;
  session_id: string;
  owner_email?: string | null;
  is_guest?: boolean;
  uploaded_at?: string;
  file_hash?: string;
  schema_version: string;
  processing_status: string;
  filename: string;
  file_size_bytes: number;
  sheet_names: string[];
  selected_sheet: string | null;
  row_count: number;
  column_count: number;
  duplicate_row_count: number;
  detected_game: string;
  game_confidence: number;
  confirmed_game: string;
  detected_grain: string;
  grain_confidence: number;
  grain_warnings: string[];
  confirmed_grain: string;
  preview_rows: Record<string, unknown>[];
  columns: ColumnProfile[];
  mapping_suggestions: MappingSuggestion[];
  confirmed_mappings: Record<string, string | null>;
  role_overrides?: Record<string, string | null>;
  unrecognised_roles?: string[];
  allowed_roles?: string[];
  headshot_denominator?: string | null;
  duration_unit?: string | null;
  validation_errors: ValidationIssue[];
  validation_warnings: ValidationIssue[];
  cleaning_applied: boolean;
  cleaning_summary?: {
    original_rows: number;
    retained_rows: number;
    excluded_rows: number;
    changed_values: number;
    actions_applied: string[];
  } | null;
  standardised: boolean;
  etl_run?: EtlRunRecord | null;
  transformed_entity_counts?: Record<string, number>;
  transformed_preview?: {
    matches: Record<string, unknown>[];
    players: Record<string, unknown>[];
    performances: Record<string, unknown>[];
  };
  postgres_persisted?: boolean;
  postgres_message?: string;
}

export interface MetricResult {
  id: string;
  name: string;
  description: string;
  state: "available" | "unavailable" | "needs_confirmation";
  value: number | string | null;
  formatted: string;
  sublabel?: string | null;
  required_fields: string[];
  missing_fields: string[];
  reason?: string | null;
}

export interface CharacterStatRow {
  name: string;
  raw_name: string;
  character_id: string | null;
  role: string;
  image_url: string | null;
  recognised: boolean;
  matches: number;
  selections: number;
  selection_pct: number;
  hours_played: number | null;
  win_rate: number | null;
  kd: number | null;
  avg_damage: number | null;
}

export interface MatchSnapshot {
  match_id: string | null;
  date: string | null;
  map: string | null;
  agent: string | null;
  result: string | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  kd: number | null;
}

export interface PerformanceIntelligencePayload {
  available: boolean;
  personal_summary: {
    total_matches?: number;
    wins?: number;
    losses?: number;
    win_rate?: number | null;
    total_kills?: number | null;
    total_deaths?: number | null;
    total_assists?: number | null;
    kd_ratio?: number | null;
    kd_zero_deaths?: boolean;
    kd_note?: string;
    kda_ratio?: number | null;
    avg_kills?: number | null;
    avg_damage?: number | null;
    avg_acs?: number | null;
    headshot_pct?: number | null;
    best_match?: MatchSnapshot | null;
    worst_match?: MatchSnapshot | null;
  };
  trends?: {
    labels: string[];
    dates?: Array<string | null>;
    win_rate_rolling: Array<number | null>;
    kd: Array<number | null>;
    rolling_3_kd: Array<number | null>;
    rolling_5_kd: Array<number | null>;
    kda: Array<number | null>;
    kills: Array<number | null>;
    deaths?: Array<number | null>;
    damage: Array<number | null>;
    headshot_pct: Array<number | null>;
  } | null;
  agent_intelligence: {
    available: boolean;
    most_played?: string | null;
    best_performing?: string | null;
    best_agent_detail?: {
      agent: string;
      role?: string | null;
      image_url?: string | null;
      matches: number;
      wins: number;
      win_rate: number | null;
      avg_kd: number | null;
      avg_kda: number | null;
      avg_acs?: number | null;
      avg_damage: number | null;
      qualified: boolean;
      min_required: number;
      ranking_method: string;
      qualification_note: string;
    } | null;
    agents: Array<{
      agent: string;
      role?: string | null;
      image_url?: string | null;
      matches: number;
      usage_pct: number;
      wins: number;
      win_rate: number | null;
      avg_kd: number | null;
      avg_kda: number | null;
      avg_acs?: number | null;
      avg_kills?: number | null;
      avg_deaths?: number | null;
      avg_damage: number | null;
      kd_std: number | null;
      trend_points?: Array<{
        label: string;
        date?: string | null;
        match_id?: string | null;
        map?: string | null;
        result?: string | null;
        kd: number | null;
        acs: number | null;
        kills: number | null;
        deaths: number | null;
      }>;
    }>;
    unrecognised_agents?: string[];
    excluded_agent_records?: number;
  };
  map_intelligence: {
    available: boolean;
    most_played?: string | null;
    best_performing?: string | null;
    best_map_detail?: {
      map: string;
      matches: number;
      wins: number;
      win_rate: number | null;
      avg_kd: number | null;
      avg_kills: number | null;
      avg_damage: number | null;
      qualified: boolean;
      min_required: number;
      ranking_method: string;
      qualification_note: string;
    } | null;
    worst_performing?: string | null;
    maps: Array<{
      map: string;
      matches: number;
      wins: number;
      win_rate: number | null;
      avg_kd: number | null;
      avg_kills?: number | null;
      avg_acs?: number | null;
      avg_damage: number | null;
    }>;
  };
  consistency: {
    available: boolean;
    sample_size?: number;
    kd_mean?: number;
    kd_std_dev?: number;
    kd_variance?: number;
    coefficient_of_variation_pct?: number | null;
    avg_match_to_match_swing?: number | null;
    recent_window?: number;
    recent_kd_mean?: number;
    prior_kd_mean?: number;
    outliers?: Array<{
      match_id?: string | null;
      label: string;
      date?: string | null;
      player?: string | null;
      agent?: string | null;
      metric?: string;
      kd: number;
      z_score: number;
      direction: string;
    }>;
    outlier_groups?: Array<{
      group_key: string;
      match_id?: string | null;
      date?: string | null;
      count: number;
      max_abs_z: number;
      entries: Array<{
        match_id?: string | null;
        label: string;
        date?: string | null;
        player?: string | null;
        agent?: string | null;
        metric?: string;
        kd: number;
        z_score: number;
        direction: string;
      }>;
    }>;
    unique_outlier_matches?: number;
    kd_distribution?: {
      boxplot: [number, number, number, number, number];
      midpoints: number[];
      ranges: string[];
      counts: number[];
    };
    scatter_damage_kd?: Array<{ label: string; damage: number; kd: number }>;
    explanations?: Record<string, string>;
  };
  intelligence_insights: Array<{
    category: string;
    headline: string;
    evidence: string;
    sample_size: number;
  }>;
}

export interface AnalyticsOverviewResponse {
  dataset_id: string;
  game_id: string;
  grain: string;
  row_count: number;
  filtered_row_count: number;
  available_filters: Record<string, string[]>;
  date_range: { min?: string | null; max?: string | null };
  metrics: MetricResult[];
  sections_available: {
    matches: boolean;
    players: boolean;
    weapons: boolean;
    maps: boolean;
    teams: boolean;
    rounds_events: boolean;
  };
  charts: {
    trend?: { labels: string[]; values: number[]; secondary?: number[]; label: string; secondary_label?: string } | null;
    outcomes?: { labels: string[]; counts: number[] } | null;
    maps?: Array<{ name: string; matches: number; win_rate: number | null; avg_kd: number | null }> | null;
    weapons?: Array<{ name: string; kills: number; damage: number | null; usage: number; headshot_rate: number | null }> | null;
    players?: Array<Record<string, unknown>> | null;
    teams?: Array<Record<string, unknown>> | null;
    matches?: Array<Record<string, unknown>> | null;
    total_match_rows?: number;
    rounds?: Array<Record<string, unknown>> | null;
    distribution?: { bins: string[]; counts: number[]; metric_label: string } | null;
  };
  insights: Array<{
    title: string;
    observation: string;
    metric: string;
    sample_size: number;
    caveat: string;
  }>;
  statistical_tests: Array<{
    question: string;
    test_name: string;
    null_hypothesis: string;
    sample_size: number;
    statistic: number | null;
    p_value: number | null;
    interpretation: string;
    caution: string;
  }>;
  character_analytics?: {
    available: boolean;
    entity_label: string;
    total_selections?: number;
    total_raw_selections?: number;
    excluded_selections?: number;
    playtime_supported: boolean;
    playtime_reason: string;
    top_character: CharacterStatRow | null;
    characters: CharacterStatRow[];
    unrecognised_characters: string[];
  };
  performance_intelligence?: PerformanceIntelligencePayload;
  data_quality: {
    completeness_pct: number;
    duplicate_rows: number;
    columns: ColumnProfile[];
    mappings: Record<string, string | null>;
    cleaning_summary: DatasetSessionState["cleaning_summary"];
    warnings: ValidationIssue[];
  };
}

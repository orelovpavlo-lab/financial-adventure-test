create table if not exists research_responses (
  id text primary key,
  study_id text not null,
  started_at timestamptz not null,
  completed_at timestamptz not null,
  received_at timestamptz not null default current_timestamp,
  answers jsonb not null,
  metrics jsonb not null
);
create index if not exists research_responses_study_date
  on research_responses(study_id, received_at desc);

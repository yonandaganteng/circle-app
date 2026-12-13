-- =============================================================================
-- CIRCLE?! — Supabase Schema, RLS Policies, Realtime & Wrapped Stats RPC
-- =============================================================================
-- Supports Supabase Anonymous Auth (auth.uid()), strict circle-scoped RLS,
-- Realtime subscriptions on members & votes, and RPC get_wrapped_stats().
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. TABLES (Relational ERD: users, circles, members, sessions, questions, votes, results)
-- -----------------------------------------------------------------------------

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 32),
  avatar_emoji text not null default '⚡',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.circles (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 48),
  invite_code char(6) not null unique check (invite_code ~ '^[A-Z0-9]{6}$'),
  created_by uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  user_id uuid references public.users(id) on delete set null,
  nickname text not null check (char_length(trim(nickname)) between 1 and 24),
  emoji text not null default '✨',
  color text not null default '#B7F36B',
  is_host boolean not null default false,
  is_demo boolean not null default false,
  joined_at timestamptz not null default now()
);

-- A real authenticated user can only hold one member slot per circle,
-- while solo-testing demo friends (user_id is null, is_demo = true) can coexist.
create unique index if not exists idx_members_circle_user_unique
  on public.members (circle_id, user_id)
  where user_id is not null;

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  status text not null default 'lobby' check (status in ('lobby', 'active', 'in_progress', 'completed')),
  started_by uuid references public.users(id) on delete set null,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  question_key text not null,
  order_index int not null check (order_index >= 1),
  category text not null,
  prompt text not null,
  vibe_tag text,
  award_title text not null,
  award_emoji text not null default '✨',
  accent text not null default 'lime',
  chaos_weight int not null default 10,
  unique (session_id, question_key)
);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  voter_id uuid not null references public.members(id) on delete cascade,
  target_member_id uuid not null references public.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint votes_question_voter_unique unique (question_id, voter_id)
);

create table if not exists public.results (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.sessions(id) on delete cascade,
  circle_id uuid not null references public.circles(id) on delete cascade,
  group_title text not null,
  chaotic_pct int not null check (chaotic_pct between 0 and 100),
  normal_pct int not null check (normal_pct between 0 and 100),
  top_awards jsonb not null default '[]'::jsonb,
  member_rankings jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Helpful query indexes
create index if not exists idx_members_circle_id on public.members (circle_id);
create index if not exists idx_members_user_id on public.members (user_id);
create index if not exists idx_sessions_circle_id on public.sessions (circle_id);
create index if not exists idx_questions_session_id on public.questions (session_id, order_index);
create index if not exists idx_votes_session_id on public.votes (session_id);
create index if not exists idx_votes_target_member on public.votes (target_member_id);

-- -----------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS FOR RLS & SECURE INVITE-CODE JOINING
-- -----------------------------------------------------------------------------

-- Non-recursive helper so RLS policies on members/circles/sessions never hit 42P17 recursion
create or replace function public.is_circle_member(p_circle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.members m
    where m.circle_id = p_circle_id
      and m.user_id = auth.uid()
  );
$$;

-- Securely join a circle using its 6-character invite code without exposing
-- non-member circles via public SELECT policies.
create or replace function public.join_circle_by_code(
  p_invite_code text,
  p_nickname text,
  p_emoji text default '⚡',
  p_color text default '#9A78F5'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(trim(coalesce(p_invite_code, '')));
  v_nick text := trim(coalesce(p_nickname, ''));
  v_circle public.circles%rowtype;
  v_member public.members%rowtype;
  v_session public.sessions%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required (anonymous auth missing)';
  end if;

  if char_length(v_code) <> 6 then
    raise exception 'Invite code must be 6 characters';
  end if;

  if char_length(v_nick) < 1 then
    raise exception 'Nickname is required';
  end if;

  select *
    into v_circle
    from public.circles
   where invite_code = v_code
   limit 1;

  if not found then
    raise exception 'Circle with invite code % not found', v_code;
  end if;

  -- Ensure caller user profile exists
  insert into public.users (id, display_name, avatar_emoji)
  values (v_uid, left(v_nick, 32), coalesce(nullif(p_emoji, ''), '⚡'))
  on conflict (id) do update
    set display_name = excluded.display_name,
        updated_at = now();

  -- Reuse existing membership if already joined, otherwise insert new member
  select *
    into v_member
    from public.members
   where circle_id = v_circle.id
     and user_id = v_uid
   limit 1;

  if not found then
    insert into public.members (
      circle_id,
      user_id,
      nickname,
      emoji,
      color,
      is_host,
      is_demo
    )
    values (
      v_circle.id,
      v_uid,
      left(v_nick, 24),
      coalesce(nullif(p_emoji, ''), '⚡'),
      coalesce(nullif(p_color, ''), '#9A78F5'),
      false,
      false
    )
    returning * into v_member;
  end if;

  -- Fetch latest session or create one if none exists yet
  select *
    into v_session
    from public.sessions
   where circle_id = v_circle.id
   order by created_at desc
   limit 1;

  if not found then
    insert into public.sessions (circle_id, status, started_by)
    values (v_circle.id, 'lobby', v_circle.created_by)
    returning * into v_session;
  end if;

  return jsonb_build_object(
    'circle', to_jsonb(v_circle),
    'member', to_jsonb(v_member),
    'session', to_jsonb(v_session)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. WRAPPED AGGREGATION RPC: get_wrapped_stats(p_session_id uuid)
-- -----------------------------------------------------------------------------

create or replace function public.get_wrapped_stats(p_session_id uuid)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_session public.sessions%rowtype;
  v_circle public.circles%rowtype;
  v_member_count int := 0;
  v_total_votes int := 0;
  v_answered_questions int := 0;
  v_unique_winners int := 0;
  v_total_chaos_points numeric := 0;
  v_max_member_votes int := 0;
  v_top_weight_count int := 0;
  v_chaotic_pct int := 87;
  v_normal_pct int := 13;
  v_group_title text := 'THE CHAOS CREW';
  v_ranked_members jsonb := '[]'::jsonb;
  v_question_winners jsonb := '[]'::jsonb;
  v_top_awards jsonb := '[]'::jsonb;
begin
  select *
    into v_session
    from public.sessions
   where id = p_session_id;

  if not found then
    raise exception 'Session % not found or access denied', p_session_id;
  end if;

  select *
    into v_circle
    from public.circles
   where id = v_session.circle_id;

  if not found then
    raise exception 'Circle for session % not found or access denied', p_session_id;
  end if;

  -- Aggregate vote counts per member and rank them
  with member_tallies as (
    select
      m.id,
      m.nickname,
      m.emoji,
      m.color,
      m.is_host,
      m.is_demo,
      m.joined_at,
      count(v.id)::int as vote_count
    from public.members m
    left join public.votes v
      on v.target_member_id = m.id
     and v.session_id = p_session_id
    where m.circle_id = v_circle.id
    group by m.id, m.nickname, m.emoji, m.color, m.is_host, m.is_demo, m.joined_at
  ),
  ranked as (
    select
      mt.*,
      dense_rank() over (order by mt.vote_count desc)::int as rank
    from member_tallies mt
  )
  select
    count(*)::int,
    coalesce(sum(vote_count), 0)::int,
    coalesce(max(vote_count), 0)::int,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', id,
          'nickname', nickname,
          'emoji', emoji,
          'color', color,
          'isHost', is_host,
          'isDemo', is_demo,
          'voteCount', vote_count,
          'rank', rank
        )
        order by vote_count desc, joined_at asc
      ),
      '[]'::jsonb
    )
  into v_member_count, v_total_votes, v_max_member_votes, v_ranked_members
  from ranked;

  -- Determine winning member per question in the session
  with q_member_counts as (
    select
      q.id as question_id,
      q.question_key,
      q.order_index,
      q.category,
      q.prompt,
      q.vibe_tag,
      q.award_title,
      q.award_emoji,
      q.accent,
      q.chaos_weight,
      m.id as member_id,
      m.nickname,
      m.emoji,
      m.color,
      m.joined_at,
      count(v.id)::int as q_votes,
      (
        select count(*)::int
        from public.votes tv
        where tv.session_id = p_session_id
          and tv.target_member_id = m.id
      ) as member_total_votes
    from public.questions q
    join public.votes v
      on v.question_id = q.id
     and v.session_id = p_session_id
    join public.members m
      on m.id = v.target_member_id
    where q.session_id = p_session_id
    group by
      q.id, q.question_key, q.order_index, q.category, q.prompt, q.vibe_tag,
      q.award_title, q.award_emoji, q.accent, q.chaos_weight,
      m.id, m.nickname, m.emoji, m.color, m.joined_at
  ),
  q_top as (
    select distinct on (question_id)
      *
    from q_member_counts
    order by question_id, q_votes desc, member_total_votes desc, joined_at asc
  )
  select
    count(*)::int,
    count(distinct member_id)::int,
    coalesce(sum(chaos_weight), 0),
    count(*) filter (where chaos_weight >= 10)::int,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'questionId', question_id,
          'questionKey', question_key,
          'orderIndex', order_index,
          'category', category,
          'prompt', prompt,
          'vibeTag', vibe_tag,
          'awardTitle', award_title,
          'awardEmoji', award_emoji,
          'accent', accent,
          'chaosWeight', chaos_weight,
          'questionVotes', q_votes,
          'winner', jsonb_build_object(
            'id', member_id,
            'nickname', nickname,
            'emoji', emoji,
            'color', color
          ),
          'winnerTotalVotes', member_total_votes
        )
        order by order_index asc
      ),
      '[]'::jsonb
    )
  into
    v_answered_questions,
    v_unique_winners,
    v_total_chaos_points,
    v_top_weight_count,
    v_question_winners
  from q_top;

  -- Compute Chaotic Energy % (64% - 96%) and complementary Normal Behavior %
  if v_answered_questions > 0 then
    v_chaotic_pct := greatest(
      64,
      least(
        96,
        round(
          64
          + ((v_total_chaos_points / (v_answered_questions * 10.5)) * 14)
          + ((v_max_member_votes::numeric / greatest(v_total_votes, 1)) * 11)
          + least(v_unique_winners * 2.5, 10)
          + (v_top_weight_count * 0.6)
        )::int
      )
    );
  end if;

  v_normal_pct := 100 - v_chaotic_pct;

  if v_chaotic_pct >= 91 then
    v_group_title := 'UNHINGED BESTIES';
  elsif v_chaotic_pct >= 84 then
    v_group_title := 'THE CHAOS CREW';
  elsif v_chaotic_pct >= 76 then
    v_group_title := 'DELULU SYNDICATE';
  else
    v_group_title := 'CERTIFIED WACANA CLUB';
  end if;

  -- Pick Top 3 Individual Awards, prioritizing distinct winners first
  with parsed_outcomes as (
    select
      elem->>'questionKey' as id,
      elem->>'awardTitle' as title,
      elem->>'awardEmoji' as emoji,
      elem->>'accent' as accent,
      (elem->>'chaosWeight')::int as chaos_weight,
      (elem->>'winnerTotalVotes')::int as vote_total,
      elem->'winner' as winner,
      elem->'winner'->>'id' as winner_id
    from jsonb_array_elements(v_question_winners) as elem
  ),
  distinct_winner_awards as (
    select distinct on (winner_id)
      id,
      title,
      emoji,
      accent,
      chaos_weight,
      vote_total,
      winner
    from parsed_outcomes
    order by winner_id, vote_total desc, chaos_weight desc
  ),
  prioritized as (
    select id, title, emoji, accent, vote_total, winner, 1 as priority, chaos_weight
    from distinct_winner_awards
    union all
    select p.id, p.title, p.emoji, p.accent, p.vote_total, p.winner, 2 as priority, p.chaos_weight
    from parsed_outcomes p
    where not exists (
      select 1 from distinct_winner_awards d where d.id = p.id
    )
  ),
  top_three as (
    select id, title, emoji, accent, vote_total, winner
    from prioritized
    order by priority asc, vote_total desc, chaos_weight desc
    limit 3
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', id,
        'title', title,
        'emoji', emoji,
        'accent', accent,
        'voteTotal', vote_total,
        'winner', winner
      )
    ),
    '[]'::jsonb
  )
  into v_top_awards
  from top_three;

  return jsonb_build_object(
    'sessionId', v_session.id,
    'circleId', v_circle.id,
    'circleName', v_circle.name,
    'inviteCode', v_circle.invite_code,
    'groupTitle', v_group_title,
    'chaoticPct', v_chaotic_pct,
    'normalPct', v_normal_pct,
    'memberCount', v_member_count,
    'answeredCount', v_answered_questions,
    'totalVotes', v_total_votes,
    'rankedMembers', v_ranked_members,
    'topAwards', v_top_awards,
    'questionOutcomes', v_question_winners
  );
end;
$$;

-- Public-safe Wrapped lookup by 6-char invite code for shared /wrapped?code=... links
create or replace function public.get_wrapped_by_invite_code(p_invite_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_code text := upper(trim(coalesce(p_invite_code, '')));
  v_circle public.circles%rowtype;
  v_session public.sessions%rowtype;
begin
  if char_length(v_code) <> 6 then
    return null;
  end if;

  select *
    into v_circle
    from public.circles
   where invite_code = v_code
   limit 1;

  if not found then
    return null;
  end if;

  -- Prefer the most recent completed session, or fall back to latest session
  select *
    into v_session
    from public.sessions
   where circle_id = v_circle.id
   order by (status = 'completed') desc, created_at desc
   limit 1;

  if not found then
    return null;
  end if;

  return public.get_wrapped_stats(v_session.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. ROW LEVEL SECURITY (RLS) POLICIES FOR ANONYMOUS AUTH (auth.uid())
-- -----------------------------------------------------------------------------

alter table public.users enable row level security;
alter table public.circles enable row level security;
alter table public.members enable row level security;
alter table public.sessions enable row level security;
alter table public.questions enable row level security;
alter table public.votes enable row level security;
alter table public.results enable row level security;

-- USERS
drop policy if exists "users_select_own_or_shared_circle" on public.users;
create policy "users_select_own_or_shared_circle"
  on public.users
  for select
  using (
    id = auth.uid()
    or exists (
      select 1
      from public.members m_self
      join public.members m_other on m_other.circle_id = m_self.circle_id
      where m_self.user_id = auth.uid()
        and m_other.user_id = users.id
    )
  );

drop policy if exists "users_insert_self" on public.users;
create policy "users_insert_self"
  on public.users
  for insert
  with check (id = auth.uid());

drop policy if exists "users_update_self" on public.users;
create policy "users_update_self"
  on public.users
  for update
  using (id = auth.uid())
  with check (id = auth.uid());

-- CIRCLES: users can only read circles they belong to (or created)
drop policy if exists "circles_select_member_only" on public.circles;
create policy "circles_select_member_only"
  on public.circles
  for select
  using (
    created_by = auth.uid()
    or public.is_circle_member(id)
  );

drop policy if exists "circles_insert_authenticated" on public.circles;
create policy "circles_insert_authenticated"
  on public.circles
  for insert
  with check (
    auth.uid() is not null
    and created_by = auth.uid()
  );

drop policy if exists "circles_update_creator" on public.circles;
create policy "circles_update_creator"
  on public.circles
  for update
  using (created_by = auth.uid())
  with check (created_by = auth.uid());

-- MEMBERS: readable by circle members; insert self or demo friend by existing member
drop policy if exists "members_select_same_circle" on public.members;
create policy "members_select_same_circle"
  on public.members
  for select
  using (public.is_circle_member(circle_id));

drop policy if exists "members_insert_self_or_demo" on public.members;
create policy "members_insert_self_or_demo"
  on public.members
  for insert
  with check (
    auth.uid() is not null
    and (
      user_id = auth.uid()
      or (
        is_demo = true
        and user_id is null
        and (
          public.is_circle_member(circle_id)
          or exists (
            select 1 from public.circles c
            where c.id = circle_id and c.created_by = auth.uid()
          )
        )
      )
    )
  );

drop policy if exists "members_update_self" on public.members;
create policy "members_update_self"
  on public.members
  for update
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "members_delete_self_or_demo" on public.members;
create policy "members_delete_self_or_demo"
  on public.members
  for delete
  using (
    user_id = auth.uid()
    or (is_demo = true and public.is_circle_member(circle_id))
  );

-- SESSIONS
drop policy if exists "sessions_select_circle_member" on public.sessions;
create policy "sessions_select_circle_member"
  on public.sessions
  for select
  using (public.is_circle_member(circle_id));

drop policy if exists "sessions_insert_circle_member" on public.sessions;
create policy "sessions_insert_circle_member"
  on public.sessions
  for insert
  with check (public.is_circle_member(circle_id));

drop policy if exists "sessions_update_circle_member" on public.sessions;
create policy "sessions_update_circle_member"
  on public.sessions
  for update
  using (public.is_circle_member(circle_id))
  with check (public.is_circle_member(circle_id));

-- QUESTIONS
drop policy if exists "questions_select_circle_member" on public.questions;
create policy "questions_select_circle_member"
  on public.questions
  for select
  using (
    exists (
      select 1
      from public.sessions s
      where s.id = questions.session_id
        and public.is_circle_member(s.circle_id)
    )
  );

drop policy if exists "questions_insert_circle_member" on public.questions;
create policy "questions_insert_circle_member"
  on public.questions
  for insert
  with check (
    exists (
      select 1
      from public.sessions s
      where s.id = questions.session_id
        and public.is_circle_member(s.circle_id)
    )
  );

-- VOTES: read within circle; insert/update/delete ONLY as yourself (auth.uid())
drop policy if exists "votes_select_circle_member" on public.votes;
create policy "votes_select_circle_member"
  on public.votes
  for select
  using (
    exists (
      select 1
      from public.sessions s
      where s.id = votes.session_id
        and public.is_circle_member(s.circle_id)
    )
  );

drop policy if exists "votes_insert_as_self" on public.votes;
create policy "votes_insert_as_self"
  on public.votes
  for insert
  with check (
    exists (
      select 1
      from public.members voter
      join public.sessions s on s.circle_id = voter.circle_id
      join public.members target on target.id = votes.target_member_id and target.circle_id = s.circle_id
      where voter.id = votes.voter_id
        and voter.user_id = auth.uid()
        and s.id = votes.session_id
    )
  );

drop policy if exists "votes_update_as_self" on public.votes;
create policy "votes_update_as_self"
  on public.votes
  for update
  using (
    exists (
      select 1
      from public.members voter
      where voter.id = votes.voter_id
        and voter.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.members voter
      join public.sessions s on s.circle_id = voter.circle_id
      join public.members target on target.id = votes.target_member_id and target.circle_id = s.circle_id
      where voter.id = votes.voter_id
        and voter.user_id = auth.uid()
        and s.id = votes.session_id
    )
  );

drop policy if exists "votes_delete_as_self" on public.votes;
create policy "votes_delete_as_self"
  on public.votes
  for delete
  using (
    exists (
      select 1
      from public.members voter
      where voter.id = votes.voter_id
        and voter.user_id = auth.uid()
    )
  );

-- RESULTS
drop policy if exists "results_select_circle_member" on public.results;
create policy "results_select_circle_member"
  on public.results
  for select
  using (public.is_circle_member(circle_id));

drop policy if exists "results_insert_circle_member" on public.results;
create policy "results_insert_circle_member"
  on public.results
  for insert
  with check (public.is_circle_member(circle_id));

drop policy if exists "results_update_circle_member" on public.results;
create policy "results_update_circle_member"
  on public.results
  for update
  using (public.is_circle_member(circle_id))
  with check (public.is_circle_member(circle_id));

-- -----------------------------------------------------------------------------
-- 5. SUPABASE REALTIME PUBLICATION
-- -----------------------------------------------------------------------------

do $$
begin
  alter publication supabase_realtime add table public.members;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.votes;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.sessions;
exception
  when duplicate_object then null;
end $$;

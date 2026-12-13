create type public.conversation_status as enum ('active', 'ended');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  last_matchmaking_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.matchmaking_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enqueued_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index matchmaking_queue_last_seen_idx on public.matchmaking_queue(last_seen_at);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  status public.conversation_status not null default 'active',
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  ended_reason text check (ended_reason is null or ended_reason in ('next', 'ended', 'disconnect', 'blocked', 'reported'))
);
create index conversations_status_created_idx on public.conversations(status, created_at desc);

create table public.conversation_participants (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  participant_index smallint not null check (participant_index in (1, 2)),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (conversation_id, user_id),
  unique (conversation_id, participant_index)
);
create index conversation_participants_user_idx on public.conversation_participants(user_id, conversation_id);
create index conversation_participants_heartbeat_idx on public.conversation_participants(last_seen_at);

create table public.active_conversations (
  user_id uuid primary key references auth.users(id) on delete cascade,
  conversation_id uuid not null unique references public.conversations(id) on delete cascade
);
create index active_conversations_conversation_idx on public.active_conversations(conversation_id);

create table public.match_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, conversation_id)
);
create index match_events_user_created_idx on public.match_events(user_id, created_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_index smallint not null check (sender_index in (1, 2)),
  client_nonce uuid not null,
  content text not null check (char_length(content) between 1 and 1000),
  created_at timestamptz not null default now(),
  unique (conversation_id, sender_index, client_nonce)
);
create index messages_conversation_created_idx on public.messages(conversation_id, created_at desc);
create index messages_sender_rate_idx on public.messages(conversation_id, sender_index, created_at desc);

create table public.user_blocks (
  id uuid primary key default gen_random_uuid(),
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (blocker_id <> blocked_id),
  unique (blocker_id, blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks(blocked_id, blocker_id);

create table public.user_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  reason text not null check (reason in ('harassment', 'sexual-content', 'spam', 'threats', 'other')),
  created_at timestamptz not null default now(),
  unique (reporter_id, conversation_id),
  check (reporter_id <> reported_id)
);
create index user_reports_created_idx on public.user_reports(created_at desc);

create function public.create_guest_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, 'Guest-' || upper(substr(replace(new.id::text, '-', ''), 1, 6)))
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created_profile after insert on auth.users
for each row execute function public.create_guest_profile();

create function public.matchmaking_step()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_candidate uuid;
  v_conversation uuid;
  v_index smallint;
  v_last_matchmaking_at timestamptz;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  -- Serialize the pick-and-claim step across all Vercel instances.
  perform pg_advisory_xact_lock(hashtextextended('open-chat-matchmaking', 0));
  select p.last_matchmaking_at into v_last_matchmaking_at from public.profiles p where p.id = v_user for update;
  if v_last_matchmaking_at > now() - interval '1 second' then raise exception 'RATE_LIMITED'; end if;
  update public.profiles set last_matchmaking_at = now() where id = v_user;

  update public.conversations c set status = 'ended', ended_at = now(), ended_reason = 'disconnect'
  where c.status = 'active' and exists (
    select 1 from public.conversation_participants p
    where p.conversation_id = c.id and p.last_seen_at < now() - interval '90 seconds'
  );
  delete from public.active_conversations a
  where not exists (select 1 from public.conversations c where c.id = a.conversation_id and c.status = 'active');
  delete from public.matchmaking_queue q where q.last_seen_at < now() - interval '75 seconds';
  delete from public.match_events e where e.created_at < now() - interval '1 day';

  select a.conversation_id, p.participant_index into v_conversation, v_index
  from public.active_conversations a
  join public.conversation_participants p on p.conversation_id = a.conversation_id and p.user_id = v_user
  join public.conversations c on c.id = a.conversation_id and c.status = 'active'
  where a.user_id = v_user;
  if v_conversation is not null then
    update public.conversation_participants set last_seen_at = now()
    where conversation_id = v_conversation and user_id = v_user;
    return jsonb_build_object('state', 'matched', 'conversation_id', v_conversation);
  end if;

  insert into public.matchmaking_queue (user_id, enqueued_at, last_seen_at)
  values (v_user, now(), now()) on conflict (user_id) do update set last_seen_at = now();

  select q.user_id into v_candidate from public.matchmaking_queue q
  where q.user_id <> v_user and q.last_seen_at >= now() - interval '75 seconds'
    and not exists (select 1 from public.active_conversations a where a.user_id = q.user_id)
    and not exists (select 1 from public.user_blocks b where
      (b.blocker_id = v_user and b.blocked_id = q.user_id) or (b.blocker_id = q.user_id and b.blocked_id = v_user))
  order by random() limit 1 for update of q;

  if v_candidate is null then return jsonb_build_object('state', 'waiting'); end if;
  insert into public.conversations default values returning id into v_conversation;
  insert into public.conversation_participants (conversation_id, user_id, participant_index)
  values (v_conversation, v_user, 1), (v_conversation, v_candidate, 2);
  insert into public.active_conversations (user_id, conversation_id)
  values (v_user, v_conversation), (v_candidate, v_conversation);
  insert into public.match_events (user_id, conversation_id) values (v_user, v_conversation), (v_candidate, v_conversation);
  delete from public.matchmaking_queue where user_id in (v_user, v_candidate);
  return jsonb_build_object('state', 'matched', 'conversation_id', v_conversation);
end;
$$;

create function public.leave_matchmaking()
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_conversation uuid;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  perform pg_advisory_xact_lock(hashtextextended('open-chat-matchmaking', 0));
  delete from public.matchmaking_queue where user_id = v_user;
  select a.conversation_id into v_conversation from public.active_conversations a where a.user_id = v_user;
  if v_conversation is not null then
    update public.conversations set status = 'ended', ended_at = now(), ended_reason = 'ended'
      where id = v_conversation and status = 'active';
    delete from public.active_conversations where conversation_id = v_conversation;
  end if;
end;
$$;

create function public.get_conversation_state(p_conversation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid(); v_status public.conversation_status; v_index smallint; v_partner_seen timestamptz;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select c.status, own.participant_index, partner.last_seen_at into v_status, v_index, v_partner_seen
  from public.conversations c
  join public.conversation_participants own on own.conversation_id = c.id and own.user_id = v_user
  join public.conversation_participants partner on partner.conversation_id = c.id and partner.user_id <> v_user
  where c.id = p_conversation_id;
  if not found then raise exception 'NOT_A_PARTICIPANT'; end if;
  return jsonb_build_object('status', v_status, 'participant_index', v_index,
    'partner_online', v_status = 'active' and v_partner_seen >= now() - interval '90 seconds');
end;
$$;

create function public.send_message(p_conversation_id uuid, p_client_nonce uuid, p_content text)
returns public.messages
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid(); v_index smallint; v_message public.messages; v_content text := btrim(p_content);
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if v_content is null or char_length(v_content) = 0 then raise exception 'MESSAGE_EMPTY'; end if;
  if char_length(v_content) > 1000 then raise exception 'MESSAGE_TOO_LONG'; end if;
  select p.participant_index into v_index from public.conversation_participants p
  join public.conversations c on c.id = p.conversation_id
  where p.conversation_id = p_conversation_id and p.user_id = v_user and c.status = 'active'
  for update of c;
  if v_index is null then raise exception 'CONVERSATION_ENDED'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 1));
  select * into v_message from public.messages
  where conversation_id = p_conversation_id and sender_index = v_index and client_nonce = p_client_nonce;
  if found then return v_message; end if;
  if (select count(*) from public.messages m where m.conversation_id = p_conversation_id
      and m.sender_index = v_index and m.created_at > now() - interval '10 seconds') >= 8 then
    raise exception 'RATE_LIMITED';
  end if;
  if (select count(*) from (select m.content from public.messages m where m.conversation_id = p_conversation_id
      and m.sender_index = v_index order by m.created_at desc limit 3) recent where recent.content = v_content) >= 2 then
    raise exception 'RATE_LIMITED';
  end if;
  insert into public.messages (conversation_id, sender_index, client_nonce, content)
  values (p_conversation_id, v_index, p_client_nonce, v_content) returning * into v_message;
  return v_message;
end;
$$;

create function public.heartbeat_conversation(p_conversation_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid(); v_partner_seen timestamptz; v_status public.conversation_status;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if not exists (select 1 from public.conversation_participants p where p.conversation_id = p_conversation_id and p.user_id = v_user) then raise exception 'NOT_A_PARTICIPANT'; end if;
  perform 1 from public.conversations c where c.id = p_conversation_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  update public.conversation_participants set last_seen_at = now() where conversation_id = p_conversation_id and user_id = v_user;
  select p.last_seen_at into v_partner_seen from public.conversation_participants p
  where p.conversation_id = p_conversation_id and p.user_id <> v_user;
  select c.status into v_status from public.conversations c where c.id = p_conversation_id;
  if v_status = 'active' and v_partner_seen < now() - interval '90 seconds' then
    update public.conversations set status = 'ended', ended_at = now(), ended_reason = 'disconnect' where id = p_conversation_id;
    delete from public.active_conversations where conversation_id = p_conversation_id;
    v_status := 'ended';
  end if;
  return jsonb_build_object('status', v_status, 'partner_online', v_status = 'active' and v_partner_seen >= now() - interval '90 seconds');
end;
$$;

create function public.end_conversation(p_conversation_id uuid, p_reason text default 'ended')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if p_reason not in ('next', 'ended') then raise exception 'INVALID_ACTION'; end if;
  if not exists (select 1 from public.conversation_participants p where p.conversation_id = p_conversation_id and p.user_id = auth.uid()) then raise exception 'NOT_A_PARTICIPANT'; end if;
  update public.conversations set status = 'ended', ended_at = now(), ended_reason = p_reason where id = p_conversation_id and status = 'active';
  delete from public.active_conversations where conversation_id = p_conversation_id;
end;
$$;

create function public.report_or_block(p_conversation_id uuid, p_action text, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_user uuid := auth.uid(); v_partner uuid;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if not exists (select 1 from public.conversation_participants p where p.conversation_id = p_conversation_id and p.user_id = v_user) then raise exception 'NOT_A_PARTICIPANT'; end if;
  if p_action = 'block' then
    perform pg_advisory_xact_lock(hashtextextended('open-chat-matchmaking', 0));
  elsif p_action <> 'report' then
    raise exception 'INVALID_ACTION';
  end if;
  perform 1 from public.conversations c where c.id = p_conversation_id for update;
  if not found then raise exception 'NOT_FOUND'; end if;
  select p.user_id into v_partner from public.conversation_participants p
    where p.conversation_id = p_conversation_id and p.user_id <> v_user;
  if v_partner is null or not exists (select 1 from public.conversation_participants p where p.conversation_id = p_conversation_id and p.user_id = v_user) then raise exception 'NOT_A_PARTICIPANT'; end if;
  if p_action = 'block' then
    insert into public.user_blocks (blocker_id, blocked_id) values (v_user, v_partner) on conflict (blocker_id, blocked_id) do nothing;
    with ended as (
      update public.conversations c set status = 'ended', ended_at = now(), ended_reason = 'blocked'
      where c.status = 'active'
        and exists (select 1 from public.conversation_participants p where p.conversation_id = c.id and p.user_id = v_user)
        and exists (select 1 from public.conversation_participants p where p.conversation_id = c.id and p.user_id = v_partner)
      returning c.id
    )
    delete from public.active_conversations a using ended e where a.conversation_id = e.id;
  elsif p_action = 'report' then
    if p_reason is null or p_reason not in ('harassment', 'sexual-content', 'spam', 'threats', 'other') then raise exception 'INVALID_ACTION'; end if;
    insert into public.user_reports (reporter_id, reported_id, conversation_id, reason)
      values (v_user, v_partner, p_conversation_id, p_reason) on conflict (reporter_id, conversation_id) do nothing;
    update public.conversations set status = 'ended', ended_at = now(), ended_reason = 'reported' where id = p_conversation_id and status = 'active';
    delete from public.active_conversations where conversation_id = p_conversation_id;
  else raise exception 'INVALID_ACTION';
  end if;
  return jsonb_build_object('action', p_action);
end;
$$;

create function public.is_conversation_participant(p_conversation_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.conversation_participants p
    where p.conversation_id = p_conversation_id and p.user_id = (select auth.uid()));
$$;

alter table public.profiles enable row level security;
alter table public.matchmaking_queue enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_participants enable row level security;
alter table public.active_conversations enable row level security;
alter table public.match_events enable row level security;
alter table public.messages enable row level security;
alter table public.user_blocks enable row level security;
alter table public.user_reports enable row level security;

create policy "participants can read their conversations" on public.conversations
  for select to authenticated using (public.is_conversation_participant(conversations.id));
create policy "participants can read their messages" on public.messages
  for select to authenticated using (public.is_conversation_participant(messages.conversation_id));
create policy "users can read their match events" on public.match_events
  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.profiles, public.matchmaking_queue, public.conversations, public.conversation_participants,
  public.active_conversations, public.match_events, public.messages, public.user_blocks, public.user_reports from public, anon, authenticated;
grant select on public.conversations, public.messages, public.match_events to authenticated;
revoke all on function public.matchmaking_step() from public, anon;
revoke all on function public.leave_matchmaking() from public, anon;
revoke all on function public.get_conversation_state(uuid) from public, anon;
revoke all on function public.send_message(uuid, uuid, text) from public, anon;
revoke all on function public.heartbeat_conversation(uuid) from public, anon;
revoke all on function public.end_conversation(uuid, text) from public, anon;
revoke all on function public.report_or_block(uuid, text, text) from public, anon;
revoke all on function public.is_conversation_participant(uuid) from public, anon;
grant execute on function public.matchmaking_step() to authenticated;
grant execute on function public.leave_matchmaking() to authenticated;
grant execute on function public.get_conversation_state(uuid) to authenticated;
grant execute on function public.send_message(uuid, uuid, text) to authenticated;
grant execute on function public.heartbeat_conversation(uuid) to authenticated;
grant execute on function public.end_conversation(uuid, text) to authenticated;
grant execute on function public.report_or_block(uuid, text, text) to authenticated;
grant execute on function public.is_conversation_participant(uuid) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversations') then
    alter publication supabase_realtime add table public.conversations;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'match_events') then
    alter publication supabase_realtime add table public.match_events;
  end if;
end;
$$;

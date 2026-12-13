begin;

alter table public.matchmaking_queue
  add column if not exists chat_mode text not null default 'text';
alter table public.conversations
  add column if not exists chat_mode text not null default 'text';

alter table public.matchmaking_queue
  add constraint matchmaking_queue_chat_mode_check check (chat_mode in ('text', 'video'));
alter table public.conversations
  add constraint conversations_chat_mode_check check (chat_mode in ('text', 'video'));

create index if not exists matchmaking_queue_mode_seen_idx
  on public.matchmaking_queue(chat_mode, last_seen_at);

drop function if exists public.matchmaking_step();

create function public.matchmaking_step(p_mode text default 'text')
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
  v_active_mode text;
  v_last_matchmaking_at timestamptz;
  v_mode text := lower(btrim(coalesce(p_mode, '')));
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  if v_mode not in ('text', 'video') then raise exception 'INVALID_MODE'; end if;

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

  select a.conversation_id, p.participant_index, c.chat_mode
    into v_conversation, v_index, v_active_mode
  from public.active_conversations a
  join public.conversation_participants p on p.conversation_id = a.conversation_id and p.user_id = v_user
  join public.conversations c on c.id = a.conversation_id and c.status = 'active'
  where a.user_id = v_user;
  if v_conversation is not null then
    if v_active_mode <> v_mode then
      return jsonb_build_object('state', 'mode_mismatch', 'active_mode', v_active_mode);
    end if;
    update public.conversation_participants set last_seen_at = now()
    where conversation_id = v_conversation and user_id = v_user;
    return jsonb_build_object('state', 'matched', 'conversation_id', v_conversation);
  end if;

  insert into public.matchmaking_queue as existing_queue (user_id, chat_mode, enqueued_at, last_seen_at)
  values (v_user, v_mode, now(), now())
  on conflict (user_id) do update set
    enqueued_at = case when existing_queue.chat_mode <> excluded.chat_mode
      then excluded.enqueued_at else existing_queue.enqueued_at end,
    chat_mode = excluded.chat_mode,
    last_seen_at = excluded.last_seen_at;

  select q.user_id into v_candidate from public.matchmaking_queue q
  where q.user_id <> v_user and q.chat_mode = v_mode and q.last_seen_at >= now() - interval '75 seconds'
    and not exists (select 1 from public.active_conversations a where a.user_id = q.user_id)
    and not exists (select 1 from public.user_blocks b where
      (b.blocker_id = v_user and b.blocked_id = q.user_id) or (b.blocker_id = q.user_id and b.blocked_id = v_user))
  order by random() limit 1 for update of q;

  if v_candidate is null then return jsonb_build_object('state', 'waiting'); end if;
  insert into public.conversations (chat_mode) values (v_mode) returning id into v_conversation;
  insert into public.conversation_participants (conversation_id, user_id, participant_index)
  values (v_conversation, v_user, 1), (v_conversation, v_candidate, 2);
  insert into public.active_conversations (user_id, conversation_id)
  values (v_user, v_conversation), (v_candidate, v_conversation);
  insert into public.match_events (user_id, conversation_id)
  values (v_user, v_conversation), (v_candidate, v_conversation);
  delete from public.matchmaking_queue where user_id in (v_user, v_candidate);
  return jsonb_build_object('state', 'matched', 'conversation_id', v_conversation);
end;
$$;

create or replace function public.get_conversation_state(p_conversation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_status public.conversation_status;
  v_mode text;
  v_index smallint;
  v_partner_seen timestamptz;
begin
  if v_user is null then raise exception 'NOT_AUTHENTICATED'; end if;
  select c.status, c.chat_mode, own.participant_index, partner.last_seen_at
    into v_status, v_mode, v_index, v_partner_seen
  from public.conversations c
  join public.conversation_participants own on own.conversation_id = c.id and own.user_id = v_user
  join public.conversation_participants partner on partner.conversation_id = c.id and partner.user_id <> v_user
  where c.id = p_conversation_id;
  if not found then raise exception 'NOT_A_PARTICIPANT'; end if;
  return jsonb_build_object('status', v_status, 'chat_mode', v_mode, 'participant_index', v_index,
    'partner_online', v_status = 'active' and v_partner_seen >= now() - interval '90 seconds');
end;
$$;

revoke all on function public.matchmaking_step(text) from public, anon;
grant execute on function public.matchmaking_step(text) to authenticated;

commit;

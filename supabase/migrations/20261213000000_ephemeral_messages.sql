begin;

do $$
begin
  if exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime drop table public.messages;
  end if;
end;
$$;

drop function if exists public.send_message(uuid, uuid, text);
drop table if exists public.messages;

create function public.chat_conversation_id_from_topic(p_topic text)
returns uuid
language sql immutable set search_path = ''
as $$
  select case
    when p_topic ~* '^conversation:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then substring(p_topic from 13)::uuid
    else null
  end;
$$;

create function public.is_active_conversation_participant(p_conversation_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.conversation_participants p
    join public.conversations c on c.id = p.conversation_id
    where p.conversation_id = p_conversation_id
      and p.user_id = (select auth.uid())
      and c.status = 'active'
  );
$$;

revoke all on function public.chat_conversation_id_from_topic(text) from public, anon;
revoke all on function public.is_active_conversation_participant(uuid) from public, anon;
grant execute on function public.chat_conversation_id_from_topic(text) to authenticated;
grant execute on function public.is_active_conversation_participant(uuid) to authenticated;

create policy "active participants can receive chat broadcasts"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.is_active_conversation_participant(
      public.chat_conversation_id_from_topic((select realtime.topic()))
    )
  );

create policy "active participants can send chat broadcasts"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.is_active_conversation_participant(
      public.chat_conversation_id_from_topic((select realtime.topic()))
    )
  );

commit;

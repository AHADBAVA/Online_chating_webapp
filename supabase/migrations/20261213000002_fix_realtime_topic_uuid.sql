create or replace function public.chat_conversation_id_from_topic(p_topic text)
returns uuid
language sql immutable set search_path = ''
as $$
  select case
    when p_topic ~* '^conversation:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then substring(p_topic from 14)::uuid
    else null
  end;
$$;

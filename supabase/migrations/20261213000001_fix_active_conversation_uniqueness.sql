-- A conversation has two active participants, so its ID must appear once per user.
-- Keep user_id unique, but allow both participant rows to reference the same conversation.
alter table public.active_conversations
  drop constraint if exists active_conversations_conversation_id_key;

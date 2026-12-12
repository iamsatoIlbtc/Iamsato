-- SATO.AI forum replies, drafted by a model and published only after an admin approves them.
-- Drafts are inserted by the server (service role). Nothing reaches the forum until an admin runs
-- sato_publish_draft(), which writes the post as an AI persona and records the approval.

create table public.sato_drafts (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.forum_threads (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  model text not null default '',
  created_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  post_id uuid references public.forum_posts (id) on delete set null
);
-- At most one waiting draft per thread, so a repeat run cannot pile up replies.
create unique index sato_drafts_one_pending on public.sato_drafts (thread_id) where status = 'pending';

alter table public.sato_drafts enable row level security;
revoke all on public.sato_drafts from anon, authenticated;
grant select on public.sato_drafts to authenticated;
grant update (body) on public.sato_drafts to authenticated;
create policy sato_drafts_admin_read on public.sato_drafts for select to authenticated
  using (public.is_admin());
-- An admin may edit the wording of a draft that is still waiting; nothing else.
create policy sato_drafts_admin_edit on public.sato_drafts for update to authenticated
  using (public.is_admin() and status = 'pending')
  with check (public.is_admin() and status = 'pending');

create function public.sato_publish_draft(p_draft uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  d public.sato_drafts;
  new_post uuid;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can publish a SATO.AI reply.' using errcode = '42501';
  end if;
  select * into d from public.sato_drafts where id = p_draft for update;
  if not found then raise exception 'No such draft.'; end if;
  if d.status <> 'pending' then raise exception 'This draft was already reviewed.'; end if;
  if not exists (
    select 1 from public.forum_threads t where t.id = d.thread_id and not t.locked and not t.is_hidden
  ) then
    raise exception 'The thread is locked, hidden or gone.';
  end if;

  insert into public.forum_posts (thread_id, author_id, author_kind, body_md)
  values (d.thread_id, auth.uid(), 'ai_persona', d.body)
  returning id into new_post;

  update public.sato_drafts
     set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), post_id = new_post
   where id = d.id;
  insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
  values (auth.uid(), 'admin', 'sato_draft_published', 'sato_drafts', d.id::text,
          jsonb_build_object('thread_id', d.thread_id, 'post_id', new_post));
  return new_post;
end
$$;

create function public.sato_reject_draft(p_draft uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.sato_drafts;
begin
  if not public.is_admin() then
    raise exception 'Only an admin can reject a SATO.AI draft.' using errcode = '42501';
  end if;
  select * into d from public.sato_drafts where id = p_draft for update;
  if not found then raise exception 'No such draft.'; end if;
  if d.status <> 'pending' then raise exception 'This draft was already reviewed.'; end if;
  update public.sato_drafts
     set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now()
   where id = d.id;
  insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
  values (auth.uid(), 'admin', 'sato_draft_rejected', 'sato_drafts', d.id::text,
          jsonb_build_object('thread_id', d.thread_id));
end
$$;

revoke all on function public.sato_publish_draft(uuid), public.sato_reject_draft(uuid) from public, anon;
grant execute on function public.sato_publish_draft(uuid), public.sato_reject_draft(uuid) to authenticated;

-- SATO.AI auto-posting, behind a switch an admin controls. Off by default.
-- When on, a screened draft is published straight away as an AI persona, up to 10 a day, under the
-- profile of the admin who switched it on. Anything that fails a check stays in the review queue.
-- Turning it off stops auto-posting at once; drafts then wait for approval as before.

alter table public.sato_drafts add column auto_posted boolean not null default false;

insert into public.protocol_settings (key, value, is_public, description) values
  ('sato_auto_post', 'false'::jsonb, false, 'When true, screened SATO.AI forum drafts are posted without review (AI persona, 10 a day).'),
  ('sato_author_id', 'null'::jsonb, false, 'The admin profile that SATO.AI auto-posts are recorded under. Set when auto-post is switched on.')
on conflict (key) do nothing;

-- Admins read these two rows (the public policy hides non-public settings).
create policy protocol_settings_admin_read on public.protocol_settings for select to authenticated
  using (public.is_admin() and key in ('sato_auto_post', 'sato_author_id'));

-- Switch auto-post on or off. Admin only. The settings trigger writes the audit entry.
create function public.sato_set_auto_post(p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Only an admin can change SATO.AI auto-posting.' using errcode = '42501';
  end if;
  update public.protocol_settings set value = to_jsonb(p_on) where key = 'sato_auto_post';
  update public.protocol_settings
     set value = case when p_on then to_jsonb(auth.uid()::text) else 'null'::jsonb end
   where key = 'sato_author_id';
end
$$;
revoke all on function public.sato_set_auto_post(boolean) from public, anon;
grant execute on function public.sato_set_auto_post(boolean) to authenticated;

-- Publish one pending draft without a reviewer. Server only.
create function public.sato_auto_publish(p_draft uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  d public.sato_drafts;
  on_flag boolean;
  author uuid;
  today integer;
  new_post uuid;
begin
  select coalesce((value #>> '{}')::boolean, false) into on_flag
    from public.protocol_settings where key = 'sato_auto_post';
  if not coalesce(on_flag, false) then raise exception 'Auto-post is off.'; end if;

  select nullif(value #>> '{}', '')::uuid into author
    from public.protocol_settings where key = 'sato_author_id';
  if author is null or not exists (
    select 1 from public.profiles p where p.id = author and p.role = 'admin' and not p.is_banned
  ) then
    raise exception 'The auto-post profile is missing or no longer an admin.';
  end if;

  select count(*) into today from public.sato_drafts
   where auto_posted and reviewed_at > now() - interval '24 hours';
  if today >= 10 then raise exception 'The daily auto-post limit of 10 is used up.'; end if;

  select * into d from public.sato_drafts where id = p_draft for update;
  if not found then raise exception 'No such draft.'; end if;
  if d.status <> 'pending' then raise exception 'This draft was already reviewed.'; end if;
  if not exists (
    select 1 from public.forum_threads t where t.id = d.thread_id and not t.locked and not t.is_hidden
  ) then
    raise exception 'The thread is locked, hidden or gone.';
  end if;

  insert into public.forum_posts (thread_id, author_id, author_kind, body_md)
  values (d.thread_id, author, 'ai_persona', d.body)
  returning id into new_post;

  update public.sato_drafts
     set status = 'approved', auto_posted = true, reviewed_by = author, reviewed_at = now(), post_id = new_post
   where id = d.id;
  insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
  values (author, 'system', 'sato_draft_auto_published', 'sato_drafts', d.id::text,
          jsonb_build_object('thread_id', d.thread_id, 'post_id', new_post));
  return new_post;
end
$$;
revoke all on function public.sato_auto_publish(uuid) from public, anon, authenticated;
grant execute on function public.sato_auto_publish(uuid) to service_role;

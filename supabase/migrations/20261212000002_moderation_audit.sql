-- Moderation leaves a trail. Every moderator action on the forum is written to the append-only audit
-- log by the database itself, so no client code can skip it. Authors editing their own text is not
-- moderation and is not logged here.

create function public.forum_moderation_audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  author uuid;
  what text;
  details jsonb;
begin
  -- Only a signed-in moderator or admin acting through the API is a moderation action. The service
  -- role (no auth.uid) writes its own audit rows where it acts.
  if actor is null or not public.is_moderator() then
    return coalesce(new, old);
  end if;

  if tg_table_name = 'forum_reports' then
    if new.status is distinct from old.status then
      insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
      values (actor, case when public.is_admin() then 'admin' else 'user' end, 'forum_report_' || new.status,
              'forum_reports', new.id::text,
              jsonb_build_object('from', old.status, 'thread_id', new.thread_id, 'post_id', new.post_id));
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    author := old.author_id;
    what := tg_table_name || '_deleted';
    details := jsonb_build_object('author_id', author);
    insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
    values (actor, case when public.is_admin() then 'admin' else 'user' end, what, tg_table_name, old.id::text, details);
    return old;
  end if;

  details := '{}'::jsonb;
  if new.is_hidden is distinct from old.is_hidden then
    details := details || jsonb_build_object('is_hidden', new.is_hidden);
  end if;
  if tg_table_name = 'forum_threads' then
    if new.pinned is distinct from old.pinned then
      details := details || jsonb_build_object('pinned', new.pinned);
    end if;
    if new.locked is distinct from old.locked then
      details := details || jsonb_build_object('locked', new.locked);
    end if;
  end if;
  if new.body_md is distinct from old.body_md and new.author_id is distinct from actor then
    details := details || jsonb_build_object('body_edited_by_moderator', true);
  end if;

  if details <> '{}'::jsonb then
    insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
    values (actor, case when public.is_admin() then 'admin' else 'user' end, tg_table_name || '_moderated',
            tg_table_name, new.id::text, details || jsonb_build_object('author_id', new.author_id));
  end if;
  return new;
end
$$;
revoke all on function public.forum_moderation_audit() from public, anon, authenticated;

create trigger forum_threads_moderation_audit after update or delete on public.forum_threads
  for each row execute function public.forum_moderation_audit();
create trigger forum_posts_moderation_audit after update or delete on public.forum_posts
  for each row execute function public.forum_moderation_audit();
create trigger forum_reports_moderation_audit after update on public.forum_reports
  for each row execute function public.forum_moderation_audit();

-- Moderators need to see who wrote what they are asked to judge, but never more than that.
-- (profiles are already world-readable by design: username and display name only.)

-- A member may report a given thread or post once, so one person cannot bury the queue.
create unique index forum_reports_one_per_reporter_thread
  on public.forum_reports (reporter_id, thread_id) where thread_id is not null;
create unique index forum_reports_one_per_reporter_post
  on public.forum_reports (reporter_id, post_id) where post_id is not null;

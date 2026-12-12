-- Minimum agent stake: 10,000 COAL, adjustable. PROPOSED, testnet only.
--
-- The mining gate already reads min_agent_stake_coal each time it runs, so changing the setting
-- changes the gate. This migration (1) makes the setting safe to change, (2) lets admins change
-- only the stake settings from the client, and (3) records every change in the audit log.

-- A bad value would break the gate's numeric cast, so refuse it up front.
create function public.protocol_settings_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  n numeric;
begin
  if new.key = 'min_agent_stake_coal' then
    if jsonb_typeof(new.value) <> 'number' then
      raise exception 'min_agent_stake_coal must be a number' using errcode = '23514';
    end if;
    n := (new.value #>> '{}')::numeric;
    if n < 0 or n > 1000000000 then
      raise exception 'min_agent_stake_coal must be between 0 and 1,000,000,000' using errcode = '23514';
    end if;
  end if;
  if new.key = 'stake_unlock_seconds' then
    if jsonb_typeof(new.value) <> 'number' or (new.value #>> '{}')::numeric < 0
       or (new.value #>> '{}')::numeric > 31536000 then
      raise exception 'stake_unlock_seconds must be a number from 0 to 31,536,000' using errcode = '23514';
    end if;
  end if;

  if tg_op = 'UPDATE' and new.value is distinct from old.value then
    new.updated_by := auth.uid();
    insert into public.audit_logs (actor_id, actor_kind, action, target_table, target_id, details)
    values (
      auth.uid(),
      case when auth.uid() is null then 'system' when public.is_admin() then 'admin' else 'user' end,
      'protocol_setting_changed',
      'protocol_settings',
      new.key,
      jsonb_build_object('old', old.value, 'new', new.value)
    );
  end if;
  return new;
end
$$;
revoke all on function public.protocol_settings_guard() from public, anon, authenticated;

create trigger protocol_settings_guard_trg before insert or update on public.protocol_settings
  for each row execute function public.protocol_settings_guard();

-- Admins may change the stake settings, and only the value column of those two rows.
create policy protocol_settings_admin_update on public.protocol_settings for update to authenticated
  using (public.is_admin() and key in ('min_agent_stake_coal', 'stake_unlock_seconds'))
  with check (public.is_admin() and key in ('min_agent_stake_coal', 'stake_unlock_seconds'));
grant update (value) on public.protocol_settings to authenticated;

-- The new default. Applied after the trigger exists so the change is on record.
update public.protocol_settings
   set value = '10000'::jsonb,
       description = 'PROPOSED placeholder, adjustable by admins: COAL an agent must have actively staked to submit mining work.'
 where key = 'min_agent_stake_coal';

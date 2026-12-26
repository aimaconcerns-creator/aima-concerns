begin;
set local lock_timeout='5s';
-- Retire only monthly posting restrictions. Preserve all period and audit rows.
do $check$
begin
 if exists(select from pg_trigger where tgrelid='public.finance_journals'::regclass
   and tgname='finance_open_period_guard'
   and tgfoid<>'finance_internal.guard_open_period()'::regprocedure)
 then raise exception 'Unexpected period trigger version'; end if;
 if not exists(select from pg_trigger where tgrelid='public.finance_journals'::regclass
   and tgname='finance_journal_protection' and tgenabled in ('O','A'))
 or not exists(select from pg_trigger where tgrelid='public.finance_journal_lines'::regclass
   and tgname='finance_journal_line_protection' and tgenabled in ('O','A'))
 then raise exception 'Check journal safeguards first'; end if;
end $check$;
drop trigger if exists finance_open_period_guard on public.finance_journals;
revoke execute on function public.finance_set_period(date,text,text),
 finance_internal.set_period(date,text,text) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
select not exists(select from pg_trigger where tgrelid='public.finance_journals'::regclass
 and tgname='finance_open_period_guard') as period_lock_removed,
 exists(select from pg_trigger where tgrelid='public.finance_journals'::regclass
 and tgname='finance_journal_protection' and tgenabled in ('O','A')) as journal_guard,
 exists(select from pg_trigger where tgrelid='public.finance_journal_lines'::regclass
 and tgname='finance_journal_line_protection' and tgenabled in ('O','A')) as line_guard;

begin;
create function public.finance_audit_register_17q(p_kind text,p_query text,p_from date,p_to date,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is not true or not exists(
 select 1 from public.staff where id=auth.uid() and role in ('Super Admin','Accounts Officer'))
 then raise exception 'Finance access required' using errcode='42501'; end if;
 if p_offset is null or p_offset not between 0 and 1000000 or length(p_query)>100 or p_from>p_to
 or p_kind is null or p_kind not in ('All','Journal','Reversal','Period','Party','Agency','Agency ledger','Top-up')
 then raise exception 'Invalid audit filter'; end if;
 with events(kind,event_id,dt,actor,action,ref,detail) as (
 select 'Journal',j.id::text,j.posted_at,j.posted_by,'Posted '||j.source_type,j.source_reference,'Journal date '||j.journal_date::text
 from public.finance_journals j where j.status='Posted' and not exists(select 1 from public.finance_journal_reversals r where r.reversal_journal_id=j.id)
 union all
 select 'Reversal',r.reversal_journal_id::text,r.reversed_at,r.reversed_by,'Journal reversed',o.source_reference||' → '||n.source_reference,r.reason
 from public.finance_journal_reversals r join public.finance_journals o on o.id=r.original_journal_id join public.finance_journals n on n.id=r.reversal_journal_id
 union all
 select 'Period',id::text,changed_at,changed_by,coalesce(previous_status,'New')||' → '||new_status,month_start::text,reason from public.finance_period_audit
 union all
 select 'Party',h.id::text,h.changed_at,h.changed_by,h.action,coalesce(p.party_code,h.party_id::text),p.name
 from public.finance_party_profile_audit h left join public.parties p on p.id=h.party_id
 union all
 select 'Agency',h.id::text,h.created_at,h.changed_by,'Agency controls',coalesce(t.agency_name,h.agency_id::text),
 concat('Limit ',coalesce(h.old_credit_limit::text,'—'),' → ',coalesce(h.new_credit_limit::text,'—'),'; frozen ',coalesce(h.old_frozen::text,'—'),' → ',coalesce(h.new_frozen::text,'—'),'. ',h.reason)
 from public.agency_financial_audit h left join public.travel_agencies t on t.id=h.agency_id
 union all
 select 'Agency ledger',l.id::text,l.created_at,l.created_by,l.transaction_type,coalesce(l.reference,l.id::text),
 concat(t.agency_name,' · Amount ',l.amount,' · Balance ',l.balance_after)
 from public.agency_ledger_entries l left join public.travel_agencies t on t.id=l.agency_id
 union all
 select 'Top-up',q.id::text,q.reviewed_at,q.reviewed_by,q.status,coalesce(w.receipt_number,q.id::text),concat('PKR ',q.amount,' · ',q.payment_method)
 from public.topup_requests q left join public.finance_wallet_receipts w on w.request_id=q.id
 where q.reviewed_at is not null and q.status in ('Approved','Rejected')
 ), filtered as (
 select e.*,coalesce(nullif(trim(s.full_name),''),e.actor::text,'Unrecorded') staff_name from events e left join public.staff s on s.id=e.actor
 where (p_kind='All' or e.kind=p_kind)
 and (p_from is null or e.dt >= (p_from::timestamp at time zone 'Asia/Karachi'))
 and (p_to is null or e.dt < ((p_to+1)::timestamp at time zone 'Asia/Karachi'))
 and strpos(lower(concat_ws(' ',s.full_name,e.actor,e.kind,e.action,e.ref,e.detail,e.event_id)),lower(trim(coalesce(p_query,''))))>0
 ), page_rows as (select * from filtered order by dt desc nulls last,kind,event_id limit 30 offset p_offset)
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(to_jsonb(x) order by dt desc nulls last,kind,event_id) from page_rows x),'[]'::jsonb)) into result;
 return result;
end $$;
revoke all on function public.finance_audit_register_17q(text,text,date,date,integer) from public,anon,authenticated,service_role;
grant execute on function public.finance_audit_register_17q(text,text,date,date,integer) to authenticated;
do $$
begin
 begin
 perform public.finance_audit_register_17q('All','',null,null,0);
 raise exception 'Unexpected access without user';
 exception when insufficient_privilege then null;
 end;
end $$;
commit;
select has_function_privilege('anon','public.finance_audit_register_17q(text,text,date,date,integer)','execute') as guest_read,
has_function_privilege('authenticated','public.finance_audit_register_17q(text,text,date,date,integer)','execute') as authenticated_execute;

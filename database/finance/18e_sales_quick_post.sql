begin;
create or replace function public.finance_save_post_18e(
 p_id uuid,p_version integer,p_party uuid,p_customer text,p_date date,p_channel text,
 p_discount numeric,p_lines jsonb,p_earned boolean
) returns jsonb language plpgsql security invoker set search_path='' as $body$
declare
 saved integer;
 profile jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is not true then
  raise exception 'Finance access required.' using errcode='42501';
 end if;
 if p_earned is not true or p_party is null or p_id is null then
  raise exception 'Select a party before posting.';
 end if;
 profile:=public.finance_get_party_profile(p_party);
 if profile->>'id' is distinct from p_party::text or btrim(profile->>'name') is distinct from btrim(p_customer)
 then raise exception 'Party details changed. Select the party again.'; end if;
 -- Both routines share the same transaction and draft advisory lock.
 -- An identical retry resolves to the same version and official invoice.
 saved:=public.finance_save_sales_draft(p_id,p_version,p_customer,p_date,p_channel,p_discount,p_lines);
 return public.finance_issue_sales_invoice(p_id,saved,p_party,p_earned);
end $body$;
revoke all on function public.finance_save_post_18e(uuid,integer,uuid,text,date,text,numeric,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function public.finance_save_post_18e(uuid,integer,uuid,text,date,text,numeric,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_save_post_18e(uuid,integer,uuid,text,date,text,numeric,jsonb,boolean)','execute') guest_post,
 has_function_privilege('authenticated','public.finance_save_post_18e(uuid,integer,uuid,text,date,text,numeric,jsonb,boolean)','execute') authenticated_execute,
 has_table_privilege('authenticated','public.finance_sales_invoices','insert') direct_insert;

begin;
create or replace function public.finance_unified_statement_18c(p_party uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
declare result jsonb;
begin
 if auth.uid() is null or public.can_access_accounts() is distinct from true
 then raise exception 'Finance access required' using errcode='42501'; end if;
 if p_party is null or not coalesce(isfinite(p_from),true) or not coalesce(isfinite(p_to),true) or p_from>p_to
 then raise exception 'Invalid statement range'; end if;
 with movements as materialized (
 select m.*,
 case when ledger_type='AR' then increase else decrease end dr,
 case when ledger_type='AR' then decrease else increase end cr
 from public.finance_party_movements m where party_id=p_party
 and (p_to is null or transaction_date<=p_to)
 ), totals as (
 select coalesce(sum(dr-cr) filter(where transaction_date<p_from),0) opening,
 coalesce(sum(dr) filter(where p_from is null or transaction_date>=p_from),0) debits,
 coalesce(sum(cr) filter(where p_from is null or transaction_date>=p_from),0) credits,
 coalesce(sum(dr-cr),0) closing,
 count(*) filter(where p_from is null or transaction_date>=p_from) n
 from movements
 ), period_rows as (
 select m.*,row_number() over(order by transaction_date,created_at,reference,transaction_id,transaction_type) pos
 from movements m where (p_from is null or transaction_date>=p_from) and (select n from totals)<=3000
 ), enriched as (
 select m.*,case
 when s.id is not null then concat_ws(' · ',s.sales_channel,case when s.discount>0 then 'Discount PKR '||s.discount end)
 when b.id is not null then concat_ws(' · ','Supplier ref '||b.supplier_reference,b.reason)
 when r.id is not null then concat_ws(' · ',r.reason,'Return PKR '||r.amount,
 case when r.paid_refund>0 then 'Refunded PKR '||r.paid_refund||' via '||r.refund_method end,r.refund_reference,
 case when r.retained_fee>0 then 'Retained fee PKR '||r.retained_fee end)
 when v.id is not null then concat_ws(' · ',v.payment_method,
 (select string_agg(distinct a.name,', ' order by a.name)
 from public.finance_journal_lines x join public.finance_money_allocations z on z.journal_line_id=x.id
 join public.finance_money_accounts a on a.id=z.money_account_id where x.journal_id=v.journal_id),
 'Ref '||v.transaction_reference)
 when l.id is not null then concat_ws(' · ',j.description,nullif(l.description,j.description),rev.reason,'Account '||l.account_code)
 else 'No description recorded' end as narration,
 (select jsonb_agg(jsonb_build_object('text',x->>'description','category',x->>'category','qty',x->>'quantity',
 'rate',coalesce(x->>'unit_cost',x->>'unit_price'),'amount',x->>'amount') order by idx)
 from jsonb_array_elements(coalesce(s.lines,b.lines,'[]'::jsonb)) with ordinality as items(x,idx)) as items
 from period_rows m
 left join public.finance_sales_invoices s on m.transaction_type='Sales Invoice' and s.id=m.transaction_id and s.party_id=p_party
 left join public.finance_purchase_documents b on m.transaction_type in ('Purchase Invoice','Purchase Return') and b.id=m.transaction_id and b.supplier_id=p_party
 left join public.finance_sales_returns r on m.transaction_type='Sales Return' and r.id=m.transaction_id and r.party_id=p_party
 left join public.finance_settlement_vouchers v on m.transaction_type in ('Receipt Voucher','Payment Voucher') and v.id=m.transaction_id and v.party_id=p_party
 left join public.finance_journal_lines l on m.transaction_type in ('Journal Voucher','Journal Reversal') and l.id=m.transaction_id and l.jv_party_id=p_party
 left join public.finance_journals j on j.id=l.journal_id
 left join public.finance_journal_reversals rev on rev.reversal_journal_id=j.id
 )
 select jsonb_build_object('opening',opening::text,'debits',debits::text,'credits',credits::text,'closing',closing::text,'count',n,
 'rows',coalesce((select jsonb_agg(jsonb_build_object('date',transaction_date,'type',transaction_type,'ref',reference,
 'invoice',invoice_number,'memo',narration,'items',coalesce(items,'[]'::jsonb),'dr',dr::text,'cr',cr::text) order by pos) from enriched),'[]'::jsonb))
 into result from totals;
 return result;
end $fn$;
revoke all on function public.finance_unified_statement_18c(uuid,date,date) from public,anon,authenticated,service_role;
grant execute on function public.finance_unified_statement_18c(uuid,date,date) to authenticated;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_unified_statement_18c(uuid,date,date)','execute') guest_read,
 has_function_privilege('authenticated','public.finance_unified_statement_18c(uuid,date,date)','execute') authenticated_execute;

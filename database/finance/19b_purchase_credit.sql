begin;
set local lock_timeout='5s';
-- Only purchase returns. Works before or after migration 19.
create or replace function public.finance_purchase_review_19b(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare orig public.finance_purchase_documents%rowtype; stock bigint; lim numeric; result jsonb;
begin
 perform finance_internal.require_actor();
 if public.can_access_accounts() is not true then raise exception 'Access denied'; end if;
 select * into strict orig from public.finance_purchase_documents where id=p_id and document_type='PI';
 select remaining_quantity into stock from public.finance_inventory_balances
 where id=(select id from public.finance_inventory_batches where purchase_id=p_id);
 lim:=orig.total-(select coalesce(sum(total),0) from public.finance_purchase_documents where original_id=p_id and document_type='PR')
 -(select coalesce(sum(amount),0) from public.finance_settlement_vouchers where purchase_invoice_id=p_id);
 with used as (
 select (item->>'serial')::int line_no,sum((item->>'quantity')::int) qty
 from public.finance_purchase_documents d cross join lateral jsonb_array_elements(d.lines) item
 where d.original_id=p_id and d.document_type='PR' group by 1
 )
 select jsonb_agg(jsonb_build_object('description',x->>'description','category',x->>'category','quantity',(x->>'quantity')::int,
 'rate',x->>'unit_cost','used',coalesce(u.qty,0),'available',least(stock,(x->>'quantity')::int-coalesce(u.qty,0))) order by ord)
 into result from jsonb_array_elements(orig.lines) with ordinality a(x,ord) left join used u on u.line_no=ord;
 return jsonb_build_object('rows',result,'limit',lim::text);
end $$;
drop index if exists public.finance_purchase_single_full_return;
create index if not exists finance_purchase_returns_19 on public.finance_purchase_documents(original_id) where document_type='PR';
create or replace function finance_internal.guard_purchase_return_settlement()
returns trigger language plpgsql security invoker set search_path='' as $$
declare bal numeric;
begin
 if new.document_type='PR' then
 select total into strict bal from public.finance_purchase_documents where id=new.original_id and document_type='PI' for update;
 bal:=bal-(select coalesce(sum(total),0) from public.finance_purchase_documents where original_id=new.original_id and document_type='PR')
 -(select coalesce(sum(amount),0) from public.finance_settlement_vouchers where purchase_invoice_id=new.original_id);
 if new.total>bal then raise exception 'Credit exceeds the unpaid purchase balance.'; end if;
 end if;
 return new;
end $$;
-- Distinguish supplier returns from losses and sales. All three reduce stock.
do $checks$
declare k record; changed int:=0;
begin
 if exists(select from pg_constraint where conrelid='public.finance_inventory_movements'::regclass and conname='inventory_movement_kind_19') then return; end if;
 for k in select conname from pg_constraint where conrelid='public.finance_inventory_movements'::regclass and contype='c'
 and pg_get_constraintdef(oid) like '%movement_type%' and pg_get_constraintdef(oid) like '%Write Off%' loop
 execute format('alter table public.finance_inventory_movements drop constraint %I',k.conname);
 changed:=changed+1;
 end loop;
 if changed<>2 then raise exception 'Unexpected inventory schema'; end if;
end $checks$;
alter table public.finance_inventory_movements drop constraint if exists inventory_movement_kind_19;
alter table public.finance_inventory_movements add constraint inventory_movement_kind_19 check (
 (movement_type='Sold' and sales_invoice_id is not null) or
 (movement_type in ('Write Off','Purchase Return') and sales_invoice_id is null));
create or replace function finance_internal.guard_inventory_return()
returns trigger language plpgsql security invoker set search_path='' as $$
declare b public.finance_inventory_batches%rowtype; qty integer;
begin
 if new.document_type<>'PR' then return new; end if;
 select * into b from public.finance_inventory_batches where purchase_id=new.original_id for update;
 if not found then return new; end if;
 qty:=(new.lines->0->>'quantity')::int;
 if coalesce(new.request_data->>'mode','') not in ('units19','seat19b') or jsonb_array_length(new.lines)<>1 or qty is null or qty<1
 or new.lines->0->>'account_code' is distinct from '1300' or qty*b.unit_cost<new.total or (new.lines->0->>'unit_cost')::numeric*qty<>new.total
 or qty>b.purchased_quantity-(select coalesce(sum(quantity),0) from public.finance_inventory_movements where batch_id=b.id)
 then raise exception 'Return exceeds available inventory.'; end if;
 insert into public.finance_inventory_movements(id,movement_number,batch_id,movement_type,movement_date,quantity,total_cost,reference,journal_id,created_by)
 values(new.id,new.document_number,b.id,'Purchase Return',new.document_date,qty,qty*b.unit_cost,new.supplier_reference,new.journal_id,new.created_by);
 return new;
end $$;
create or replace function public.finance_purchase_credit_19b(p_id uuid,p_original uuid,p_date date,p_reference text,p_reason text,p_confirm boolean,p_units jsonb,p_rates jsonb,p_total numeric)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=finance_internal.require_actor(); orig public.finance_purchase_documents%rowtype;
 prev public.finance_purchase_documents%rowtype; payload jsonb; credit numeric; doc text; seq bigint;
 j uuid; items jsonb; x jsonb; n int:=0; qty int; review jsonb; rate numeric; cost numeric; stock_fee numeric:=0;
begin
 if public.can_access_accounts() is not true or p_id is null or p_original is null or p_confirm is not true
 or p_date is null or not isfinite(p_date) or p_date>(now() at time zone 'Asia/Karachi')::date
 or length(trim(coalesce(p_reference,''))) not between 1 and 150 or length(trim(coalesce(p_reason,''))) not between 3 and 500
 then raise exception 'Invalid purchase details.'; end if;
 payload:=jsonb_build_object('mode','seat19b','original',p_original,'date',p_date,'reference',trim(p_reference),'reason',trim(p_reason),'units',p_units,'rates',p_rates,'credit',p_total);
 perform pg_advisory_xact_lock(hashtextextended('aima.purchase:'||p_id::text,0));
 select * into prev from public.finance_purchase_documents where id=p_id;
 if found then
 if prev.request_data is distinct from payload or prev.created_by<>actor then raise exception 'Purchase request already used.'; end if;
 return jsonb_build_object('number',prev.document_number,'total',prev.total::text);
 end if;
 select * into strict orig from public.finance_purchase_documents where id=p_original and document_type='PI' for update;
 if p_date<orig.document_date then raise exception 'Return date precedes purchase date.'; end if;
 perform id from public.finance_inventory_batches where purchase_id=p_original for update;
 review:=public.finance_purchase_review_19b(p_original);
 if jsonb_typeof(p_units) is distinct from 'array' or jsonb_typeof(p_rates) is distinct from 'array'
 or jsonb_array_length(p_units)<>jsonb_array_length(orig.lines) or jsonb_array_length(p_rates)<>jsonb_array_length(orig.lines)
 then raise exception 'Reload purchase.'; end if;
 credit:=0; items:='[]'::jsonb;
 for x in select value from jsonb_array_elements(orig.lines) loop
  if coalesce(p_units->>n,'') !~ '^[0-9]{1,5}$' or (x->>'serial')::int is distinct from n+1 then raise exception 'Invalid quantity.'; end if;
  qty:=(p_units->>n)::int;
  if qty>coalesce((review->'rows'->n->>'available')::int,0) then raise exception 'Quantity exceeds remaining units. Reload the invoice.'; end if;
  if qty>0 then
   if coalesce(p_rates->>n,'') !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' then raise exception 'Invalid credit rate.'; end if;
   rate:=(p_rates->>n)::numeric; cost:=(x->>'unit_cost')::numeric;
   if rate<=0 or rate>cost then raise exception 'Invalid credit rate.'; end if;
   credit:=credit+qty*rate;
   if x->>'account_code'='1300' then stock_fee:=stock_fee+qty*(cost-rate); end if;
   items:=items||jsonb_build_array(x||jsonb_build_object('quantity',qty,'original_cost',cost::text,'unit_cost',rate::text,'amount',(qty*rate)::text));
  end if;
  n:=n+1;
 end loop;
 if credit<=0 or credit is distinct from p_total then raise exception 'Purchase credit mismatch.'; end if;
 if credit>(review->>'limit')::numeric then raise exception 'Credit exceeds the unpaid purchase balance.'; end if;
 update finance_internal.invoice_counters set last_number=last_number+1 where document_type='PR' returning last_number into strict seq;
 doc:='PR-'||lpad(seq::text,greatest(6,length(seq::text)),'0');
 insert into public.finance_journals(journal_date,source_type,source_reference,description,currency,status,idempotency_key,created_by)
 values(p_date,'Reversal',doc,doc||' against '||orig.document_number,'PKR','Draft',gen_random_uuid(),actor) returning id into j;
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 values(j,1,2110,'Supplier credit '||orig.document_number,credit,0);
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 select j,idx::int+1,(item->>'account_code')::int,item->>'description',0,case when item->>'account_code'='1300' then (item->>'original_cost')::numeric*(item->>'quantity')::int else (item->>'amount')::numeric end
 from jsonb_array_elements(items) with ordinality a(item,idx);
 if stock_fee>0 then
 insert into public.finance_journal_lines(journal_id,line_number,account_code,description,debit,credit)
 values(j,jsonb_array_length(items)+2,5100,'Non-refundable seat cost',stock_fee,0);
 end if;
 update public.finance_journals set status='Posted',posted_by=actor where id=j;
 if not found then raise exception 'Journal posting failed.'; end if;
 insert into public.finance_purchase_documents(id,document_type,document_number,document_date,supplier_id,supplier_name,supplier_reference,
 original_id,lines,total,reason,journal_id,request_data,created_by)
 values(p_id,'PR',doc,p_date,orig.supplier_id,orig.supplier_name,trim(p_reference),p_original,items,credit,trim(p_reason),j,payload,actor);
 if not exists(select 1 from public.finance_party_movements m where m.transaction_id=p_id and m.party_id=orig.supplier_id
 and m.ledger_type='AP' and m.decrease=credit and m.reference=doc) then raise exception 'Supplier ledger verification failed.'; end if;
 return jsonb_build_object('number',doc,'total',credit::text);
end $$;

revoke all on function public.finance_purchase_credit_19b(uuid,uuid,date,text,text,boolean,jsonb,jsonb,numeric),public.finance_purchase_review_19b(uuid) from public,anon,authenticated,service_role;
grant execute on function public.finance_purchase_credit_19b(uuid,uuid,date,text,text,boolean,jsonb,jsonb,numeric),public.finance_purchase_review_19b(uuid) to authenticated;
do $verify$
begin
 if (select count(*) from pg_trigger where tgrelid='public.finance_purchase_documents'::regclass
 and tgname in ('finance_inventory_return_guard','finance_purchase_return_settlement_guard') and tgenabled in ('O','A'))<>2
 then raise exception 'Missing purchase controls'; end if;
end $verify$;
notify pgrst,'reload schema';
commit;
select has_function_privilege('anon','public.finance_purchase_credit_19b(uuid,uuid,date,text,text,boolean,jsonb,jsonb,numeric)','execute') guest_post,
 has_function_privilege('authenticated','public.finance_purchase_credit_19b(uuid,uuid,date,text,text,boolean,jsonb,jsonb,numeric)','execute') authenticated_execute,
 (select jsonb_agg(jsonb_build_object('quantity',x->>'quantity','unit_cost',x->>'unit_cost'))
 from public.finance_purchase_documents d cross join lateral jsonb_array_elements(d.lines) x
 where d.document_number='PI-000001' and d.document_type='PI') as original_lines;

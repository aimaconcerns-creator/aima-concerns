do $$
declare
    accountant uuid;
    supplier uuid;
    batch_id uuid := gen_random_uuid();
    sale_id uuid := gen_random_uuid();
    movement_id uuid := gen_random_uuid();
    today date := (now() at time zone 'Asia/Karachi')::date;
    remaining bigint;
    stock_value numeric;
    cost_value numeric;
begin
    select id into accountant
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    select id into supplier
    from public.parties
    limit 1;

    if accountant is null or supplier is null then
        raise exception 'Accountant and supplier required.';
    end if;

    begin
        execute 'set local role authenticated';

        perform set_config(
            'request.jwt.claim.sub',accountant::text,true
        );

        perform set_config(
            'request.jwt.claims',
            jsonb_build_object(
                'sub',accountant,'role','authenticated'
            )::text,true
        );

        perform public.finance_set_period(
            date_trunc('month',today)::date,
            'Open','Rollback inventory costing test'
        );

        perform public.finance_purchase_inventory(
            batch_id,supplier,
            'TEST-' || batch_id::text,
            'TEST-' || batch_id::text,
            'Test Airline','LHE-BGW',
            today,today+30,10,60000
        );

        set constraints public.finance_inventory_purchase_guard immediate;

        perform public.finance_save_sales_draft(
            sale_id,0,'ROLLBACK TEST',
            today,'Office',0,
            '[{
              "description":"Test airline seats",
              "category":"Airline Ticket",
              "quantity":3,
              "unit_price":"80000"
            }]'::jsonb
        );

        perform public.finance_issue_sales_invoice(
            sale_id,1,supplier,true
        );

        perform public.finance_post_inventory_movement(
            movement_id,batch_id,'Sold',
            today,3,sale_id,'Rollback sold seats'
        );

        select remaining_quantity,inventory_value
        into remaining,stock_value
        from public.finance_inventory_balances
        where id = batch_id;

        if remaining is distinct from 7::bigint
           or stock_value is distinct from 420000::numeric
        then
            raise exception 'Remaining inventory test failed.';
        end if;

        select sum(l.debit-l.credit)
        into cost_value
        from public.finance_journal_lines l
        join public.finance_inventory_movements m
          on m.journal_id = l.journal_id
        where m.id = movement_id
          and l.account_code = 5100;

        if cost_value is distinct from 180000::numeric then
            raise exception 'Cost of sales test failed.';
        end if;

        begin
            perform public.finance_post_inventory_movement(
                gen_random_uuid(),batch_id,'Sold',
                today,1,sale_id,'Excess allocation test'
            );

            raise exception 'Excess allocation incorrectly allowed.';

        exception when raise_exception then
            if sqlerrm <>
                'Quantity exceeds unallocated airline invoice quantity.'
            then
                raise;
            end if;
        end;

        raise sqlstate 'PZ008';

    exception when sqlstate 'PZ008' then
        raise notice 'SOLD SEAT COSTING TESTS PASSED';
    end;
end;
$$;

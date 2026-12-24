begin;

do $$
declare
    accountant uuid;
    party uuid;
    sale_id uuid := gen_random_uuid();
    purchase_id uuid := gen_random_uuid();
    receipt_id uuid := gen_random_uuid();
    payment_id uuid := gen_random_uuid();

    today date :=
        (now() at time zone 'Asia/Karachi')::date;

    sale jsonb;
    purchase jsonb;
    receipt jsonb;
    retry_result jsonb;
    balance_result jsonb;
begin

    select id into accountant
    from public.staff
    where role = 'Accounts Officer'
    limit 1;

    select id into party
    from public.parties
    limit 1;

    if accountant is null or party is null then
        raise exception 'Accountant and party required.';
    end if;

    execute 'set local role authenticated';

    perform set_config(
        'request.jwt.claim.sub',
        accountant::text,true
    );

    perform set_config(
        'request.jwt.claims',
        jsonb_build_object(
            'sub',accountant,
            'role','authenticated'
        )::text,true
    );

    perform public.finance_set_period(
        date_trunc('month',today)::date,
        'Open',
        'Rollback settlement test'
    );

    -- TEST SALES INVOICE

    perform public.finance_save_sales_draft(
        sale_id,0,'ROLLBACK TEST ONLY',
        today,'Office',0,
        '[{
          "description":"Test visa sale",
          "category":"Visa Services",
          "quantity":1,
          "unit_price":"100000"
        }]'::jsonb
    );

    sale := public.finance_issue_sales_invoice(
        sale_id,1,party,true
    );

    -- TEST RECEIPT

    receipt := public.finance_post_settlement_voucher(
        receipt_id,'RV',sale_id,today,
        'Bank','TEST-' || receipt_id::text,40000
    );

    balance_result :=
        public.finance_get_settlement_invoice(
            'RV',sale->>'invoice_number'
        );

    if (balance_result->>'outstanding')::numeric
        is distinct from 60000::numeric
    then
        raise exception 'Receipt balance test failed.';
    end if;

    -- DUPLICATE RECEIPT TEST

    retry_result :=
        public.finance_post_settlement_voucher(
            receipt_id,'RV',sale_id,today,
            'Bank','TEST-' || receipt_id::text,40000
        );

    if (receipt->>'number')
        is distinct from (retry_result->>'number')
       or (receipt->>'amount')::numeric
        is distinct from (retry_result->>'amount')::numeric
    then
        raise exception 'Receipt retry test failed.';
    end if;

    if (
        select count(*)
        from public.finance_settlement_vouchers
        where sales_invoice_id = sale_id
    ) <> 1 then
        raise exception 'Duplicate receipt detected.';
    end if;

    balance_result :=
        public.finance_get_settlement_invoice(
            'RV',sale->>'invoice_number'
        );

    if (balance_result->>'outstanding')::numeric
        is distinct from 60000::numeric
    then
        raise exception 'Retry changed invoice balance.';
    end if;

    -- OVERPAYMENT TEST

    begin

        perform public.finance_post_settlement_voucher(
            gen_random_uuid(),'RV',sale_id,today,
            'Cash','OVERPAY-' || sale_id::text,60001
        );

        raise exception 'Overpayment incorrectly allowed.';

    exception when raise_exception then
        if sqlerrm <> 'Amount exceeds outstanding balance.' then
            raise;
        end if;
    end;

    -- RETURN AFTER RECEIPT TEST

    begin

        perform public.finance_post_sales_return(
            gen_random_uuid(),sale_id,today,
            100000,'Rollback credit test',true
        );

        raise exception 'Excessive return incorrectly allowed.';

    exception when raise_exception then
        if sqlerrm <> 'Return exceeds unpaid invoice balance.' then
            raise;
        end if;
    end;

    -- PURCHASE AND PAYMENT TEST

    purchase := public.finance_post_purchase_document(
        purchase_id,'PI',today,party,
        'TEST-' || purchase_id::text,
        '[{
          "description":"Test visa purchase",
          "category":"Visa Services",
          "quantity":1,
          "unit_cost":"70000"
        }]'::jsonb,
        null,null,true
    );

    perform public.finance_post_settlement_voucher(
        payment_id,'PV',purchase_id,today,
        'Cash','TEST-' || payment_id::text,20000
    );

    balance_result :=
        public.finance_get_settlement_invoice(
            'PV',purchase->>'number'
        );

    if (balance_result->>'outstanding')::numeric
        is distinct from 50000::numeric
    then
        raise exception 'Supplier payment balance test failed.';
    end if;

    -- BLOCK FULL RETURN AFTER PAYMENT

    begin

        perform public.finance_post_purchase_document(
            gen_random_uuid(),'PR',today,null,
            'TEST-RETURN-' || purchase_id::text,
            '[]'::jsonb,purchase_id,
            'Rollback purchase credit test',true
        );

        raise exception 'Paid purchase return incorrectly allowed.';

    exception when raise_exception then
        if sqlerrm <>
            'Purchase has payments. Full credit return blocked.'
        then
            raise;
        end if;
    end;

    raise notice 'ALL SETTLEMENT TESTS PASSED';

end;
$$;

rollback;

select
    true as settlement_tests_passed,
    (
        select count(*)
        from public.finance_settlement_vouchers
        where transaction_reference like 'TEST-%'
    ) as remaining_test_records;

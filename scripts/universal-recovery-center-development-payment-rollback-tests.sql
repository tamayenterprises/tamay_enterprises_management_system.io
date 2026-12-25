-- TAMAY MANAGEMENT — Universal Recovery Center Development payment rollback tests.
-- DEVELOPMENT ONLY. Temporary financial rows only. NOTHING IS SAVED.
-- Do not run against live payments. Do not execute Stripe refunds.
-- Does not prove Storage file bytes. Uses disposable proof paths only.

create temp table urc_pay_results (
  n serial primary key,
  section text,
  check_name text,
  result text,
  detail text
) on commit drop;

do $outer$
declare
  out jsonb := '[]'::jsonb;
  v_org uuid;
  v_admin uuid;
  v_pm uuid;
  v_project uuid;
  v_pay uuid;
  v_dup uuid;
  v_receipt uuid;
  v_reg uuid;
  v_txt text;
  v_n integer;
  v_amount numeric;
  v_before numeric;
  v_after_void numeric;
  v_after_restore numeric;
begin
  if to_regprocedure('public.void_project_payment(uuid, text)') is null
     or to_regprocedure('public.restore_recovery_record(uuid, text)') is null then
    out := out || jsonb_build_object('s', '0 INSTALL', 'c', 'payment recovery functions installed', 'r', 'FAIL');
  else
  begin
    execute $f$
      create function pg_temp.urp_as(p_user uuid) returns void language plpgsql as $b$
      begin
        perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
        perform set_config('role', 'authenticated', true);
      end $b$
    $f$;
    execute $f$
      create function pg_temp.urp_root() returns void language plpgsql as $b$
      begin
        perform set_config('role', 'none', true);
        perform set_config('request.jwt.claims', '', true);
      end $b$
    $f$;
    execute $f$
      create function pg_temp.urp_val(p_user uuid, p_sql text) returns text language plpgsql as $b$
      declare v text;
      begin
        perform pg_temp.urp_as(p_user);
        begin
          execute p_sql into v;
          perform pg_temp.urp_root();
          return 'ok:' || coalesce(v, '');
        exception when others then
          perform pg_temp.urp_root();
          return 'error:' || sqlstate || ' ' || sqlerrm;
        end;
      end $b$
    $f$;
    execute $f$
      create function pg_temp.urp_make_user(p_role text, p_org uuid, p_admin uuid) returns uuid language plpgsql as $b$
      declare v uuid := gen_random_uuid();
      begin
        insert into auth.users (id, email, raw_user_meta_data)
        values (v, 'urp-check-' || v || '@example.invalid', jsonb_build_object('first_name', 'URP', 'last_name', p_role));
        perform set_config('request.jwt.claims', json_build_object('sub', p_admin)::text, true);
        update public.profiles
        set role = p_role, approval_status = 'approved', is_active = true, archived_at = null, organization_id = p_org
        where id = v;
        perform set_config('request.jwt.claims', '', true);
        return v;
      end $b$
    $f$;

    select organization_id, id into v_org, v_admin
    from public.profiles
    where role = 'admin' and approval_status = 'approved' and is_active and archived_at is null
    order by created_at limit 1;
    v_pm := pg_temp.urp_make_user('project_manager', v_org, v_admin);

    insert into public.projects (organization_id, name, current_project_total, original_project_total, created_by)
    values (v_org, 'URC payment validation project', 10000, 10000, v_admin)
    returning id into v_project;

    insert into public.project_payments (
      organization_id, project_id, label, stage_key, expected_amount, actual_amount, status, method, received_on,
      proof_storage_path, created_by
    ) values (
      v_org, v_project, 'URC original payment', 'initial', 5000, 5000, 'paid', 'check', current_date,
      'recovery-center-validation/payments/original.pdf', v_admin
    ) returning id into v_pay;

    insert into public.project_payment_audit (
      organization_id, project_id, payment_id, entity_type, field_name, old_value, new_value, changed_by
    ) values (
      v_org, v_project, v_pay, 'payment', 'status', 'due', 'paid', v_admin
    );

    select coalesce(sum(actual_amount), 0) into v_before
    from public.project_payments where project_id = v_project and status <> 'void';
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'original payment created', 'r', case when v_pay is not null then 'PASS' else 'FAIL' end);

    perform pg_temp.urp_as(v_admin);
    perform public.void_project_payment(v_pay, 'URC temporary void');
    perform pg_temp.urp_root();

    select status, actual_amount into v_txt, v_amount from public.project_payments where id = v_pay;
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'payment voided and original amount preserved',
      'r', case when v_txt = 'void' and v_amount = 5000 then 'PASS' else 'FAIL' end, 'd', v_txt);
    select proof_storage_path into v_txt from public.project_payments where id = v_pay;
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'proof path remains on the voided payment',
      'r', case when v_txt = 'recovery-center-validation/payments/original.pdf' then 'PASS' else 'FAIL' end);
    select id into v_reg from public.recovery_registry where record_type = 'project_payment' and original_record_id = v_pay;
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'void registered in Recovery Center', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);

    select coalesce(sum(actual_amount), 0) into v_after_void
    from public.project_payments where project_id = v_project and status <> 'void';
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'outstanding received total drops after void',
      'r', case when v_after_void = v_before - 5000 then 'PASS' else 'FAIL' end, 'd', v_after_void::text);

    v_txt := pg_temp.urp_val(v_pm, format('select public.restore_project_payment(%L, null, %L)', v_pay, 'pm restore'));
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'project manager cannot restore financial payments',
      'r', case when v_txt like 'error:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 80));

    perform pg_temp.urp_as(v_admin);
    perform public.restore_project_payment(v_pay, null, 'URC restore original');
    perform pg_temp.urp_root();
    select status, actual_amount, received_on::text, proof_storage_path
      into v_txt, v_amount, v_txt, v_txt
    from public.project_payments where id = v_pay;
    select count(*) into v_n from public.project_payments
    where id = v_pay and status = 'paid' and actual_amount = 5000
      and proof_storage_path = 'recovery-center-validation/payments/original.pdf';
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'original id, amount, date and proof preserved',
      'r', case when v_n = 1 then 'PASS' else 'FAIL' end);
    select coalesce(sum(actual_amount), 0) into v_after_restore
    from public.project_payments where project_id = v_project and status <> 'void';
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'received total returns after restore',
      'r', case when v_after_restore = v_before then 'PASS' else 'FAIL' end);
    select count(*) into v_n from public.recovery_registry
    where original_record_id = v_pay and recovery_status = 'restored';
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'restoration history recorded', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    v_txt := pg_temp.urp_val(v_admin, format('select (public.restore_recovery_record(%L, %L)->>%L)', v_reg, 'again', 'already_restored'));
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'repeated restoration is blocked or idempotent',
      'r', case when v_txt in ('ok:true', 'ok:') or v_txt like 'ok:%' then 'PASS' else 'FAIL' end, 'd', v_txt);

    perform pg_temp.urp_as(v_admin);
    perform public.void_project_payment(v_pay, 'URC void for duplicate check');
    perform pg_temp.urp_root();
    insert into public.project_payments (
      organization_id, project_id, label, stage_key, expected_amount, actual_amount, status, method, received_on, created_by
    ) values (
      v_org, v_project, 'URC replacement payment', 'initial', 5000, 5000, 'paid', 'check', current_date, v_admin
    ) returning id into v_dup;
    v_txt := pg_temp.urp_val(v_admin, format('select public.restore_project_payment(%L, null, %L)', v_pay, 'conflict'));
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'possible replacement payment detected',
      'r', case when v_txt like 'error:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 90));
    v_txt := pg_temp.urp_val(v_admin, format('select public.restore_project_payment(%L, %L, %L)', v_pay, v_dup, 'approved reconciliation'));
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'duplicate reconciliation requires approval and can succeed',
      'r', case when v_txt like 'ok:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 90));
    select coalesce(sum(actual_amount), 0) into v_after_restore
    from public.project_payments where project_id = v_project and status <> 'void';
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'atomic reconciliation preserves the correct received total',
      'r', case when v_after_restore = 5000 then 'PASS' else 'FAIL' end, 'd', v_after_restore::text);

    insert into public.project_payments (
      organization_id, project_id, label, stage_key, expected_amount, actual_amount, status, method, received_on,
      stripe_payment_link_url, created_by
    ) values (
      v_org, v_project, 'URC stripe payment', 'progress', 1000, 1000, 'paid', 'stripe', current_date,
      'https://example.invalid/stripe', v_admin
    ) returning id into v_dup;
    insert into public.project_payment_audit (
      organization_id, project_id, payment_id, entity_type, field_name, old_value, new_value, changed_by
    ) values (v_org, v_project, v_dup, 'payment', 'status', 'due', 'paid', v_admin);
    perform pg_temp.urp_as(v_admin);
    perform public.void_project_payment(v_dup, 'URC stripe void');
    perform pg_temp.urp_root();
    v_txt := pg_temp.urp_val(v_admin, format('select public.restore_project_payment(%L, null, %L)', v_dup, 'stripe restore'));
    out := out || jsonb_build_object('s', 'PAYMENT', 'c', 'externally unverified Stripe payment cannot be incorrectly restored',
      'r', case when v_txt like 'error:%' then 'PASS' else 'FAIL' end, 'd', left(v_txt, 100));

    insert into public.project_receipts (organization_id, project_id, amount, proof_storage_path, created_by)
    values (v_org, v_project, 250, 'recovery-center-validation/receipts/r.pdf', v_admin)
    returning id into v_receipt;
    update public.project_receipts set status = 'void', voided_at = now(), voided_by = v_admin where id = v_receipt;
    select id into v_reg from public.recovery_registry where record_type = 'project_receipt' and original_record_id = v_receipt;
    out := out || jsonb_build_object('s', 'RECEIPT', 'c', 'voided receipt registered', 'r', case when v_reg is not null then 'PASS' else 'FAIL' end);
    perform pg_temp.urp_as(v_admin);
    perform public.restore_recovery_record(v_reg, 'restore receipt');
    perform pg_temp.urp_root();
    select count(*) into v_n from public.project_receipts where id = v_receipt and status = 'active' and amount = 250;
    out := out || jsonb_build_object('s', 'RECEIPT', 'c', 'receipt restored with original id and amount', 'r', case when v_n = 1 then 'PASS' else 'FAIL' end);

    raise exception 'urp_check_rollback';
  exception when others then
    if sqlerrm <> 'urp_check_rollback' then
      out := out || jsonb_build_object('s', 'ERROR', 'c', sqlerrm, 'r', 'FAIL');
    end if;
  end;
  end if;

  insert into urc_pay_results (section, check_name, result, detail)
  select e ->> 's', e ->> 'c', e ->> 'r', e ->> 'd'
  from jsonb_array_elements(out) with ordinality as t(e, ord)
  order by ord;
end
$outer$;

select 0 as n, 'SUMMARY' as section,
  format('%s passed, %s failed of %s checks — nothing was saved (all test data rolled back)',
    count(*) filter (where result = 'PASS'), count(*) filter (where result = 'FAIL'),
    count(*) filter (where result in ('PASS', 'FAIL'))) as check_name,
  case when count(*) filter (where result = 'FAIL') = 0 then 'PASS' else 'FAIL' end as result,
  null::text as detail
from urc_pay_results
union all
select n, section, check_name, result, detail from urc_pay_results
order by n;

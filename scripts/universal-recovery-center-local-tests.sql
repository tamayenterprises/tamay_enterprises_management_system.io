-- TAMAY MANAGEMENT — Universal Recovery Center local validation (READ-ONLY checks).
-- Does not void, restore, or delete live records.

select record_type, recovery_status, count(*) as rows
from public.recovery_registry
group by record_type, recovery_status
order by record_type, recovery_status;

select count(*) as recovered_documents
from public.documents
where recovered_at is not null;

select count(*) as recovered_certifications
from public.certifications
where recovered_at is not null;

select count(*) as recovered_work_order_files
from public.work_order_files
where recovered_at is not null;

select 'Local validation queries completed. No data was changed.' as status;

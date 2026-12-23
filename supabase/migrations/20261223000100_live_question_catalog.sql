-- Return one ordered snapshot, independent of the REST row limit.
-- Both reads use the caller's permissions and existing owner policies.
create or replace function public.tb_question_catalog()
returns json language sql stable security invoker set search_path = '' as $$
 select coalesce(json_agg(json_build_array(
   id, updated_at, data ? 'paperImages',
   data - array['id','updated_at','paperImages']::text[]
 ) order by id), '[]'::json)
 from public.tb_questions where user_id = (select auth.uid()) and data->>'disabled' is distinct from 'true';
$$;


-- Public help-request paths go through these functions so they work with the anon key
-- (no service-role key needed on the web server). Each one only does its one narrow job.

create or replace function public.submit_help_request(
  p_need text, p_contact text, p_name text default null, p_category text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if length(coalesce(trim(p_need), '')) < 10 then raise exception 'Tell us a bit more about what you need.'; end if;
  if length(coalesce(trim(p_contact), '')) < 3 then raise exception 'Add an email or phone so a pro can reach you.'; end if;
  insert into help_requests (need_text, requester_contact, requester_name, category_slug, requester_id)
  values (left(trim(p_need), 4000), left(trim(p_contact), 200), nullif(left(trim(coalesce(p_name, '')), 120), ''),
          nullif(trim(coalesce(p_category, '')), ''), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.get_help_request(p_id uuid) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'need_text', r.need_text, 'status', r.status, 'due_at', r.due_at,
    'answer_text', r.answer_text, 'answered_at', r.answered_at, 'created_at', r.created_at,
    'recruit_runs', r.recruit_runs,
    'contacted', (select count(*) from recruit_outreach o where o.request_id = r.id),
    'notes', coalesce((select json_agg(json_build_object('id', n.id, 'body', n.body, 'source', n.source, 'created_at', n.created_at) order by n.created_at)
                       from help_request_notes n where n.request_id = r.id), '[]'::json)
  ) from help_requests r where r.id = p_id;
$$;

create or replace function public.add_help_request_note(p_id uuid, p_body text, p_source text default 'text')
returns void
language plpgsql security definer set search_path = public as $$
declare v_status text; v_count int;
begin
  select status into v_status from help_requests where id = p_id;
  if v_status is null then raise exception 'Request not found.'; end if;
  if v_status in ('answered', 'closed') then raise exception 'This request is already closed.'; end if;
  if length(coalesce(trim(p_body), '')) < 3 then raise exception 'Add a few words first.'; end if;
  select count(*) into v_count from help_request_notes where request_id = p_id;
  if v_count >= 15 then raise exception 'That''s the max number of updates for this request.'; end if;
  insert into help_request_notes (request_id, body, source)
  values (p_id, left(trim(p_body), 2000), case when p_source = 'voice' then 'voice' else 'text' end);
end $$;

revoke all on function public.submit_help_request(text, text, text, text) from public;
revoke all on function public.get_help_request(uuid) from public;
revoke all on function public.add_help_request_note(uuid, text, text) from public;
grant execute on function public.submit_help_request(text, text, text, text) to anon, authenticated;
grant execute on function public.get_help_request(uuid) to anon, authenticated;
grant execute on function public.add_help_request_note(uuid, text, text) to anon, authenticated;

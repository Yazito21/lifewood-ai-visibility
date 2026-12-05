-- Wording: the platform says "company", not "brand", in the messages the database sends back to people.
-- Only the message text changes. Each function is rewritten from its own current definition, so its
-- logic, security setting and grants stay exactly as they are.
do $$
declare
  r record;
  v_def text;
  v_new text;
  v_count integer := 0;
begin
  for r in
    select p.oid, p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname in ('check_competitor', 'update_competitor', 'refuse_own_brand_names', 'create_project_with_setup')
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := v_def;
    v_new := replace(v_new, 'this is your own brand,', 'this is the company,');
    v_new := replace(v_new, 'one of your brand domains', 'one of the company's domains');
    v_new := replace(v_new, 'another brand with this name', 'another company with this name');
    v_new := replace(v_new, 'almost the same as your own brand name', 'almost the same as the company's name');
    v_new := replace(v_new, 'Enter the brand name.', 'Enter the company name.');
    if v_new <> v_def then
      execute v_new;
      v_count := v_count + 1;
      raise notice 'reworded messages in %', r.proname;
    end if;
  end loop;
  raise notice 'functions reworded: %', v_count;
end
$$;

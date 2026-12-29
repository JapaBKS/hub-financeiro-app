-- Só leitura. Rodar antes (guardar o resultado) e depois da correção.
select c.relname as objeto,
       case c.relkind when 'v' then 'view' when 'm' then 'materialized view' else 'tabela' end as tipo,
       c.relrowsecurity as rls,
       coalesce(c.reloptions::text, '') like '%security_invoker=true%' as view_segura,
       has_table_privilege('anon', c.oid, 'select') as anon_le,
       has_table_privilege('anon', c.oid, 'insert,update,delete') as anon_escreve,
       (select string_agg(p.policyname || ' ' || p.roles::text || ' ' || p.cmd, '; ')
          from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m')
order by rls, objeto;

begin;

alter table public.adquirentes_cartoes add column regra_prazo text
  check (regra_prazo in ('dias_uteis','dias_por_parcela'));

update public.adquirentes_cartoes
set prazo_recebimento_dias=1, regra_prazo='dias_uteis'
where modalidade='cartao_debito' and nome in (
  'Stone VISA e MASTER - Vencimento (débito)', 'Stone ELO - Vencimento (débito)'
);
update public.adquirentes_cartoes
set prazo_recebimento_dias=30, regra_prazo='dias_por_parcela'
where modalidade='cartao_credito_parcelado' and nome in (
  'Stone VISA e MASTER - Parcelado', 'Stone ELO - Parcelado', 'Stone AMEX - Parcelado'
);

create function private.dia_util_bancario(p_data date) returns boolean
language plpgsql immutable strict set search_path='' as $$
declare
  ano integer := extract(year from p_data);
  ciclo_lunar integer := ano % 19;
  seculo integer := ano / 100;
  ano_seculo integer := ano % 100;
  correcao integer := (seculo + 8) / 25;
  epacta integer := (19*ciclo_lunar+seculo-seculo/4-(seculo-correcao+1)/3+15) % 30;
  ajuste_semana integer := (32+2*(seculo%4)+2*(ano_seculo/4)-epacta-(ano_seculo%4)) % 7;
  ajuste_lunar integer := (ciclo_lunar+11*epacta+22*ajuste_semana)/451;
  dia_pascal integer := epacta+ajuste_semana-7*ajuste_lunar+114;
  pascoa date := make_date(ano,dia_pascal/31,dia_pascal%31+1);
begin
  -- Feriados bancários nacionais, incluindo os móveis derivados da Páscoa gregoriana.
  return extract(isodow from p_data) <= 5
    and extract(month from p_data)*100+extract(day from p_data) not in
      (101,421,501,907,1012,1102,1115,1120,1225)
    and p_data-pascoa not in (-48,-47,-2,60);
end;
$$;

create function private.somar_dias_uteis_bancarios(p_data date,p_dias integer) returns date
language plpgsql immutable strict set search_path='' as $$
begin
  while p_dias>0 loop
    p_data := p_data+1;
    if private.dia_util_bancario(p_data) then p_dias := p_dias-1; end if;
  end loop;
  return p_data;
end;
$$;
revoke all on function private.dia_util_bancario(date), private.somar_dias_uteis_bancarios(date,integer)
from public,anon,authenticated;

do $$
declare
  definicao text := replace(pg_get_functiondef('public.processar_status_venda()'::regprocedure),chr(13),'');
  anterior text := $origem$then (new.data_venda + make_interval(months => indice))::date
          else new.data_venda + adquirente.prazo_recebimento_dias end;$origem$;
  atual text := $destino$then case when adquirente.regra_prazo='dias_por_parcela'
              then new.data_venda + adquirente.prazo_recebimento_dias * indice
              else (new.data_venda + make_interval(months => indice))::date end
          when adquirente.regra_prazo='dias_uteis'
            then private.somar_dias_uteis_bancarios(new.data_venda,adquirente.prazo_recebimento_dias)
          else new.data_venda + adquirente.prazo_recebimento_dias end;$destino$;
begin
  if strpos(definicao,anterior)=0 then raise exception 'Regra anterior de vencimento não localizada.'; end if;
  execute replace(definicao,anterior,atual);
end;
$$;

commit;

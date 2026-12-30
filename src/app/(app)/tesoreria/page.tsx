import Link from "next/link";
import { BadgeLiquidacion } from "@/components/liquidaciones/BadgeLiquidacion";
import { RevisarLiquidacion } from "@/components/liquidaciones/RevisarLiquidacion";
import { AutorizarGasto } from "@/components/movimientos/AutorizarGasto";
import {
  AdjuntarFotoIngreso,
  FormularioIngreso,
  type CajaAnterior,
  type CajaIngreso,
  type EmpresaIngreso,
} from "@/components/tesoreria/FormularioIngreso";
import { almacenActivo } from "@/lib/drive/estado";
import { GestionCajas } from "@/components/tesoreria/GestionCajas";
import { contextoPagina, exigirTesoreria } from "@/lib/contexto";
import { codigoCaja, ETIQUETA_FORMA_INGRESO, ETIQUETA_TIPO_RECARGA } from "@/lib/datos/tipos";
import { formatoFecha, formatoSoles } from "@/lib/formato";

export const metadata = { title: "Tesorería · Factudex" };

const VISTAS = [
  { id: "bandeja", texto: "Bandeja" },
  { id: "autorizar", texto: "Por autorizar" },
  { id: "ingresos", texto: "Ingresos" },
  { id: "cajas", texto: "Cajas" },
] as const;
type Vista = (typeof VISTAS)[number]["id"];

export default async function PaginaTesoreria({ searchParams }: PageProps<"/tesoreria">) {
  await exigirTesoreria();
  const { vista: v } = await searchParams;
  const vista: Vista = VISTAS.some((x) => x.id === v) ? (v as Vista) : "bandeja";
  const { repo, empresas, cajas } = await contextoPagina();
  const ids = cajas.map((c) => c.id);
  const cajaDe = (id: string) => cajas.find((c) => c.id === id);
  const empresaDe = (c: { empresaId: string } | undefined) => empresas.find((e) => e.id === c?.empresaId)?.nombreCorto ?? "";

  // Todas las cajas (también las cerradas) para el historial; contadores para las pestañas.
  const todas = await repo.listarCajasAdmin();
  const [liquidaciones, porAutorizar] = await Promise.all([
    repo.listarLiquidaciones(todas.map((c) => c.id)),
    repo.listarMovimientos({ cajaIds: ids, estado: "por_autorizar", texto: "", limite: 300 }),
  ]);
  const enRevision = liquidaciones.filter((l) => l.estado === "en_revision");
  const aprobadas = liquidaciones.filter((l) => l.estado === "aprobada");
  const contador: Partial<Record<Vista, number>> = {
    bandeja: enRevision.length,
    autorizar: porAutorizar.total,
  };

  return (
    <main className="flex flex-col gap-4 md:gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold md:text-xl">Tesorería</h1>
          <p className="text-xs text-white/68">Todas las cajas de {empresas.map((e) => e.nombreCorto).join(" y ")}.</p>
        </div>
        <Link prefetch={false} href="/panel" className="text-fx-sm font-semibold text-fx-primary-light hover:underline">
          Ver panel →
        </Link>
      </div>

      <nav aria-label="Secciones de tesorería" className="fx-scroll-x -mx-5 flex gap-2 overflow-x-auto px-5 md:mx-0 md:px-0">
        {VISTAS.map((x) => (
          <Link prefetch={false}
            key={x.id}
            href={`/tesoreria?vista=${x.id}`}
            aria-current={x.id === vista ? "page" : undefined}
            className={`shrink-0 rounded-full border px-4 py-2 text-fx-sm font-semibold ${
              x.id === vista ? "border-fx-primary bg-fx-primary-soft text-fx-primary-light" : "border-white/12 text-white/75 hover:text-white"
            }`}
          >
            {x.texto}
            {!!contador[x.id] && <span className="text-fx-pendiente"> · {contador[x.id]}</span>}
          </Link>
        ))}
      </nav>

      {vista === "bandeja" && (
        <>
          <Seccion titulo={`Por aprobar (${enRevision.length})`} vacio="No hay liquidaciones esperando aprobación.">
            {enRevision.map((l) => {
              const c = cajaDe(l.cajaId);
              return (
                <div key={l.id} className="fx-card flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:px-5">
                  <div className="min-w-0">
                    <Link prefetch={false} href={`/liquidaciones/${l.id}`} className="font-display text-base font-bold hover:underline">
                      {l.folio}
                    </Link>
                    <div className="text-xs text-white/68">
                      {c && `${codigoCaja(c)} · ${c.nombre} · `}del {formatoFecha(l.fechaInicio)} al {l.fechaCierre && formatoFecha(l.fechaCierre)} ·{" "}
                      {l.numMovimientos} gasto{l.numMovimientos === 1 ? "" : "s"} · <strong className="text-white/80">{formatoSoles(l.egresos)}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={`/api/liquidaciones/${l.id}/excel`} className="fx-btn rounded-[10px] border border-white/12 px-3.5 py-2 text-fx-sm text-white/75">
                      Excel
                    </a>
                    <RevisarLiquidacion id={l.id} />
                  </div>
                </div>
              );
            })}
          </Seccion>
          <Seccion
            titulo={`Historial de cajas (${todas.length})`}
            vacio="Aún no hay cajas."
            ayuda="Cada caja con su saldo y sus liquidaciones. Toca una para ver el detalle."
          >
            {[...todas]
              .sort((a, b) => Number(b.activa) - Number(a.activa) || codigoCaja(a).localeCompare(codigoCaja(b)))
              .map((c) => {
                const saldo = cajaDe(c.id);
                // De una caja cerrada no se muestra la abierta vacía que quedó tras pasar su saldo.
                const suyas = liquidaciones
                  .filter((l) => l.cajaId === c.id && (c.activa || l.estado !== "abierta" || l.numMovimientos > 0))
                  .sort((a, b) => b.correlativo - a.correlativo);
                const liquidado = suyas.filter((l) => l.estado !== "abierta").reduce((t, l) => t + l.egresos, 0);
                return (
                  <details key={c.id} className="fx-card group overflow-hidden">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 md:px-5">
                      <div className="min-w-0">
                        <div className="font-display text-base font-bold">
                          {codigoCaja(c)}{" "}
                          {!c.activa && (
                            <span className="ml-1 rounded-full border border-white/15 px-2 py-0.5 align-middle font-sans text-fx-2xs font-semibold text-white/68">
                              Cerrada
                            </span>
                          )}
                        </div>
                        <div className="truncate text-xs text-white/68">
                          {empresaDe(c)} · {c.nombre} · {suyas.length} liquidaci{suyas.length === 1 ? "ón" : "ones"}
                          {liquidado > 0 && ` · liquidado ${formatoSoles(liquidado)}`}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {saldo && (
                          <div className="text-right">
                            <div className={`font-display text-base font-bold ${saldo.bajoUmbral ? "text-fx-error" : ""}`}>{formatoSoles(saldo.saldo)}</div>
                            <div className="text-fx-2xs text-white/60">saldo</div>
                          </div>
                        )}
                        <span className="text-white/60 transition-transform group-open:rotate-90">›</span>
                      </div>
                    </summary>
                    <div className="border-t border-white/5">
                      {suyas.length === 0 && <p className="px-5 py-4 text-fx-sm text-white/68">Sin liquidaciones todavía.</p>}
                      {suyas.map((l) => (
                        <Link
                          prefetch={false}
                          key={l.id}
                          href={`/liquidaciones/${l.id}`}
                          className="flex items-center justify-between gap-3 border-b border-white/5 px-4 py-3 text-fx-sm last:border-b-0 hover:bg-white/[0.03] md:px-5"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold">{l.folio}</div>
                            <div className="text-fx-xs text-white/68">
                              del {formatoFecha(l.fechaInicio)} al {l.fechaCierre ? formatoFecha(l.fechaCierre) : "hoy"} · {l.numMovimientos} gasto
                              {l.numMovimientos === 1 ? "" : "s"} · {formatoSoles(l.egresos)}
                            </div>
                          </div>
                          <BadgeLiquidacion estado={l.estado} />
                        </Link>
                      ))}
                    </div>
                  </details>
                );
              })}
          </Seccion>
        </>
      )}

      {vista === "autorizar" && (
        <Seccion
          titulo={`Gastos sobre el tope (${porAutorizar.total})`}
          vacio="No hay gastos esperando autorización."
          ayuda="No entran a ninguna liquidación hasta que los autorices. Si no corresponden, ábrelos y anúlalos con el motivo."
        >
          {porAutorizar.movimientos.map((m) => {
            const c = cajaDe(m.cajaId);
            const tope = empresas.find((e) => e.id === c?.empresaId)?.topeGasto;
            return (
              <div key={m.id} className="fx-card flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:px-5">
                <div className="min-w-0">
                  <Link prefetch={false} href={`/movimientos/${m.id}`} className="text-fx-md font-semibold hover:underline">
                    {m.detalle}
                  </Link>
                  <div className="text-xs text-white/68">
                    {m.proveedor ?? "Proveedor por definir"} · {formatoFecha(m.fecha)} · {c && `${codigoCaja(c)} · `}
                    {m.solicitante && `pidió ${m.solicitante} · `}
                    {m.estado === "pendiente" ? "falta sustento" : "sustentado"}
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="font-display text-lg font-bold text-fx-pendiente">{formatoSoles(m.monto)}</div>
                    {tope !== undefined && <div className="text-fx-2xs text-white/60">tope {formatoSoles(tope)}</div>}
                  </div>
                  <AutorizarGasto id={m.id} />
                </div>
              </div>
            );
          })}
        </Seccion>
      )}

      {vista === "ingresos" && <Ingresos />}

      {vista === "cajas" && (
        <GestionCajas
          cajas={todas}
          empresas={empresas.map((e) => ({ id: e.id, codigo: e.codigo, nombre: e.nombreCorto, topeGasto: e.topeGasto, topePlanillaDia: e.topePlanillaDia }))}
        />
      )}
    </main>
  );

  async function Ingresos() {
    const [recargas, areas, almacen] = await Promise.all([repo.listarRecargas(ids), repo.listarAreas(), almacenActivo()]);
    const anteriores: CajaAnterior[] = cajas.map((c) => ({
      id: c.id,
      empresaId: c.empresaId,
      area: c.area,
      numero: c.numero,
      codigo: codigoCaja(c),
      saldo: c.saldo,
      sinLiquidar: liquidaciones.find((l) => l.cajaId === c.id && l.estado === "abierta")?.numMovimientos ?? 0,
    }));
    const empresasIngreso: EmpresaIngreso[] = empresas.map((e) => ({
      id: e.id,
      codigo: e.codigo,
      nombre: e.nombreCorto,
      numeros: todas.filter((c) => c.empresaId === e.id).map((c) => c.numero),
    }));
    const cajasIngreso: CajaIngreso[] = cajas.map((c) => ({
      id: c.id,
      empresa: empresaDe(c),
      codigo: codigoCaja(c),
      nombre: c.nombre,
      // También las aprobadas de sus cajas anteriores (cerradas, misma empresa y área): la 006 se repone en la 7.
      porReponer: aprobadas
        .filter((l) => {
          const de = todas.find((x) => x.id === l.cajaId);
          return l.cajaId === c.id || (!!de && !de.activa && de.empresaId === c.empresaId && de.area === c.area);
        })
        .map((l) => ({ id: l.id, folio: l.folio, monto: l.egresos })),
    }));
    return (
      <>
        <FormularioIngreso cajas={cajasIngreso} empresas={empresasIngreso} areas={areas} anteriores={anteriores} almacen={almacen} />
        <Seccion titulo="Últimos ingresos" vacio="Aún no hay ingresos registrados.">
          {recargas.length > 0 && (
          <div className="fx-card overflow-hidden">
            {recargas.slice(0, 50).map((r) => {
              const c = cajaDe(r.cajaId);
              return (
                <div key={r.id} className="flex items-center justify-between gap-4 border-b border-white/5 px-4 py-3 text-fx-sm last:border-b-0 md:px-5">
                  <div className="min-w-0">
                    <div className="truncate">
                      {formatoFecha(r.fecha)} · {c ? codigoCaja(c) : ""} · {r.descripcion ?? ETIQUETA_TIPO_RECARGA[r.tipo]}
                    </div>
                    <div className="truncate text-fx-xs text-white/68">
                      {[ETIQUETA_TIPO_RECARGA[r.tipo], r.folioRepuesto && `repone ${r.folioRepuesto}`, ETIQUETA_FORMA_INGRESO[r.forma], r.banco, r.operacion && `Op. ${r.operacion}`]
                        .filter(Boolean)
                        .join(" · ")}
                      {" · "}
                      {r.conFoto ? (
                        <a href={`/api/recargas/${r.id}/comprobante`} target="_blank" rel="noreferrer" className="font-semibold text-fx-primary-light hover:underline">
                          Ver foto
                        </a>
                      ) : (
                        <AdjuntarFotoIngreso recargaId={r.id} cajaId={r.cajaId} fecha={r.fecha} monto={r.monto} almacen={almacen} />
                      )}
                    </div>
                  </div>
                  <div className={`shrink-0 font-semibold ${r.monto < 0 ? "text-fx-error" : "text-fx-completo"}`}>
                    {r.monto > 0 ? "+" : ""}
                    {formatoSoles(r.monto)}
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </Seccion>
      </>
    );
  }
}

function Seccion({ titulo, vacio, ayuda, children }: { titulo: string; vacio: string; ayuda?: string; children: React.ReactNode }) {
  const hay = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-xs uppercase tracking-[1.2px] text-white/60">{titulo}</h2>
      {ayuda && <p className="-mt-1 text-fx-xs text-white/68">{ayuda}</p>}
      {hay ? children : <div className="fx-card px-5 py-7 text-center text-sm text-white/68">{vacio}</div>}
    </section>
  );
}

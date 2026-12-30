import { randomUUID } from "node:crypto";
import { ErrorDeNegocio, type Repositorio } from "./repositorio";
import { fechaHoyLima } from "./esquemas";
import {
  estadoEsperado,
  type AdjuntoSubido,
  type GastoPlanillaDia,
  type Planilla,
  type Trabajador,
  claveTrabajador,
  type Area,
  AREAS_BASE,
  type CajaSaldo,
  type DetalleLiquidacion,
  type Empresa,
  type EstadoLiquidacion,
  type EstadoMovimiento,
  type LiquidacionResumen,
  type MedioPago,
  type MovimientoResumen,
  type NuevoMovimiento,
  type Opcion,
  type Proveedor,
  type Recarga,
  type UsuarioAdmin,
  MODULOS,
  claveCentro,
  codigoCaja,
  separarLiquidadoAntes,
  type TipoDevolucion,
} from "./tipos";

// Modo demo: réplica en memoria de supabase/seed.sql + algunos movimientos para que los
// saldos se vean reales. Se reinicia al reiniciar el servidor. Datos de EJEMPLO.

interface CajaDemo {
  id: string;
  siguienteId?: string | null;
  abiertaAlLiquidar?: boolean; // la abrió generar_liquidacion (no se puede eliminar)
  empresaId: string;
  numero: number;
  area: string;
  nombre: string;
  umbralAlerta: number;
  activa: boolean;
}
interface PagoDemo {
  id: string;
  cajaId: string;
  monto: number;
  medioPago: MedioPago | null;
  operacion: string | null;
  fecha: string;
}
interface DevolucionDemo {
  id: string;
  pagoId: string;
  tipo?: TipoDevolucion;
  monto: number;
  motivo: string;
  fecha: string;
  comprobantePath: string | null;
}
interface MovimientoDemo extends Omit<NuevoMovimiento, "adjuntos" | "pago"> {
  pagoId: string | null;
  corrigeId?: string | null;
  estado: EstadoMovimiento;
  liquidacionId: string;
  anulado: boolean;
  motivoAnulacion: string | null;
  creado: number;
  adjuntos: (AdjuntoSubido & { id: string })[];
  requiereAutorizacion: boolean; // monto > tope de la empresa al registrarlo
  autorizado: boolean;
}
interface LiquidacionDemo {
  id: string;
  cajaId: string;
  correlativo: number;
  folio: string;
  estado: EstadoLiquidacion;
  fechaInicio: string;
  fechaCierre: string | null;
  saldoInicial: number;
  // Snapshot al cerrar (como cerrar_liquidacion() en la BD).
  totalIngresos: number | null;
  totalGastado: number | null;
  saldoFinal: number | null;
  observaciones: string | null;
}
interface RecargaDemo extends Omit<Recarga, "folioRepuesto" | "conFoto"> {
  comprobantePath?: string | null;
  liquidacionIngresoId: string;
  liquidacionRepuestaId: string | null;
  traspasoCajaId?: string | null; // la otra caja del traspaso
}
interface Almacen {
  empresas: Empresa[];
  cajas: CajaDemo[];
  categorias: Opcion[];
  centrosCosto: (Opcion & { empresaId: string })[];
  solicitantes: { empresaId: string; nombre: string }[];
  proveedores: Proveedor[];
  movimientos: MovimientoDemo[];
  liquidaciones: LiquidacionDemo[];
  recargas: RecargaDemo[];
  usuarios: UsuarioAdmin[];
  areas?: Area[];
  pagos?: PagoDemo[];
  devoluciones?: DevolucionDemo[];
  planillas?: (Planilla & { anulada?: never })[];
  trabajadores?: (Trabajador & { empresaId: string })[];
}

function sembrar(): Almacen {
  const sl: Empresa = {
    id: randomUUID(),
    codigo: "SL",
    sigla: "SL",
    nombreCorto: "San Lorenzo",
    razonSocial: "Compañía San Lorenzo S.A.C.",
    ciudad: "TRUJILLO",
    topeGasto: 300,
    ruc: "20606424087",
    topePlanillaDia: 49,
  };
  const sipe: Empresa = {
    id: randomUUID(),
    codigo: "SIPE",
    sigla: "SP",
    nombreCorto: "SIPE",
    razonSocial: "SIPE",
    ciudad: "TRUJILLO",
    topeGasto: 300,
    ruc: null,
    topePlanillaDia: 49,
  };
  const caja = (empresaId: string, numero: number, area: string, nombre: string): CajaDemo => ({
    id: randomUUID(),
    empresaId,
    numero,
    area,
    nombre,
    umbralAlerta: 200,
    activa: true,
  });
  const mant = caja(sl.id, 1, "MT", "Mantenimiento");
  const oper = caja(sl.id, 2, "OP", "Operaciones");
  const gen = caja(sipe.id, 1, "GE", "General");

  const opciones = (empresaId: string, filas: [string, string][]) =>
    filas.map(([codigo, nombre]) => ({ id: randomUUID(), empresaId, codigo, nombre }));

  const categorias = [
    "Peajes",
    "Combustible",
    "Repuestos y ferretería",
    "Llantas",
    "Alimentación",
    "Movilidad",
    "Útiles de oficina",
    "Servicios",
    "Otros",
  ].map((nombre) => ({ id: randomUUID(), nombre }));
  const cat = (n: string) => categorias.find((c) => c.nombre === n)!.id;

  const proveedores: Proveedor[] = [
    ["RUC", "20522547957", "COVISOL - Peaje Chicama"],
    ["RUC", "20522598102", "COVISOL Ventas Corporativas"],
    ["DNI", "45872136", "Johan Yarlin Mesa Rios"],
    ["RUC", "20601234571", "Inversiones y Servicios Tiara"],
    ["RUC", "20487654329", "Estación de Servicios SR"],
  ].map(([tipoDoc, numDoc, razonSocial]) => ({
    id: randomUUID(),
    tipoDoc: tipoDoc as Proveedor["tipoDoc"],
    numDoc,
    razonSocial,
    nombreComercial: null,
  }));
  const prov = (n: string) => proveedores.find((p) => p.razonSocial === n)!.id;

  const mov = (
    cajaId: string,
    fecha: string,
    detalle: string,
    monto: number,
    extra: Partial<MovimientoDemo>,
  ): MovimientoDemo => ({
    id: randomUUID(),
    cajaId,
    liquidacionId: "", // se asigna abajo
    anulado: false,
    motivoAnulacion: null,
    creado: Date.now(),
    requiereAutorizacion: false,
    autorizado: false,
    pagoId: null,
    fecha,
    detalle,
    monto,
    solicitante: null,
    proveedorId: null,
    categoriaId: cat("Otros"),
    centroCostoId: null,
    tipoDocumento: null,
    serieNumero: null,
    medioPago: null,
    operacionPago: null,
    estado: "pendiente",
    adjuntos: [],
    ...extra,
  });

  // Caja 01 MT queda en S/ 560.00 (como el prototipo); SIPE 01 GE queda bajo el umbral.
  const movimientos: MovimientoDemo[] = [
    mov(mant.id, "2026-09-21", "Peaje pesado 4 ejes", 40.9, {
      proveedorId: prov("COVISOL - Peaje Chicama"), categoriaId: cat("Peajes"),
      tipoDocumento: "factura", medioPago: "efectivo", estado: "completo",
    }),
    mov(mant.id, "2026-09-19", "Parchado de llantas CAE899", 60, {
      proveedorId: prov("Johan Yarlin Mesa Rios"), categoriaId: cat("Llantas"),
      tipoDocumento: "boleta", medioPago: "yape", estado: "completo",
    }),
    mov(mant.id, "2026-09-18", "Bomba manual", 135, {
      categoriaId: cat("Repuestos y ferretería"), medioPago: "yape",
    }),
    mov(mant.id, "2026-09-17", "Pernos acerados x50", 135, {
      proveedorId: prov("Inversiones y Servicios Tiara"), categoriaId: cat("Repuestos y ferretería"),
      tipoDocumento: "factura", medioPago: "transferencia", estado: "completo",
    }),
    mov(mant.id, "2026-09-10", "Equipos para planta / muestra", 50, {}),
    mov(mant.id, "2026-09-08", "Combustible camioneta", 1019.1, {
      proveedorId: prov("Estación de Servicios SR"), categoriaId: cat("Combustible"),
      tipoDocumento: "factura", medioPago: "efectivo", estado: "completo",
    }),
    mov(oper.id, "2026-09-20", "Útiles de oficina", 150, {
      categoriaId: cat("Útiles de oficina"), tipoDocumento: "boleta", medioPago: "efectivo", estado: "completo",
    }),
    mov(gen.id, "2026-09-15", "Movilidad personal", 880, {
      categoriaId: cat("Movilidad"), tipoDocumento: "planilla_movilidad", medioPago: "efectivo", estado: "completo",
    }),
  ];

  // Una liquidación abierta por caja con sus gastos y la recarga de apertura.
  const empresasDemo = [sl, sipe];
  const cajasDemo = [mant, oper, gen];
  const liquidaciones: LiquidacionDemo[] = [];
  for (const c of cajasDemo) liquidaciones.push(nuevaLiquidacion(c, empresasDemo, liquidaciones, 1, "2026-09-01", 0));
  const liqDe = (cajaId: string) => liquidaciones.find((l) => l.cajaId === cajaId)!.id;
  for (const m of movimientos) {
    m.liquidacionId = liqDe(m.cajaId);
    // Los completos de ejemplo traen sus comprobantes (sin archivo real en modo demo).
    if (m.estado === "completo") {
      m.adjuntos.push(adjuntoDemo("documento"));
      if (m.medioPago !== "efectivo") m.adjuntos.push(adjuntoDemo("pago"));
    }
  }
  const apertura = (cajaId: string, monto: number): RecargaDemo => ({
    id: randomUUID(),
    cajaId,
    tipo: "apertura",
    monto,
    fecha: "2026-09-01",
    descripcion: "Fondo inicial",
    forma: "banco",
    banco: "BCP",
    operacion: null,
    recibo: null,
    nota: null,
    liquidacionIngresoId: liqDe(cajaId),
    liquidacionRepuestaId: null,
  });

  return {
    empresas: empresasDemo,
    cajas: cajasDemo,
    categorias,
    centrosCosto: [
      // Placas, áreas o cualquier destino del gasto: todo es centro de costo.
      ...opciones(sl.id, [["GEN", "General"], ["PLA", "Planta"], ["TRA", "Transporte"], ["ADM", "Administración"],
        ["T1Y-461", "T1Y-461"], ["BZL-893", "BZL-893"], ["CAE-899", "CAE-899"]]),
      ...opciones(sipe.id, [["GEN", "General"], ["OPE", "Operaciones"], ["ADM", "Administración"], ["T1P-831", "T1P-831"]]),
    ],
    solicitantes: [
      { empresaId: sl.id, nombre: "Carlos Ramírez" },
      { empresaId: sl.id, nombre: "Johan Mesa" },
      { empresaId: sipe.id, nombre: "María Torres" },
    ],
    proveedores,
    movimientos,
    liquidaciones,
    recargas: [apertura(mant.id, 2000), apertura(oper.id, 1000), apertura(gen.id, 1000)],
    usuarios: [
      { id: "demo", nombre: "Usuario Demo", email: null, esAdmin: true, esTesoreria: true, activo: true, modulos: null, accesos: [], creado: "2026-09-01" },
      {
        id: randomUUID(),
        nombre: "Carlos Ramírez",
        email: "carlos@ejemplo.com",
        esAdmin: false,
        esTesoreria: false,
        activo: true,
        modulos: ["registro", "pendientes", "historial"],
        accesos: [{ cajaId: mant.id, rol: "registrador" }],
        creado: "2026-09-02",
      },
    ],
  };
}

/** Folio con el número de la caja: SL-LIQ-MT-001, y -2, -3… si se liquida otra vez (como fx_siguiente_folio). */
function nuevaLiquidacion(
  caja: CajaDemo,
  empresas: Empresa[],
  existentes: LiquidacionDemo[],
  correlativo: number,
  fechaInicio: string,
  saldoInicial: number,
): LiquidacionDemo {
  const base = `${empresas.find((e) => e.id === caja.empresaId)!.codigo}-LIQ-${caja.area}-${String(caja.numero).padStart(3, "0")}`;
  let n = existentes.filter((l) => l.cajaId === caja.id && (l.folio === base || l.folio.startsWith(`${base}-`))).length;
  let folio = n === 0 ? base : `${base}-${n + 1}`;
  while (existentes.some((l) => l.folio === folio)) folio = `${base}-${++n + 1}`;
  return {
    id: randomUUID(),
    cajaId: caja.id,
    correlativo,
    folio,
    estado: "abierta",
    fechaInicio,
    fechaCierre: null,
    saldoInicial,
    totalIngresos: null,
    totalGastado: null,
    saldoFinal: null,
    observaciones: null,
  };
}

function adjuntoDemo(tipo: "documento" | "pago"): AdjuntoSubido & { id: string } {
  return { id: randomUUID(), tipo, storagePath: `demo/${randomUUID()}.jpg`, mimeType: "image/jpeg", tamanoBytes: 1, nombreArchivo: null };
}

// globalThis para sobrevivir a la recarga en caliente de `next dev`.
const g = globalThis as unknown as { __factudexDemo?: Almacen };
const db = (g.__factudexDemo ??= sembrar());

const sinOrigen = ({ empresaId: _, ...o }: Opcion & { empresaId: string }): Opcion => o;
const redondear = (n: number) => Math.round(n * 100) / 100;
const suma = <T>(xs: T[], f: (x: T) => number) => redondear(xs.reduce((s, x) => s + f(x), 0));

/** Liquidación abierta de la caja; la crea si no hay (como fx_liquidacion_abierta). */
function liquidacionAbierta(cajaId: string): LiquidacionDemo {
  const abierta = db.liquidaciones.find((l) => l.cajaId === cajaId && l.estado === "abierta");
  if (abierta) return abierta;
  const caja = db.cajas.find((c) => c.id === cajaId)!;
  const correlativo = Math.max(0, ...db.liquidaciones.filter((l) => l.cajaId === cajaId).map((l) => l.correlativo)) + 1;
  const nueva = nuevaLiquidacion(caja, db.empresas, db.liquidaciones, correlativo, fechaHoyLima(), 0);
  db.liquidaciones.push(nueva);
  return nueva;
}

/** Como fx_liquidable(): completo, no anulado y, si pasa el tope, autorizado. */
const liquidable = (m: MovimientoDemo) => !m.anulado && m.estado === "completo" && (!m.requiereAutorizacion || m.autorizado);

/** Como v_pagos: lo sustentado, lo devuelto, lo que falta y si alguna salida tiene la constancia. */
function infoPago(pagoId: string) {
  const p = (db.pagos ??= []).find((x) => x.id === pagoId)!;
  const salidas = db.movimientos.filter((m) => m.pagoId === pagoId);
  const sustentado = redondear(suma(salidas.filter((m) => !m.anulado), (m) => m.monto));
  const devuelto = redondear(suma((db.devoluciones ??= []).filter((d) => d.pagoId === pagoId), (d) => d.monto));
  return {
    pago: p,
    salidas,
    sustentado,
    devuelto,
    falta: redondear(p.monto - sustentado - devuelto),
    tieneConstancia: salidas.some((m) => m.adjuntos.some((a) => a.tipo === "pago")),
  };
}

/** Como fx_estado_movimiento(): documento + constancia (la suya o la del pago) + pago cuadrado. */
const estadoDe = (m: MovimientoDemo) => {
  const info = m.pagoId ? infoPago(m.pagoId) : null;
  const estado = estadoEsperado(
    m.adjuntos.some((a) => a.tipo === "documento"),
    m.adjuntos.some((a) => a.tipo === "pago") || !!info?.tieneConstancia,
    m.medioPago,
  );
  return info && info.falta !== 0 ? "pendiente" : estado;
};

/** ¿Su liquidación ya se generó? (en revisión o aprobada: ya no se toca) */
const yaRendido = (m: MovimientoDemo) => {
  const l = db.liquidaciones.find((x) => x.id === m.liquidacionId);
  return !!l && l.estado !== "abierta" && l.estado !== "observada";
};

const codigoDe = (cajaId: string) => {
  const c = db.cajas.find((x) => x.id === cajaId)!;
  return codigoCaja({ empresaCodigo: db.empresas.find((e) => e.id === c.empresaId)!.codigo, area: c.area, numero: c.numero });
};

/** Como fx_recalcular_pago(): el estado de las salidas de un pago que siguen en una liquidación abierta. */
function recalcularPago(pagoId: string | null) {
  if (!pagoId) return;
  for (const m of db.movimientos.filter((x) => x.pagoId === pagoId && !yaRendido(x))) m.estado = estadoDe(m);
}

/** Lo ya rendido de un pago, agrupado por liquidación. */
function yaLiquidadoDe(pagoId: string) {
  const grupos = new Map<string, { folio: string; cajaCodigo: string; monto: number }>();
  for (const m of db.movimientos.filter((x) => x.pagoId === pagoId && !x.anulado && yaRendido(x))) {
    const l = db.liquidaciones.find((x) => x.id === m.liquidacionId)!;
    const g = grupos.get(l.folio) ?? { folio: l.folio, cajaCodigo: codigoDe(l.cajaId), monto: 0 };
    g.monto = redondear(g.monto + m.monto);
    grupos.set(l.folio, g);
  }
  return [...grupos.values()];
}

function resumen(m: MovimientoDemo): MovimientoResumen {
  const prov = db.proveedores.find((p) => p.id === m.proveedorId);
  return {
    id: m.id,
    cajaId: m.cajaId,
    liquidacionId: m.liquidacionId,
    fecha: m.fecha,
    detalle: m.detalle,
    monto: m.monto,
    solicitante: m.solicitante,
    proveedor: prov?.razonSocial ?? null,
    proveedorDoc: prov?.numDoc ?? null,
    categoria: db.categorias.find((c) => c.id === m.categoriaId)?.nombre ?? null,
    centroCosto: db.centrosCosto.find((c) => c.id === m.centroCostoId)?.nombre ?? null,
    tipoDocumento: m.tipoDocumento,
    serieNumero: m.serieNumero,
    medioPago: m.medioPago,
    operacionPago: m.operacionPago,
    estado: m.estado,
    anulado: m.anulado,
    faltaDocumento: !m.adjuntos.some((a) => a.tipo === "documento"),
    faltaPago:
      m.medioPago !== "efectivo" &&
      !m.adjuntos.some((a) => a.tipo === "pago") &&
      !(m.pagoId && infoPago(m.pagoId).tieneConstancia),
    porAutorizar: m.requiereAutorizacion && !m.autorizado && !m.anulado,
    pagoId: m.pagoId,
    pagoFalta: m.pagoId ? infoPago(m.pagoId).falta : 0,
    observaciones: m.observaciones ?? null,
    corrigeId: m.corrigeId ?? null,
  };
}

/** Como fx_traspasar_caja(): pasa saldo y gastos sin liquidar; con `cerrar`, también accesos y cierra la anterior. */
function traspasar(anteriorId: string, nuevaId: string, cerrar: boolean): number {
    const a = db.cajas.find((c) => c.id === anteriorId);
    const n = db.cajas.find((c) => c.id === nuevaId);
    if (!a || !n || a.id === n.id) throw new ErrorDeNegocio("Caja no encontrada");
    if (a.empresaId !== n.empresaId || a.area !== n.area)
      throw new ErrorDeNegocio("El saldo solo pasa entre cajas de la misma empresa y área");
    if (cerrar && !a.activa) throw new ErrorDeNegocio("La caja anterior ya está cerrada");
    const codigo = (c: CajaDemo) =>
      codigoCaja({ empresaCodigo: db.empresas.find((e) => e.id === c.empresaId)!.codigo, area: c.area, numero: c.numero });
    const liqA = liquidacionAbierta(a.id);
    const liqN = liquidacionAbierta(n.id);
    const vivos = (m: MovimientoDemo) => !m.anulado;
    const efectivo = redondear(
      suma(db.recargas.filter((r) => r.cajaId === a.id), (r) => r.monto) -
        suma(db.movimientos.filter((m) => m.cajaId === a.id && vivos(m)), (m) => m.monto),
    );
    let saldo = efectivo;
    const movidos = db.movimientos.filter((x) => x.liquidacionId === liqA.id && vivos(x));
    for (const m of movidos) {
      saldo += m.monto;
      m.cajaId = n.id;
      m.liquidacionId = liqN.id;
    }
    saldo = redondear(saldo);
    const hoy = fechaHoyLima();
    const ajuste = (cajaId: string, monto: number, descripcion: string, liq: LiquidacionDemo, otra: string): RecargaDemo => ({
      id: randomUUID(),
      cajaId,
      tipo: "ajuste",
      monto,
      fecha: hoy,
      descripcion,
      forma: "otros",
      banco: null,
      operacion: null,
      recibo: null,
      nota: null,
      liquidacionIngresoId: liq.id,
      liquidacionRepuestaId: null,
      traspasoCajaId: otra,
    });
    const detalle = movidos.length
      ? ` (efectivo S/ ${efectivo.toFixed(2)} + ${movidos.length} gasto${movidos.length === 1 ? "" : "s"} sin liquidar)`
      : "";
    if (saldo !== 0)
      db.recargas.push(
        ajuste(a.id, -saldo, `${cerrar ? "Saldo pasado a" : "Corrección pasada a"} ${codigo(n)}${detalle}`, liqA, n.id),
        ajuste(n.id, saldo, `${cerrar ? "Saldo de" : "Corrección de liquidación observada de"} ${codigo(a)}${detalle}`, liqN, a.id),
      );
    if (!cerrar) return saldo;
    for (const u of db.usuarios) {
      const acceso = u.accesos.find((x) => x.cajaId === a.id);
      if (acceso && !u.accesos.some((x) => x.cajaId === n.id)) u.accesos.push({ cajaId: n.id, rol: acceso.rol });
    }
    a.activa = false;
    a.siguienteId = n.id;
    return saldo;
}

/** La caja abierta que hoy reemplaza a una cerrada (6 → 7 → 8…). */
function siguienteActiva(cajaId: string): CajaDemo | null {
  let c = db.cajas.find((x) => x.id === cajaId);
  for (let i = 0; c?.siguienteId && i < 50; i++) {
    c = db.cajas.find((x) => x.id === c!.siguienteId);
    if (c?.activa) return c;
  }
  return null;
}

/** Como fx_conciliar_caja_cerrada(): lo que cambió en una caja cerrada pasa a la que sigue. */
function conciliarCerrada(cajaId: string) {
  const c = db.cajas.find((x) => x.id === cajaId);
  if (!c || c.activa) return;
  const n = siguienteActiva(cajaId);
  if (n) traspasar(cajaId, n.id, false);
}

/** Como fx_abrir_siguiente_caja(): abre la caja siguiente de la empresa y le pasa todo. */
function abrirSiguiente(cajaId: string): CajaDemo {
  const a = db.cajas.find((x) => x.id === cajaId)!;
  const numero = Math.max(0, ...db.cajas.filter((c) => c.empresaId === a.empresaId).map((c) => c.numero)) + 1;
  const n: CajaDemo = { ...a, id: randomUUID(), numero, activa: true, siguienteId: null, abiertaAlLiquidar: true };
  db.cajas.push(n);
  traspasar(a.id, n.id, true);
  return n;
}

const ordenMovimientos = (a: MovimientoDemo, b: MovimientoDemo) =>
  b.fecha.localeCompare(a.fecha) || b.creado - a.creado;

function resumenLiquidacion(l: LiquidacionDemo): LiquidacionResumen {
  const movs = db.movimientos.filter((m) => m.liquidacionId === l.id && !m.anulado);
  const completos = movs.filter(liquidable);
  const pendientes = movs.filter((m) => !liquidable(m));
  const ingresos = suma(db.recargas.filter((r) => r.liquidacionIngresoId === l.id), (r) => r.monto);
  const egresos = suma(completos, (m) => m.monto);
  const vivo = l.estado === "abierta" || l.estado === "observada";
  return {
    id: l.id,
    cajaId: l.cajaId,
    folio: l.folio,
    correlativo: l.correlativo,
    estado: l.estado,
    fechaInicio: l.fechaInicio,
    fechaCierre: l.fechaCierre,
    saldoInicial: l.saldoInicial,
    ingresos: vivo ? ingresos : (l.totalIngresos ?? ingresos),
    egresos: vivo ? egresos : (l.totalGastado ?? egresos),
    porReembolsar: vivo ? redondear(l.saldoInicial + ingresos - egresos) : (l.saldoFinal ?? 0),
    numMovimientos: movs.length,
    numIncompletos: pendientes.length,
    montoIncompletos: suma(pendientes, (m) => m.monto),
    observaciones: l.observaciones,
  };
}

function aRecarga(r: RecargaDemo): Recarga {
  const { liquidacionIngresoId: _, liquidacionRepuestaId, comprobantePath, ...resto } = r;
  return {
    ...resto,
    folioRepuesto: db.liquidaciones.find((l) => l.id === liquidacionRepuestaId)?.folio ?? null,
    conFoto: !!comprobantePath,
  };
}

/** Como tg_movimiento_bloqueo: solo se edita en una liquidación abierta u observada. */
function editable(m: MovimientoDemo) {
  const estado = db.liquidaciones.find((l) => l.id === m.liquidacionId)?.estado;
  if (estado !== "abierta" && estado !== "observada")
    throw new ErrorDeNegocio(`La liquidación está ${estado} y el movimiento ya no puede modificarse`);
}

/** Lo gastado por trabajador y día en planillas no anuladas de la empresa. */
function gastosPlanilla(empresaId: string): GastoPlanillaDia[] {
  const sumas = new Map<string, GastoPlanillaDia>();
  for (const p of (db.planillas ??= []).filter((x) => x.empresaId === empresaId)) {
    if (db.movimientos.find((m) => m.id === p.movimientoId)?.anulado) continue;
    for (const f of p.filas) {
      const clave = claveTrabajador(f.trabajador, f.dni);
      const k = `${clave}|${f.fecha}`;
      const g = sumas.get(k) ?? { clave, fecha: f.fecha, total: 0 };
      g.total = redondear(g.total + f.importe);
      sumas.set(k, g);
    }
  }
  return [...sumas.values()];
}

export const repositorioDemo: Repositorio = {
  async usuarioActual() {
    // En demo el usuario es administrador: ve todos los módulos y el panel de usuarios.
    return { id: "demo", nombre: "Usuario Demo", email: null, esAdmin: true, esTesoreria: true, activo: true, modulos: [...MODULOS] };
  },

  async listarEmpresas() {
    return db.empresas;
  },

  async listarCajas(): Promise<CajaSaldo[]> {
    return db.cajas.filter((c) => c.activa).map((c) => {
      const empresa = db.empresas.find((e) => e.id === c.empresaId)!;
      const recargado = suma(db.recargas.filter((r) => r.cajaId === c.id), (r) => r.monto);
      const movs = db.movimientos.filter((m) => m.cajaId === c.id && !m.anulado);
      const saldo = redondear(recargado - suma(movs, (m) => m.monto));
      return {
        ...c,
        empresaCodigo: empresa.codigo,
        saldo,
        bajoUmbral: saldo < c.umbralAlerta,
        pendientes: movs.filter((m) => m.estado === "pendiente").length,
      };
    });
  },

  async listarCategorias() {
    return db.categorias;
  },

  async listarCentrosCosto(empresaId) {
    return db.centrosCosto.filter((c) => c.empresaId === empresaId).map(sinOrigen);
  },

  async listarSolicitantes(empresaId) {
    return db.solicitantes.filter((x) => x.empresaId === empresaId).map((x) => x.nombre);
  },

  async buscarProveedores(texto) {
    const q = texto.trim().toLowerCase();
    if (!q) return [];
    return db.proveedores
      .filter((p) => `${p.razonSocial} ${p.nombreComercial ?? ""} ${p.numDoc}`.toLowerCase().includes(q))
      .slice(0, 8);
  },

  async crearProveedor(p) {
    if (db.proveedores.some((x) => x.tipoDoc === p.tipoDoc && x.numDoc === p.numDoc)) {
      throw new ErrorDeNegocio(`Ya existe un proveedor con ${p.tipoDoc} ${p.numDoc}`);
    }
    const nuevo: Proveedor = { id: randomUUID(), ...p, nombreComercial: null };
    db.proveedores.push(nuevo);
    return nuevo;
  },

  async crearCentroCosto(empresaId, nombre) {
    const igual = db.centrosCosto.find(
      (c) => c.empresaId === empresaId && (claveCentro(c.nombre) === claveCentro(nombre) || claveCentro(c.codigo ?? "") === claveCentro(nombre)),
    );
    if (igual) return sinOrigen(igual);
    const nuevo = { id: randomUUID(), empresaId, codigo: claveCentro(nombre).slice(0, 30), nombre };
    db.centrosCosto.push(nuevo);
    return sinOrigen(nuevo);
  },

  async registrarMovimiento(m) {
    const caja = db.cajas.find((c) => c.id === m.cajaId);
    if (!caja) throw new ErrorDeNegocio("La caja no existe");
    const empresaId = caja.empresaId;
    if (m.centroCostoId && !db.centrosCosto.some((c) => c.id === m.centroCostoId && c.empresaId === empresaId))
      throw new ErrorDeNegocio("El centro de costo no pertenece a la empresa de la caja");
    if (db.movimientos.some((x) => x.id === m.id)) throw new ErrorDeNegocio("Movimiento duplicado");
    const { pago, ...datos } = m;
    if (pago?.nuevo) {
      if ((db.pagos ??= []).some((p) => p.id === pago.id)) throw new ErrorDeNegocio("Ese pago ya se registró");
      db.pagos.push({ id: pago.id, cajaId: m.cajaId, monto: pago.monto, medioPago: m.medioPago, operacion: m.operacionPago, fecha: m.fecha });
    } else if (pago && !(db.pagos ??= []).some((p) => p.id === pago.id && db.cajas.find((c) => c.id === p.cajaId)?.empresaId === empresaId)) {
      throw new ErrorDeNegocio("El pago es de otra empresa");
    }

    const nuevo: MovimientoDemo = {
      ...datos,
      pagoId: pago?.id ?? null,
      adjuntos: m.adjuntos.map((a) => ({ ...a, id: randomUUID() })),
      estado: "pendiente",
      liquidacionId: liquidacionAbierta(m.cajaId).id,
      anulado: false,
      motivoAnulacion: null,
      creado: Date.now(),
      requiereAutorizacion: m.monto > db.empresas.find((e) => e.id === empresaId)!.topeGasto,
      autorizado: false,
    };
    db.movimientos.push(nuevo);
    nuevo.estado = estadoDe(nuevo);
    recalcularPago(nuevo.pagoId);
    return { id: m.id, estado: nuevo.estado };
  },

  async permisosCaja() {
    return { registrar: true, aprobar: true };
  },

  async listarMovimientos(f) {
    const texto = f.texto.trim().toLowerCase();
    const filtrados = db.movimientos
      .filter((m) => f.cajaIds.includes(m.cajaId))
      .filter((m) => (f.estado === "anulado" ? m.anulado : !m.anulado))
      .filter((m) => (f.estado !== "pendiente" && f.estado !== "completo") || m.estado === f.estado)
      .filter((m) => f.estado !== "por_autorizar" || (m.requiereAutorizacion && !m.autorizado))
      .filter((m) => (!f.desde || m.fecha >= f.desde) && (!f.hasta || m.fecha <= f.hasta))
      .map(resumen)
      .filter(
        (m) =>
          !texto ||
          [m.detalle, m.serieNumero, m.solicitante, m.proveedor, m.proveedorDoc]
            .some((x) => x?.toLowerCase().includes(texto)),
      );
    const orden = new Map(db.movimientos.map((m) => [m.id, m]));
    filtrados.sort((a, b) => ordenMovimientos(orden.get(a.id)!, orden.get(b.id)!));
    return { movimientos: filtrados.slice(0, f.limite), total: filtrados.length };
  },

  async obtenerMovimiento(id) {
    const m = db.movimientos.find((x) => x.id === id);
    if (!m) return null;
    const l = db.liquidaciones.find((x) => x.id === m.liquidacionId)!;
    return {
      ...resumen(m),
      proveedorId: m.proveedorId,
      motivoAnulacion: m.motivoAnulacion,
      liquidacion: { id: l.id, folio: l.folio, estado: l.estado },
      adjuntos: m.adjuntos.map((a) => ({
        id: a.id,
        tipo: a.tipo,
        mimeType: a.mimeType,
        nombreArchivo: a.nombreArchivo ?? null,
        url: null, // en demo no se guarda el archivo
      })),
    };
  },

  async completarMovimiento(c) {
    const m = db.movimientos.find((x) => x.id === c.id);
    if (!m) throw new ErrorDeNegocio("El movimiento no existe");
    if (m.medioPago !== c.medioPago) editable(m);
    Object.assign(m, {
      proveedorId: c.proveedorId,
      tipoDocumento: c.tipoDocumento,
      serieNumero: c.serieNumero,
      medioPago: c.medioPago,
      operacionPago: c.operacionPago,
    });
    m.adjuntos.push(...c.adjuntos.map((a) => ({ ...a, id: randomUUID() })));
    m.estado = estadoDe(m);
    recalcularPago(m.pagoId);
    return m.estado;
  },

  async anularMovimiento(id, motivo) {
    const m = db.movimientos.find((x) => x.id === id);
    if (!m || m.anulado) throw new ErrorDeNegocio("No se pudo anular: ya está anulado o no existe");
    editable(m);
    m.anulado = true;
    m.motivoAnulacion = motivo;
    recalcularPago(m.pagoId);
    conciliarCerrada(m.cajaId);
  },

  async listarLiquidaciones(cajaIds) {
    return db.liquidaciones
      .filter((l) => cajaIds.includes(l.cajaId))
      .sort((a, b) => b.correlativo - a.correlativo)
      .map(resumenLiquidacion);
  },

  async obtenerLiquidacion(id): Promise<DetalleLiquidacion | null> {
    const l = db.liquidaciones.find((x) => x.id === id);
    if (!l) return null;
    const anterior = db.liquidaciones.find((x) => x.cajaId === l.cajaId && x.correlativo === l.correlativo - 1);
    return {
      ...resumenLiquidacion(l),
      folioAnterior: anterior?.folio ?? null,
      movimientos: db.movimientos
        .filter((m) => m.liquidacionId === id && !m.anulado)
        .sort((a, b) => -ordenMovimientos(a, b))
        .map(resumen),
      recargas: db.recargas.filter((r) => r.liquidacionIngresoId === id).map(aRecarga),
    };
  },

  async cerrarLiquidacion(id) {
    const l = db.liquidaciones.find((x) => x.id === id);
    if (!l) throw new ErrorDeNegocio("La liquidación no existe");
    if (l.estado !== "abierta" && l.estado !== "observada")
      throw new ErrorDeNegocio(`La liquidación ${l.folio} está ${l.estado}`);
    const movs = db.movimientos.filter((m) => m.liquidacionId === id && !m.anulado);
    if (!movs.some(liquidable))
      throw new ErrorDeNegocio(`La liquidación ${l.folio} no tiene movimientos completos para liquidar`);

    l.estado = "en_revision";
    l.fechaCierre ??= fechaHoyLima();
    const siguiente = liquidacionAbierta(l.cajaId);
    if (siguiente.fechaInicio > l.fechaCierre) siguiente.fechaInicio = l.fechaCierre;
    for (const m of movs) if (!liquidable(m)) m.liquidacionId = siguiente.id;

    l.totalIngresos = suma(db.recargas.filter((r) => r.liquidacionIngresoId === id), (r) => r.monto);
    l.totalGastado = suma(movs.filter(liquidable), (m) => m.monto);
    l.saldoFinal = redondear(l.saldoInicial + l.totalIngresos - l.totalGastado);
    const proxima = db.liquidaciones.find((x) => x.cajaId === l.cajaId && x.correlativo === l.correlativo + 1);
    if (proxima) proxima.saldoInicial = l.saldoFinal;
    conciliarCerrada(l.cajaId);
  },

  async generarLiquidacion(cajaId, desde, hasta, excluir) {
    if (hasta < desde) throw new ErrorDeNegocio('La fecha "hasta" no puede ser anterior a "desde"');
    if (hasta > fechaHoyLima()) throw new ErrorDeNegocio('La fecha "hasta" no puede ser futura');
    const l = db.liquidaciones.find((x) => x.cajaId === cajaId && x.estado === "abierta");
    if (!l) throw new ErrorDeNegocio("La caja no tiene gastos por liquidar");
    const entra = (m: MovimientoDemo) => liquidable(m) && m.fecha >= desde && m.fecha <= hasta && !excluir.includes(m.id);
    const movs = db.movimientos.filter((m) => m.liquidacionId === l.id);
    if (!movs.some(entra)) throw new ErrorDeNegocio("No hay gastos completos para liquidar en ese rango");

    Object.assign(l, { estado: "en_revision", fechaInicio: desde, fechaCierre: hasta });
    const nueva = liquidacionAbierta(cajaId);
    nueva.fechaInicio = hasta;
    for (const m of movs) if (!entra(m)) m.liquidacionId = nueva.id;
    l.totalIngresos = suma(db.recargas.filter((r) => r.liquidacionIngresoId === l.id), (r) => r.monto);
    l.totalGastado = suma(movs.filter(entra), (m) => m.monto);
    l.saldoFinal = redondear(l.saldoInicial + l.totalIngresos - l.totalGastado);
    nueva.saldoInicial = l.saldoFinal;
    // Una caja, una liquidación: se cierra y se abre la siguiente con el saldo y lo que quedó.
    const siguiente = abrirSiguiente(cajaId);
    return { folio: l.folio, cajaNueva: { id: siguiente.id, codigo: codigoDe(siguiente.id) } };
  },

  async autorizarMovimiento(id) {
    const m = db.movimientos.find((x) => x.id === id);
    if (!m || !m.requiereAutorizacion || m.autorizado || m.anulado)
      throw new ErrorDeNegocio("El gasto no requiere autorización o ya fue autorizado");
    m.autorizado = true;
  },

  async listarCajasAdmin() {
    return db.cajas.map((c) => ({ ...c, empresaCodigo: db.empresas.find((e) => e.id === c.empresaId)!.codigo }));
  },

  async eliminarCaja(id) {
    // Mismas reglas que eliminar_caja() en la BD.
    const c = db.cajas.find((x) => x.id === id);
    if (!c) throw new ErrorDeNegocio("Caja no encontrada");
    const codigo = codigoDe(c.id);
    if (!c.activa) throw new ErrorDeNegocio(`${codigo} ya está cerrada: solo se eliminan cajas abiertas por error`);
    if (db.movimientos.some((m) => m.cajaId === c.id))
      throw new ErrorDeNegocio(`${codigo} tiene gastos registrados (aunque estén anulados): no se puede eliminar`);
    if ((db.pagos ?? []).some((p) => p.cajaId === c.id)) throw new ErrorDeNegocio(`${codigo} tiene pagos registrados: no se puede eliminar`);
    if (db.recargas.some((r) => r.cajaId === c.id && r.liquidacionRepuestaId))
      throw new ErrorDeNegocio(`${codigo} ya repuso una liquidación: no se puede eliminar`);
    if (db.liquidaciones.some((l) => l.cajaId === c.id && l.estado !== "abierta"))
      throw new ErrorDeNegocio(`${codigo} ya tiene liquidaciones generadas: no se puede eliminar`);
    if (c.abiertaAlLiquidar) throw new ErrorDeNegocio(`${codigo} se abrió sola al liquidar la caja anterior: no se puede eliminar`);
    const a =
      db.cajas.find((x) => x.siguienteId === c.id) ??
      db.cajas.find((x) => !x.activa && db.recargas.some((r) => r.cajaId === c.id && r.traspasoCajaId === x.id));
    if (a && db.cajas.some((x) => x.empresaId === a.empresaId && x.area === a.area && x.activa && x.id !== c.id))
      throw new ErrorDeNegocio("Ya hay otra caja abierta de esa área: no se puede devolver el saldo a la anterior");
    if (a) {
      db.recargas = db.recargas.filter(
        (r) => !((r.cajaId === a.id && r.traspasoCajaId === c.id) || (r.cajaId === c.id && r.traspasoCajaId === a.id)),
      );
      a.activa = true;
      a.siguienteId = null;
    }
    for (const x of db.cajas) if (x.siguienteId === c.id) x.siguienteId = null;
    db.recargas = db.recargas.filter((r) => r.cajaId !== c.id);
    db.liquidaciones = db.liquidaciones.filter((l) => l.cajaId !== c.id);
    for (const u of db.usuarios) u.accesos = u.accesos.filter((x) => x.cajaId !== c.id);
    db.cajas = db.cajas.filter((x) => x.id !== c.id);
    return a ? codigoDe(a.id) : null;
  },

  async guardarCaja(c) {
    if (db.cajas.some((x) => x.empresaId === c.empresaId && x.numero === c.numero && x.id !== c.id))
      throw new ErrorDeNegocio(`Ya existe la caja N° ${String(c.numero).padStart(2, "0")} en esa empresa`);
    const { id, ...datos } = c;
    const actual = id ? db.cajas.find((x) => x.id === id) : undefined;
    if (actual) {
      Object.assign(actual, datos);
      return actual.id;
    }
    const nueva = { id: randomUUID(), ...datos };
    db.cajas.push(nueva);
    return nueva.id;
  },

  async actualizarTope(empresaId, tope, cual = "gasto") {
    const e = db.empresas.find((x) => x.id === empresaId);
    if (!e) throw new ErrorDeNegocio("La empresa no existe");
    if (cual === "planilla") e.topePlanillaDia = tope;
    else e.topeGasto = tope;
  },

  async revisarLiquidacion(id, aprobar, observaciones) {
    const l = db.liquidaciones.find((x) => x.id === id);
    if (!l || l.estado !== "en_revision") throw new ErrorDeNegocio("La liquidación no está en revisión");
    l.estado = aprobar ? "aprobada" : "observada";
    l.observaciones = observaciones;
  },

  async listarRecargas(cajaIds, desde) {
    return db.recargas
      .filter((r) => cajaIds.includes(r.cajaId) && (!desde || r.fecha >= desde))
      .sort((a, b) => b.fecha.localeCompare(a.fecha))
      .map(aRecarga);
  },

  async registrarRecarga(r) {
    if (r.liquidacionRepuestaId) {
      const l = db.liquidaciones.find((x) => x.id === r.liquidacionRepuestaId);
      const de = db.cajas.find((c) => c.id === l?.cajaId);
      const destino = db.cajas.find((c) => c.id === r.cajaId);
      const mismaLinea = !!de && !!destino && de.empresaId === destino.empresaId && de.area === destino.area;
      if (!l || !mismaLinea || l.estado !== "aprobada")
        throw new ErrorDeNegocio(
          "Solo se puede reponer una liquidación aprobada de esta caja o de una anterior de la misma empresa y área",
        );
      l.estado = "repuesta";
    }
    const { liquidacionRepuestaId, ...resto } = r;
    const id = randomUUID();
    db.recargas.push({
      ...resto,
      id,
      liquidacionIngresoId: liquidacionAbierta(r.cajaId).id,
      liquidacionRepuestaId,
    });
    return id;
  },

  async adjuntarComprobanteRecarga(id, path) {
    const r = db.recargas.find((x) => x.id === id);
    if (!r) throw new ErrorDeNegocio("Ingreso no encontrado");
    r.comprobantePath = path;
  },

  async traspasarCaja(anteriorId, nuevaId) {
    return traspasar(anteriorId, nuevaId, true);
  },

  async obtenerPago(id) {
    if (!(db.pagos ??= []).some((p) => p.id === id)) return null;
    const i = infoPago(id);
    return separarLiquidadoAntes({
      id,
      cajaId: i.pago.cajaId,
      cajaCodigo: codigoDe(i.pago.cajaId),
      empresaId: db.cajas.find((c) => c.id === i.pago.cajaId)!.empresaId,
      monto: i.pago.monto,
      medioPago: i.pago.medioPago,
      operacion: i.pago.operacion,
      fecha: i.pago.fecha,
      sustentado: i.sustentado,
      devuelto: i.devuelto,
      falta: i.falta,
      tieneConstancia: i.tieneConstancia,
      salidas: [...i.salidas].sort((a, b) => a.creado - b.creado).map(resumen),
      devoluciones: (db.devoluciones ??= [])
        .filter((d) => d.pagoId === id)
        .map((d) => ({
          id: d.id,
          pagoId: d.pagoId,
          tipo: d.tipo ?? "devolucion",
          monto: d.monto,
          motivo: d.motivo,
          fecha: d.fecha,
          conFoto: !!d.comprobantePath,
        })),
      yaLiquidado: yaLiquidadoDe(id),
    });
  },

  async vincularAPago(pagoId, movimientoId) {
    const p = (db.pagos ??= []).find((x) => x.id === pagoId);
    if (!p) throw new ErrorDeNegocio("El pago no existe");
    const m = db.movimientos.find((x) => x.id === movimientoId);
    if (!m) throw new ErrorDeNegocio("El gasto no existe");
    if (m.anulado) throw new ErrorDeNegocio("El gasto está anulado");
    if (m.pagoId) throw new ErrorDeNegocio("Ese gasto ya es parte de un pago");
    const empresa = (cajaId: string) => db.cajas.find((c) => c.id === cajaId)?.empresaId;
    if (empresa(m.cajaId) !== empresa(p.cajaId)) throw new ErrorDeNegocio("El gasto es de otra empresa");
    const falta = infoPago(pagoId).falta;
    if (m.monto > falta + 0.005)
      throw new ErrorDeNegocio(`El gasto (S/ ${m.monto.toFixed(2)}) es mayor que lo que falta del pago (S/ ${falta.toFixed(2)})`);
    m.pagoId = pagoId;
    recalcularPago(pagoId);
  },

  async corregirMovimiento(c) {
    const o = db.movimientos.find((x) => x.id === c.originalId);
    if (!o || o.anulado) throw new ErrorDeNegocio("El gasto no existe o está anulado");
    if (o.corrigeId) throw new ErrorDeNegocio("Esa línea ya es una corrección: corrige el gasto original");
    const liq = db.liquidaciones.find((l) => l.id === o.liquidacionId)!;
    if (liq.estado === "abierta" || liq.estado === "observada")
      throw new ErrorDeNegocio(`El gasto sigue en la liquidación ${liq.folio}: corrígelo ahí, anulándolo y registrándolo de nuevo`);
    const vigente = redondear(o.monto + suma(db.movimientos.filter((m) => m.corrigeId === o.id && !m.anulado), (m) => m.monto));
    const dif = redondear(c.montoCorrecto - vigente);
    if (dif === 0) throw new ErrorDeNegocio(`El gasto ya está en S/ ${vigente.toFixed(2)}`);
    const serie = c.serieNumero?.trim() || null;
    await repositorioDemo.registrarMovimiento({
      id: c.id,
      cajaId: c.cajaId,
      fecha: fechaHoyLima(),
      solicitante: o.solicitante,
      proveedorId: o.proveedorId,
      categoriaId: o.categoriaId,
      centroCostoId: o.centroCostoId,
      detalle: `Corrección de ${o.serieNumero ?? "gasto"} (${liq.folio}): ahora S/ ${c.montoCorrecto.toFixed(2)}${serie && serie !== o.serieNumero ? ` con ${serie}` : ""}`,
      observaciones: c.motivo,
      monto: dif,
      tipoDocumento: o.tipoDocumento,
      serieNumero: serie ?? o.serieNumero,
      medioPago: "efectivo",
      operacionPago: null,
      pago: null,
      adjuntos: [],
    });
    db.movimientos.find((m) => m.id === c.id)!.corrigeId = o.id;
  },

  async listarCorrecciones(originalIds) {
    return db.movimientos
      .filter((m) => !!m.corrigeId && originalIds.includes(m.corrigeId))
      .map((m) => ({
        id: m.id,
        originalId: m.corrigeId!,
        serieNumero: m.serieNumero,
        motivo: m.observaciones ?? null,
        monto: m.monto,
        detalle: m.detalle,
        folio: db.liquidaciones.find((l) => l.id === m.liquidacionId)!.folio,
        anulado: m.anulado,
      }));
  },

  async actualizarObservaciones(id, texto) {
    const m = db.movimientos.find((x) => x.id === id);
    if (!m) throw new ErrorDeNegocio("El gasto no existe");
    m.observaciones = texto;
  },

  async convertirEnPago(movimientoId, monto) {
    const m = db.movimientos.find((x) => x.id === movimientoId);
    if (!m) throw new ErrorDeNegocio("El gasto no existe");
    if (m.anulado) throw new ErrorDeNegocio("El gasto está anulado");
    if (m.pagoId) throw new ErrorDeNegocio("Este gasto ya es parte de un pago con varias salidas");
    if (!(monto > m.monto)) throw new ErrorDeNegocio(`El pago total debe ser mayor que este gasto (S/ ${m.monto.toFixed(2)})`);
    const id = randomUUID();
    (db.pagos ??= []).push({ id, cajaId: m.cajaId, monto: redondear(monto), medioPago: m.medioPago, operacion: m.operacionPago, fecha: m.fecha });
    m.pagoId = id;
    recalcularPago(id);
    return id;
  },

  async listarAnteriores(empresaId, desde) {
    const cajas = new Set(db.cajas.filter((c) => c.empresaId === empresaId).map((c) => c.id));
    const folioDe = (m: MovimientoDemo) => db.liquidaciones.find((l) => l.id === m.liquidacionId)?.folio ?? null;
    const pagos = (db.pagos ??= [])
      .filter((p) => cajas.has(p.cajaId))
      .map((p) => ({ p, i: infoPago(p.id) }))
      .filter(({ i }) => i.falta > 0)
      .sort((a, b) => b.p.fecha.localeCompare(a.p.fecha))
      .map(({ p, i }) => ({
        id: p.id,
        cajaId: p.cajaId,
        cajaCodigo: codigoDe(p.cajaId),
        fecha: p.fecha,
        monto: p.monto,
        medioPago: p.medioPago,
        operacion: p.operacion,
        sustentado: i.sustentado,
        falta: i.falta,
        salidas: i.salidas
          .filter((m) => !m.anulado)
          .map((m) => ({ detalle: m.detalle, monto: m.monto, folio: folioDe(m), liquidado: yaRendido(m) })),
      }));
    const gastos = db.movimientos
      .filter((m) => cajas.has(m.cajaId) && !m.pagoId && !m.anulado && m.fecha >= desde)
      .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creado - a.creado)
      .slice(0, 60)
      .map((m) => ({
        id: m.id,
        cajaId: m.cajaId,
        cajaCodigo: codigoDe(m.cajaId),
        fecha: m.fecha,
        detalle: m.detalle,
        proveedor: db.proveedores.find((p) => p.id === m.proveedorId)?.razonSocial ?? null,
        monto: m.monto,
        medioPago: m.medioPago,
        folio: folioDe(m),
        liquidado: yaRendido(m),
      }));
    return { pagos, gastos };
  },

  async registrarDevolucion(d) {
    if (!(db.pagos ??= []).some((p) => p.id === d.pagoId)) throw new ErrorDeNegocio("El pago no existe");
    (db.devoluciones ??= []).push({
      id: randomUUID(),
      pagoId: d.pagoId,
      tipo: d.tipo,
      monto: d.monto,
      motivo: d.motivo,
      fecha: fechaHoyLima(),
      comprobantePath: d.comprobantePath,
    });
    recalcularPago(d.pagoId);
  },

  async listarTrabajadores(empresaId) {
    return (db.trabajadores ??= [])
      .filter((t) => t.empresaId === empresaId)
      .map(({ nombre, dni }) => ({ nombre, dni }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  },

  async siguientePlanilla(empresaId) {
    const suyas = (db.planillas ??= []).filter((p) => p.empresaId === empresaId);
    const ultima = suyas.at(-1);
    if (!ultima) return null;
    return { serie: ultima.serie, numero: Math.max(...suyas.filter((p) => p.serie === ultima.serie).map((p) => p.numero)) + 1 };
  },

  async gastosPlanillaDia(empresaId, desde) {
    return gastosPlanilla(empresaId).filter((g) => g.fecha >= desde);
  },

  async crearPlanilla(p) {
    const caja = db.cajas.find((c) => c.id === p.cajaId);
    if (!caja) throw new ErrorDeNegocio("La caja no existe");
    const empresa = db.empresas.find((e) => e.id === caja.empresaId)!;
    if ((db.planillas ??= []).some((x) => x.empresaId === empresa.id && x.serie === p.serie && x.numero === p.numero))
      throw new ErrorDeNegocio(`Ya existe la planilla ${p.serie}-${p.numero} en esta empresa`);
    // Tope por trabajador y día (como tg_planilla_tope).
    const usados = new Map(gastosPlanilla(empresa.id).map((g) => [`${g.clave}|${g.fecha}`, g.total]));
    for (const f of p.filas) {
      const k = `${claveTrabajador(f.trabajador, f.dni)}|${f.fecha}`;
      const antes = usados.get(k) ?? 0;
      if (antes + f.importe > empresa.topePlanillaDia + 0.001)
        throw new ErrorDeNegocio(
          `${f.trabajador} ya suma S/ ${antes.toFixed(2)} el ${f.fecha.split("-").reverse().join("/")}: el tope es S/ ${empresa.topePlanillaDia.toFixed(2)} por trabajador y día`,
        );
      usados.set(k, antes + f.importe);
    }
    const total = redondear(suma(p.filas, (f) => f.importe));
    const pago = p.pagoId ? (db.pagos ??= []).find((x) => x.id === p.pagoId) : undefined;
    const nombres = [...new Set(p.filas.map((f) => f.trabajador.trim()))];
    await repositorioDemo.registrarMovimiento({
      id: p.movimientoId,
      cajaId: p.cajaId,
      fecha: p.fechaEmision,
      solicitante: p.solicitante,
      proveedorId: null,
      categoriaId: p.categoriaId ?? "",
      centroCostoId: p.centroCostoId,
      detalle: `Planilla de movilidad ${p.serie}-${p.numero} · ${nombres.length === 1 ? nombres[0] : "Varios"}`,
      monto: total,
      tipoDocumento: "planilla_movilidad",
      serieNumero: `${p.serie}-${p.numero}`,
      medioPago: pago?.medioPago ?? p.medioPago ?? "efectivo",
      operacionPago: pago?.operacion ?? p.operacionPago ?? null,
      observaciones: p.observaciones ?? null,
      pago: pago ? { id: pago.id, monto: pago.monto, nuevo: false } : null,
      adjuntos: [],
    });
    const id = randomUUID();
    db.planillas.push({
      id,
      empresaId: empresa.id,
      movimientoId: p.movimientoId,
      cajaId: p.cajaId,
      serie: p.serie,
      numero: p.numero,
      fechaEmision: p.fechaEmision,
      filas: p.filas,
      total,
    });
    for (const f of p.filas)
      if (f.dni && !(db.trabajadores ??= []).some((t) => t.empresaId === empresa.id && t.dni === f.dni))
        db.trabajadores.push({ empresaId: empresa.id, nombre: f.trabajador.trim(), dni: f.dni });
    return id;
  },

  async obtenerPlanilla(id) {
    return (db.planillas ??= []).find((p) => p.id === id) ?? null;
  },

  async obtenerPlanillaDeMovimiento(movimientoId) {
    return (db.planillas ??= []).find((p) => p.movimientoId === movimientoId) ?? null;
  },

  async agregarAdjuntos(movimientoId, adjuntos) {
    const m = db.movimientos.find((x) => x.id === movimientoId);
    if (!m) throw new ErrorDeNegocio("El movimiento no existe");
    m.adjuntos.push(...adjuntos.map((a) => ({ ...a, id: randomUUID() })));
    m.estado = estadoDe(m);
    recalcularPago(m.pagoId);
  },

  async archivosParaExcel(movimientoIds, recargaIds) {
    const movs = db.movimientos.filter((m) => movimientoIds.includes(m.id));
    const pagoIds = new Set(movs.flatMap((m) => (m.pagoId ? [m.pagoId] : [])));
    const adjuntos = db.movimientos
      .filter((m) => movimientoIds.includes(m.id) || (m.pagoId && pagoIds.has(m.pagoId)))
      .flatMap((m) =>
        m.adjuntos
          .filter((a) => movimientoIds.includes(m.id) || a.tipo === "pago")
          .map((a) => ({ id: a.id, movimientoId: m.id, pagoId: m.pagoId, tipo: a.tipo, storagePath: a.storagePath })),
      );
    const recargas = db.recargas
      .filter((r) => recargaIds.includes(r.id) && r.comprobantePath)
      .map((r) => ({ id: r.id, storagePath: r.comprobantePath! }));
    return { adjuntos, recargas };
  },

  async listarAreas() {
    return [...(db.areas ??= [...AREAS_BASE])].sort((a, b) => a.codigo.localeCompare(b.codigo));
  },

  async crearArea(a) {
    const areas = (db.areas ??= [...AREAS_BASE]);
    if (areas.some((x) => x.codigo === a.codigo)) throw new ErrorDeNegocio(`Ya existe el área ${a.codigo}`);
    areas.push(a);
  },

  async listarUsuarios() {
    return [...db.usuarios].sort((a, b) => a.nombre.localeCompare(b.nombre));
  },

  async crearUsuario(u) {
    if (db.usuarios.some((x) => x.email?.toLowerCase() === u.email.toLowerCase()))
      throw new ErrorDeNegocio("Ya existe un usuario con ese correo");
    const id = randomUUID();
    db.usuarios.push({
      id,
      nombre: u.nombre,
      email: u.email,
      esAdmin: u.esAdmin,
      esTesoreria: u.esTesoreria,
      activo: true,
      modulos: u.modulos,
      accesos: u.esAdmin ? [] : u.accesos,
      creado: fechaHoyLima(),
    });
    return id; // en demo la contraseña no se guarda
  },

  async actualizarUsuario(u) {
    const x = db.usuarios.find((y) => y.id === u.id);
    if (!x) throw new ErrorDeNegocio("El usuario no existe");
    Object.assign(x, {
      nombre: u.nombre,
      esAdmin: u.esAdmin,
      esTesoreria: u.esTesoreria,
      activo: u.activo,
      modulos: u.modulos,
      accesos: u.esAdmin ? [] : u.accesos,
    });
  },

  async cambiarContrasena(id) {
    if (!db.usuarios.some((y) => y.id === id)) throw new ErrorDeNegocio("El usuario no existe");
  },
};

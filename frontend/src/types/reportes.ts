// Respuestas de los reportes del backend (TurnoCajaService y ReporteBackupController).
import type { MovimientoCaja, Monto, Venta } from './models';

export type MetodoPagoTotales = Record<'efectivo' | 'tarjeta' | 'sinpe' | 'credito', number>;

export interface TurnoDelDia {
  id: number;
  numero_dia: number | null;
  cajero: string | null;
  estado: 'abierto' | 'cerrado';
  viene_de_otro_dia: boolean;
  fecha_apertura: string;
  fecha_cierre: string | null;
  monto_inicial: number;
  total_efectivo_esperado: number | null;
  total_efectivo_contado: number | null;
  diferencia_arqueo: number | null;
  efectivo_dejado_caja: number | null;
  diferencia_apertura: number | null;
}

export interface DepartamentoVendido {
  departamento: string;
  unidades_vendidas: number;
  total_ventas: number;
  costo_total: number;
  ganancia_bruta: number;
}

/** Secciones comunes del corte (TurnoCajaService::construirBloquesResumen). */
interface BloquesCorte {
  sin_datos: false;
  turno: {
    id: number | null;
    numero_dia?: number | null;
    estado: 'abierto' | 'cerrado' | 'sin_cierre';
    fecha_apertura: string;
    fecha_cierre?: string | null;
    total_efectivo_contado?: Monto | null;
    diferencia_arqueo?: Monto | null;
    usuario?: { nombre: string } | null;
  };
  ventas_totales: number;
  ganancia_bruta_total: number;
  desglose_pagos: MetodoPagoTotales;
  gaveta_efectivo: {
    monto_inicial: number;
    ventas_efectivo: number;
    abonos_efectivo: number;
    entradas_efectivo: number;
    salidas_efectivo: number;
    prestamos_efectivo: number;
    efectivo_esperado: number;
    /** Solo en el corte del día: lo llevado a la caja fuerte al cerrar turnos (ya incluido en lo contado). */
    retirado_caja_fuerte?: number;
    /** Solo en el corte del día: lo que no coincidió al abrir los turnos siguientes (entra en lo esperado). */
    diferencias_apertura?: number;
  };
  abonos_otros_metodos?: {
    sinpe: number;
    tarjeta: number;
  };
  estadisticas: {
    cantidad_tickets: number;
    ticket_promedio: number;
    articulos_vendidos: number;
    primera_venta: string | null;
    ultima_venta: string | null;
  };
  ventas_por_departamento: DepartamentoVendido[];
  top_productos: { nombre: string; unidades: number; total: number }[];
  movimientos_caja: MovimientoCaja[];
  anulaciones: { cantidad: number; monto_total_anulado: number; lista: Venta[] };
}

/** GET /turnos/{id}/resumen */
export interface CorteTurno extends BloquesCorte {
  es_corte_dia: false;
}

/** GET /turnos/corte-dia con turnos o ventas ese día. */
export interface CorteDia extends BloquesCorte {
  es_corte_dia: true;
  fecha: string;
  cantidad_turnos: number;
  cajeros: string[];
  turnos_del_dia: TurnoDelDia[];
}

export type CorteConDatos = CorteTurno | CorteDia;

/** GET /turnos/corte-dia sin turnos ni ventas. */
export interface CorteSinDatos {
  es_corte_dia: true;
  sin_datos: true;
  fecha: string;
  cantidad_turnos: 0;
  cajeros: string[];
}

export type ResumenCorte = CorteConDatos | CorteSinDatos;

export interface ProductoProveedor {
  id: number;
  codigo_barras: string;
  nombre: string;
  precio_venta: number;
  unidades_vendidas: number;
  total_ventas: number;
  costo_total: number;
  ganancia: number;
}

export interface ProveedorRanking {
  id: number;
  departamento: string;
  total_productos_catalogo: number;
  unidades_vendidas: number;
  total_ventas: number;
  costo_total: number;
  ganancia: number;
  productos: ProductoProveedor[];
}

/** GET /reportes/ventas-periodo */
export interface ReportePeriodo {
  desde: string;
  hasta: string;
  ventas_totales: number;
  numero_ventas: number;
  venta_promedio: number;
  ganancia_total: number;
  desglose_pagos: MetodoPagoTotales;
  ventas_por_dia: { fecha: string; total_ventas: number; cantidad: number }[];
  ventas_por_hora: { hora: string; total_ventas: number; cantidad: number }[];
  ventas_por_departamento: (Omit<DepartamentoVendido, 'ganancia_bruta'> & { ganancia: number })[];
  ranking_proveedores: ProveedorRanking[];
  top_productos: { producto: string; unidades: number; total_ventas: number; ganancia: number }[];
  anulaciones: { cantidad: number; monto: number };
}

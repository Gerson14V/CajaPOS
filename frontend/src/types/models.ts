export interface Usuario {
  id: number;
  nombre: string;
  username: string;
  rol: 'admin' | 'cajero';
  activo: boolean;
  tema_preferido: 'light' | 'dark';
}

export interface Departamento {
  id: number;
  nombre: string;
  activo: boolean;
}

export interface Producto {
  id: number;
  departamento_id: number;
  departamento?: Departamento;
  codigo_barras: string;
  nombre: string;
  precio_compra: number;
  precio_venta: number;
  controlar_stock: boolean;
  stock_actual: number;
  stock_minimo: number;
  mostrar_boton_rapido: boolean;
  activo: boolean;
}

export interface Cliente {
  id: number;
  nombre: string;
  telefono?: string | null;
  notas?: string | null;
  saldo_deudor: number;
  activo: boolean;
  /** Fiado, abono o préstamo más reciente (solo en GET /clientes). */
  ultimo_movimiento?: { tipo: 'fiado' | 'abono' | 'prestamo'; monto: number; fecha: string } | null;
}

export interface TurnoCaja {
  id: number;
  numero_dia?: number | null;
  usuario_id: number;
  usuario?: Usuario;
  fecha_apertura: string;
  fecha_cierre?: string | null;
  estado: 'abierto' | 'cerrado';
  monto_inicial: number;
  total_efectivo_esperado?: number | null;
  total_efectivo_contado?: number | null;
  diferencia_arqueo?: number | null;
}

export interface ItemCarrito {
  uid: string;
  producto_id: number | null;
  codigo_barras: string;
  descripcion_producto: string;
  precio_unitario: number;
  cantidad: number;
  subtotal: number;
  stock_actual?: number;
  controlar_stock?: boolean;
}

export interface PagoItem {
  metodo_pago: 'efectivo' | 'tarjeta' | 'sinpe' | 'credito';
  monto: number;
  monto_recibido?: number;
  vuelto_entregado?: number;
}

/** Existencia actualizada que el servidor devuelve después de una venta o anulación. */
export interface StockActualizado {
  id: number;
  stock_actual: number;
}

export interface ClienteActualizado {
  id: number;
  saldo_deudor: number;
}

export interface RespuestaVenta {
  id: number;
  numero_ticket: number;
  numero_dia?: number | null;
  total: number;
  estado: 'completada' | 'en_espera' | 'anulada';
  motivo_anulacion?: string | null;
  productos_actualizados?: StockActualizado[];
  cliente_actualizado?: ClienteActualizado | null;
}

/** Los campos con cast decimal:2 de Laravel llegan como texto ("1500.00"). */
export type Monto = number | string;

/** Referencia mínima a otro registro (relación cargada con id y nombre). */
export interface RegistroNombrado {
  id: number;
  nombre: string;
}

export interface DetalleVenta {
  id: number;
  producto_id: number | null;
  descripcion_producto: string;
  cantidad: number;
  precio_unitario: Monto;
  subtotal: Monto;
}

export interface PagoVenta {
  id: number;
  metodo_pago: PagoItem['metodo_pago'];
  monto: Monto;
  monto_recibido?: Monto | null;
  vuelto_entregado?: Monto | null;
}

export interface Venta {
  id: number;
  numero_ticket: number;
  numero_dia?: number | null;
  turno_id: number;
  usuario_id: number;
  cliente_id: number | null;
  total: Monto;
  estado: 'completada' | 'en_espera' | 'anulada';
  motivo_anulacion?: string | null;
  fecha_anulacion?: string | null;
  created_at: string;
  updated_at: string;
  detalles?: DetalleVenta[];
  pagos?: PagoVenta[];
  cliente?: RegistroNombrado | null;
  usuario?: RegistroNombrado | null;
  anulada_por?: RegistroNombrado | null;
}

export interface MovimientoCaja {
  id: number;
  turno_id: number;
  usuario_id: number;
  cliente_id: number | null;
  tipo: 'entrada' | 'salida' | 'abono_cliente' | 'prestamo_cliente';
  metodo_pago: PagoItem['metodo_pago'];
  monto: Monto;
  concepto: string;
  created_at: string;
  cliente?: RegistroNombrado | null;
  usuario?: RegistroNombrado | null;
}

export interface MovimientoInventario {
  id: number;
  producto_id: number;
  usuario_id: number;
  tipo: string;
  cantidad: number;
  stock_anterior: number;
  stock_nuevo: number;
  motivo: string | null;
  created_at: string;
  producto?: { id: number; nombre: string; codigo_barras: string } | null;
  usuario?: RegistroNombrado | null;
}

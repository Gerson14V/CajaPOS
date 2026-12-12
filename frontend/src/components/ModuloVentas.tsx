import React, { useState, useRef, useEffect, useEffectEvent, useCallback, useMemo } from 'react';
import { usePos } from '../context/PosContext';
import { api, generarClaveIdempotencia, mensajeError, postConReintento } from '../api/client';
import { ItemCarrito, PagoItem, Producto, RespuestaVenta, Venta } from '../types/models';
import { BotonAccion } from './BotonAccion';
import { Aviso, AvisoFlotante } from './AvisoFlotante';
import { sonidos, sonidosActivos } from '../utils/sonidos';
import { imprimirTicket, numeroTicket, numeroTurno } from '../utils/ticket';
import { fechaLocalISO } from '../utils/fechaLocal';

export const ModuloVentas: React.FC = () => {
  const {
    usuario,
    turno,
    productos,
    clientes,
    configuracion,
    carrito,
    agregarAlCarrito,
    agregarArticuloComun,
    cambiarCantidadCarrito,
    eliminarDelCarrito,
    reemplazarCarrito,
    limpiarCarrito,
    quitarDelCarritoLoEnviado,
    aplicarStockActualizado,
    actualizarSaldoCliente,
    decidirTurno,
  } = usePos();

  const [busqueda, setBusqueda] = useState('');
  const [mensaje, setMensaje] = useState<Aviso | null>(null);
  const cerrarMensaje = useCallback(() => setMensaje(null), []);
  const [indiceSugerencia, setIndiceSugerencia] = useState(-1);
  const inputScanRef = useRef<HTMLInputElement>(null);
  const ultimoToqueRapido = useRef({ id: 0, t: 0 });

  const [modalCobro, setModalCobro] = useState(false);
  const [modalComun, setModalComun] = useState(false);
  const [modalCajaMov, setModalCajaMov] = useState<'entrada' | 'salida' | null>(null);
  const [modalEspera, setModalEspera] = useState(false);
  const [ventasEnEspera, setVentasEnEspera] = useState<Venta[]>([]);
  const [ventaEnEsperaId, setVentaEnEsperaId] = useState<number | null>(null);
  const [procesandoVenta, setProcesandoVenta] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [procesandoMovCaja, setProcesandoMovCaja] = useState(false);
  const [claveMovCaja, setClaveMovCaja] = useState('');
  const [efectivoDisponible, setEfectivoDisponible] = useState<number | null>(null);
  const [anulandoId, setAnulandoId] = useState<number | null>(null);
  const [cargandoLista, setCargandoLista] = useState<'ventas_dia' | 'espera' | null>(null);

  // Modal Ventas del Día
  const [modalVentasDia, setModalVentasDia] = useState(false);
  const [ventasDia, setVentasDia] = useState<Venta[]>([]);

  const [metodoPrincipal, setMetodoPrincipal] = useState<'efectivo' | 'tarjeta' | 'sinpe' | 'credito' | 'mixto'>('efectivo');
  const [pagaCon, setPagaCon] = useState('');
  const [clienteId, setClienteId] = useState<string>('');
  const [montoEfectivoMixto, setMontoEfectivoMixto] = useState('0');
  const [montoTarjetaMixto, setMontoTarjetaMixto] = useState('0');
  const [montoSinpeMixto, setMontoSinpeMixto] = useState('0');
  const [montoCreditoMixto, setMontoCreditoMixto] = useState('0');
  const impresionAutomatica = (configuracion['impresion_escpos_activa'] ?? '0') === '1';
  const [imprimirAlCobrar, setImprimirAlCobrar] = useState(impresionAutomatica);
  const [filtroVentasDia, setFiltroVentasDia] = useState<'todas' | 'completada' | 'anulada' | 'en_espera'>('todas');

  const [comunDesc, setComunDesc] = useState('Artículo común');
  const [comunPrecio, setComunPrecio] = useState('');
  const [comunCant, setComunCant] = useState('1');
  const [movMonto, setMovMonto] = useState('');
  const [movConcepto, setMovConcepto] = useState('');
  const [errorMovCaja, setErrorMovCaja] = useState<string | null>(null);

  const totalVenta = useMemo(
    () => Math.round(carrito.reduce((acc, i) => acc + i.subtotal, 0) * 100) / 100,
    [carrito]
  );
  const efMixtoVal = Number(montoEfectivoMixto) || 0;
  const tjMixtoVal = Number(montoTarjetaMixto) || 0;
  const spMixtoVal = Number(montoSinpeMixto) || 0;
  const crMixtoVal = Number(montoCreditoMixto) || 0;
  const sumaMixto = Math.round((efMixtoVal + tjMixtoVal + spMixtoVal + crMixtoVal) * 100) / 100;
  const mixtoSinNegativos = efMixtoVal >= 0 && tjMixtoVal >= 0 && spMixtoVal >= 0 && crMixtoVal >= 0;
  const faltaClienteCredito =
    (metodoPrincipal === 'credito' || (metodoPrincipal === 'mixto' && crMixtoVal > 0)) &&
    !clienteId;
  const mixtoCuadra = metodoPrincipal !== 'mixto' || (mixtoSinNegativos && Math.abs(sumaMixto - totalVenta) < 0.01);
  const efectivoSuficiente = metodoPrincipal !== 'efectivo' || (Number(pagaCon) || 0) + 0.001 >= totalVenta;
  const cobroValido = totalVenta > 0 && !faltaClienteCredito && mixtoCuadra && efectivoSuficiente;

  // Límite de crédito sugerido (Configuración > Formas de Pago): solo advierte, no bloquea
  const limiteCredito = Number(configuracion['limite_credito_default'] || 0);
  const montoACredito = metodoPrincipal === 'credito' ? totalVenta : metodoPrincipal === 'mixto' ? crMixtoVal : 0;
  const clienteCredito = clientes.find((c) => String(c.id) === clienteId);
  const deudaResultante = clienteCredito ? Number(clienteCredito.saldo_deudor) + montoACredito : 0;
  const excedeLimiteCredito = limiteCredito > 0 && montoACredito > 0 && !!clienteCredito && deudaResultante > limiteCredito;
  const mostrarRapidos = (configuracion['panel_botones_rapidos'] ?? '1') === '1';
  const botonesRapidos = useMemo(() => productos.filter((p) => p.mostrar_boton_rapido), [productos]);

  const sugerenciasBusqueda = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (q.length <= 1 || q.includes('*')) return [];
    return productos
      .filter((p) => p.nombre.toLowerCase().includes(q) || p.codigo_barras.toLowerCase().includes(q))
      .slice(0, 6);
  }, [busqueda, productos]);

  const hayModalAbierto =
    modalCobro || modalComun || modalCajaMov !== null || modalEspera || modalVentasDia || !usuario || !turno || decidirTurno;

  const conSonido = sonidosActivos(configuracion);

  /** Agrega un producto con sonido de confirmación (o de error si no hay existencias). */
  const agregarProducto = useCallback(
    (prod: Producto, cantidad = 1): boolean => {
      const err = agregarAlCarrito(prod, cantidad);
      if (err) {
        if (conSonido) sonidos.error();
        setMensaje({ tipo: 'danger', texto: err });
        return false;
      }
      if (conSonido) sonidos.agregado();
      // Un acierto limpia avisos de error anteriores, pero no el de "venta registrada / vuelto"
      setMensaje((prev) => (prev && prev.tipo !== 'success' ? null : prev));
      return true;
    },
    [agregarAlCarrito, conSonido]
  );

  const procesarTerminoBusqueda = useCallback(
    (textoCrudo: string) => {
      let termino = textoCrudo.trim();
      if (!termino) return;

      let cantidadMultiplicador = 1;
      if (termino.includes('*')) {
        const partes = termino.split('*');
        const cantParseada = parseInt(partes[0], 10);
        if (!isNaN(cantParseada) && cantParseada > 0 && partes[1]) {
          cantidadMultiplicador = cantParseada;
          termino = partes[1].trim();
        }
      }

      const codigoNormalizado = termino.length === 1 && /^\d$/.test(termino) ? `0${termino}` : termino;
      const exacto = productos.find(
        (p) => p.codigo_barras.toLowerCase() === termino.toLowerCase() || p.codigo_barras === codigoNormalizado
      );

      if (exacto) {
        agregarProducto(exacto, cantidadMultiplicador);
        setBusqueda('');
        return;
      }

      const porNombre = productos.filter((p) => p.nombre.toLowerCase().includes(termino.toLowerCase()));
      if (porNombre.length === 1) {
        agregarProducto(porNombre[0], cantidadMultiplicador);
        setBusqueda('');
      } else if (porNombre.length === 0) {
        if (conSonido) sonidos.error();
        setMensaje({ tipo: 'warning', texto: `No se encontró producto con código o nombre "${termino}"` });
        setBusqueda('');
      } else {
        setMensaje({
          tipo: 'info',
          texto: `${porNombre.length} productos coinciden con "${termino}". Elija con las flechas ↑ ↓ y presione Enter.`,
        });
      }
    },
    [productos, agregarProducto, conSonido]
  );

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const seleccionada = indiceSugerencia >= 0 ? sugerenciasBusqueda[indiceSugerencia] : undefined;
    if (seleccionada) {
      agregarProducto(seleccionada, 1);
      setBusqueda('');
    } else {
      procesarTerminoBusqueda(busqueda);
    }
    setIndiceSugerencia(-1);
    inputScanRef.current?.focus();
  };

  // Navegación con flechas dentro de las sugerencias de búsqueda
  const navegarSugerencias = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (sugerenciasBusqueda.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndiceSugerencia((i) => (i + 1) % sugerenciasBusqueda.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndiceSugerencia((i) => (i <= 0 ? sugerenciasBusqueda.length - 1 : i - 1));
    } else if (e.key === 'Escape') {
      setBusqueda('');
      setIndiceSugerencia(-1);
    }
  };

  useEffect(() => {
    if (!hayModalAbierto) {
      inputScanRef.current?.focus();
    }
  }, [hayModalAbierto]);

  const ventaEnEsperaActiva = carrito.length > 0 && !!turno && !!usuario ? ventaEnEsperaId : null;

  const mantenerFocoEnLector = (e: React.MouseEvent) => {
    if (hayModalAbierto) return;
    const target = e.target as HTMLElement;
    const interactivo = target.closest('input, select, textarea, button, a');
    if (!interactivo) {
      inputScanRef.current?.focus();
    }
  };

  const abrirModalCobro = () => {
    setIdempotencyKey(generarClaveIdempotencia('venta'));
    setMetodoPrincipal('efectivo');
    setPagaCon(String(totalVenta));
    setMontoEfectivoMixto(String(totalVenta));
    setMontoTarjetaMixto('0');
    setMontoSinpeMixto('0');
    setMontoCreditoMixto('0');
    setImprimirAlCobrar(impresionAutomatica);
    setModalCobro(true);
  };

  const ventasDiaFiltradas = useMemo(
    () => (filtroVentasDia === 'todas' ? ventasDia : ventasDia.filter((v) => v.estado === filtroVentasDia)),
    [ventasDia, filtroVentasDia]
  );
  const totalesPorMetodo = useMemo(
    () =>
      ventasDia
        .filter((v) => v.estado === 'completada')
        .flatMap((v) => v.pagos || [])
        .reduce<Record<string, number>>((acc, p) => {
          acc[p.metodo_pago] = (acc[p.metodo_pago] || 0) + Number(p.monto);
          return acc;
        }, {}),
    [ventasDia]
  );

  const abrirVentasDelDia = async () => {
    if (!turno || cargandoLista) return;
    setCargandoLista('ventas_dia');
    try {
      // Por fecha real: si el turno viene abierto de ayer, no se mezclan los tickets de ayer
      const res = await api.get(`/ventas?fecha=${fechaLocalISO()}`);
      setVentasDia(res.data);
      setFiltroVentasDia('todas');
      setModalVentasDia(true);
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudieron cargar las ventas del día.') });
    } finally {
      setCargandoLista(null);
    }
  };

  const abrirMovimientoCaja = (tipo: 'entrada' | 'salida') => {
    setErrorMovCaja(null);
    setMovMonto('');
    setMovConcepto('');
    setClaveMovCaja(generarClaveIdempotencia(tipo));
    setEfectivoDisponible(null);
    setModalCajaMov(tipo);
    // Consulta liviana: muestra cuánto efectivo hay antes de registrar una salida
    if (tipo === 'salida' && turno) {
      api
        .get(`/turnos/${turno.id}/efectivo`)
        .then((res) => setEfectivoDisponible(Number(res.data.efectivo_disponible)))
        .catch(() => setEfectivoDisponible(null));
    }
  };

  const eliminarTicketDelDia = async (ventaId: number, numero: number) => {
    if (!usuario || anulandoId !== null) return;
    const motivo = window.prompt(
      `¿Desea eliminar/anular el Ticket #${numero}? (Se devolverá el inventario y se revertirá el cobro).\nMotivo:`,
      'Cancelado en caja'
    );
    if (!motivo || !motivo.trim()) return;

    setAnulandoId(ventaId);
    try {
      const res = await api.post<RespuestaVenta>(`/ventas/${ventaId}/anular`, {
        motivo_anulacion: motivo.trim(),
      });
      aplicarStockActualizado(res.data.productos_actualizados);
      actualizarSaldoCliente(res.data.cliente_actualizado);
      // Actualizar la fila en la lista abierta sin volver a descargarla
      setVentasDia((prev) =>
        prev.map((v) =>
          v.id === ventaId
            ? { ...v, estado: 'anulada', motivo_anulacion: res.data.motivo_anulacion ?? motivo.trim() }
            : v
        )
      );
      setMensaje({ tipo: 'warning', texto: `Ticket #${numero} eliminado/anulado y existencias restauradas.` });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo anular el ticket.') });
    } finally {
      setAnulandoId(null);
    }
  };

  const confirmarVenta = async (estado: 'completada' | 'en_espera') => {
    if (procesandoVenta || !turno || !usuario || carrito.length === 0) return;
    if (estado === 'completada' && !cobroValido) return;

    const pagos: PagoItem[] = [];

    if (estado === 'completada') {
      if (metodoPrincipal === 'mixto') {
        const ef = Number(montoEfectivoMixto) || 0;
        const tj = Number(montoTarjetaMixto) || 0;
        const sp = Number(montoSinpeMixto) || 0;
        const cr = Number(montoCreditoMixto) || 0;
        if (ef > 0) pagos.push({ metodo_pago: 'efectivo', monto: ef });
        if (tj > 0) pagos.push({ metodo_pago: 'tarjeta', monto: tj });
        if (sp > 0) pagos.push({ metodo_pago: 'sinpe', monto: sp });
        if (cr > 0) pagos.push({ metodo_pago: 'credito', monto: cr });
      } else {
        const recibido = metodoPrincipal === 'efectivo' ? Number(pagaCon) || totalVenta : totalVenta;
        const vuelto = metodoPrincipal === 'efectivo' ? Math.max(0, recibido - totalVenta) : 0;
        pagos.push({
          metodo_pago: metodoPrincipal,
          monto: totalVenta,
          monto_recibido: recibido,
          vuelto_entregado: vuelto,
        });
      }
    }

    const vuelto = estado === 'completada' ? pagos.reduce((acc, p) => acc + Number(p.vuelto_entregado || 0), 0) : 0;
    const enviados = carrito;

    setProcesandoVenta(true);
    try {
      // Con clave de idempotencia el cobro se reintenta solo si el servidor no respondió,
      // sin riesgo de registrar la venta dos veces.
      const res = await postConReintento<RespuestaVenta>('/ventas', {
        idempotency_key: estado === 'completada' ? (idempotencyKey || generarClaveIdempotencia('venta')) : generarClaveIdempotencia('espera'),
        venta_en_espera_id: ventaEnEsperaActiva,
        turno_id: turno.id,
        // El cliente solo se asocia si hay crédito (o al guardar en espera); así una venta
        // en efectivo no queda a nombre del cliente elegido antes en la pestaña Crédito.
        cliente_id: clienteId && (estado === 'en_espera' || montoACredito > 0) ? Number(clienteId) : null,
        estado,
        items: enviados.map((i) => ({
          producto_id: i.producto_id,
          descripcion_producto: i.descripcion_producto,
          cantidad: i.cantidad,
          precio_unitario: i.precio_unitario,
        })),
        pagos: estado === 'completada' ? pagos : undefined,
      });

      quitarDelCarritoLoEnviado(enviados);
      aplicarStockActualizado(res.data.productos_actualizados);
      actualizarSaldoCliente(res.data.cliente_actualizado);
      setIdempotencyKey('');
      setVentaEnEsperaId(null);
      setClienteId('');
      setModalCobro(false);

      const ventaRegistrada = res.data;
      const imprimirAhora = estado === 'completada' && imprimirAlCobrar;
      if (estado === 'completada' && conSonido) sonidos.cobrado();
      if (imprimirAhora) imprimirTicket(ventaRegistrada, configuracion);

      setMensaje({
        tipo: 'success',
        texto:
          estado === 'completada'
            ? `Venta #${numeroTicket(ventaRegistrada)} registrada.${
                vuelto > 0 ? ` Vuelto a entregar: ₡${vuelto.toLocaleString('es-CR')}` : ''
              }`
            : `Ticket #${numeroTicket(ventaRegistrada)} guardado en espera (F6).`,
        accion:
          estado === 'completada' && !imprimirAhora
            ? {
                etiqueta: (
                  <>
                    <i className="bi bi-printer me-1" />Imprimir tiquete
                  </>
                ),
                alHacerClic: () => imprimirTicket(ventaRegistrada, configuracion),
              }
            : undefined,
      });
      inputScanRef.current?.focus();
    } catch (err) {
      // El ticket en espera ya no existe (p. ej. se anuló al cerrar el turno): se cobra como venta nueva
      if ((err as { response?: { data?: { errors?: Record<string, unknown> } } })?.response?.data?.errors?.venta_en_espera_id) {
        setVentaEnEsperaId(null);
      }
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'Error al procesar la venta.') });
    } finally {
      setProcesandoVenta(false);
    }
  };

  const abrirTicketsEspera = async () => {
    if (!turno || cargandoLista) return;
    setCargandoLista('espera');
    try {
      const res = await api.get(`/ventas?turno_id=${turno.id}&estado=en_espera`);
      setVentasEnEspera(res.data);
      setModalEspera(true);
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudieron cargar los tickets en espera.') });
    } finally {
      setCargandoLista(null);
    }
  };

  const recuperarTicketEspera = (venta: Venta) => {
    // Recuperar reemplaza el tiquete actual: si tiene artículos, se pregunta antes de perderlos
    const articulosActuales = carrito.reduce((a, i) => a + i.cantidad, 0);
    if (
      articulosActuales > 0 &&
      !window.confirm(
        `La venta actual (${articulosActuales} artículos) se descartará al recuperar el ticket #${numeroTicket(venta)}.\nPara conservarla, póngala en espera primero.\n\n¿Recuperar de todos modos?`
      )
    ) {
      return;
    }
    const omitidos: string[] = [];
    const ajustados: string[] = [];
    const itemsRecuperados: ItemCarrito[] = (venta.detalles || []).flatMap((d, idx): ItemCarrito[] => {
      const cantOriginal = Math.max(1, Number(d.cantidad) || 1);

      if (d.producto_id !== null) {
        const prod = productos.find((p) => p.id === d.producto_id);
        // Producto eliminado o desactivado: nunca degradarlo a Artículo Común
        if (!prod) {
          omitidos.push(`${d.descripcion_producto} (eliminado)`);
          return [];
        }
        const stockDisponible = Math.max(0, Number(prod.stock_actual || 0));
        let cant = cantOriginal;
        if (prod.controlar_stock) {
          if (stockDisponible <= 0) {
            omitidos.push(`${prod.nombre} (agotado)`);
            return [];
          }
          if (cant > stockDisponible) {
            ajustados.push(`${prod.nombre} (${cant} → ${stockDisponible})`);
            cant = stockDisponible;
          }
        }
        // Precio vigente: al cobrar, el servidor usa el del catálogo y el total debe coincidir
        const precio = Number(prod.precio_venta);
        return [{
          uid: `esp-${venta.id}-${idx}-${Date.now()}`,
          producto_id: prod.id,
          codigo_barras: prod.codigo_barras,
          descripcion_producto: prod.nombre,
          precio_unitario: precio,
          cantidad: cant,
          subtotal: Math.round(cant * precio * 100) / 100,
          stock_actual: stockDisponible,
          controlar_stock: prod.controlar_stock,
        }];
      }

      const precio = Number(d.precio_unitario);
      return [{
        uid: `esp-${venta.id}-${idx}-${Date.now()}`,
        producto_id: null,
        codigo_barras: 'COMUN',
        descripcion_producto: d.descripcion_producto,
        precio_unitario: precio,
        cantidad: cantOriginal,
        subtotal: Math.round(cantOriginal * precio * 100) / 100,
        controlar_stock: false,
      }];
    });

    if (itemsRecuperados.length === 0) {
      setModalEspera(false);
      setMensaje({
        tipo: 'warning',
        texto: `No se pudo recuperar el ticket #${numeroTicket(venta)}: ningún producto está disponible (${omitidos.join(', ')}).`,
      });
      return;
    }

    reemplazarCarrito(itemsRecuperados);
    setVentaEnEsperaId(venta.id);
    setClienteId(venta.cliente_id ? String(venta.cliente_id) : '');
    setModalEspera(false);

    if (omitidos.length > 0 || ajustados.length > 0) {
      const partes: string[] = [];
      if (omitidos.length > 0) partes.push(`Omitidos: ${omitidos.join(', ')}.`);
      if (ajustados.length > 0) partes.push(`Cantidad ajustada por existencias: ${ajustados.join(', ')}.`);
      setMensaje({
        tipo: 'warning',
        texto: `Ticket #${numeroTicket(venta)} recuperado con cambios. ${partes.join(' ')}`,
      });
    }
  };

  const guardarMovimientoCaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (procesandoMovCaja || !turno || !usuario || !modalCajaMov) return;
    setErrorMovCaja(null);
    setProcesandoMovCaja(true);
    try {
      await postConReintento(`/turnos/${turno.id}/movimientos`, {
        idempotency_key: claveMovCaja || generarClaveIdempotencia(modalCajaMov),
        tipo: modalCajaMov,
        metodo_pago: 'efectivo',
        monto: Number(movMonto),
        concepto: movConcepto,
      });
      const monto = Number(movMonto);
      setMovMonto('');
      setMovConcepto('');
      setClaveMovCaja('');
      setModalCajaMov(null);
      setMensaje({
        tipo: 'success',
        texto: `${modalCajaMov === 'entrada' ? 'Entrada' : 'Salida'} de ₡${monto.toLocaleString('es-CR')} registrada en gaveta.`,
      });
    } catch (err) {
      setErrorMovCaja(mensajeError(err, 'Error al registrar movimiento.'));
    } finally {
      setProcesandoMovCaja(false);
    }
  };

  // Effect Event para el teclado global: lee siempre el estado actual sin volver a
  // registrar el listener en cada dígito que envía el lector de códigos de barras.
  const manejarTecla = useEffectEvent((e: KeyboardEvent) => {
    // Ventana de otro módulo abierta (p. ej. "Cerrar turno y salir"): sus teclas son suyas;
    // si no, Enter le quitaba el foco al efectivo contado en vez de cerrar el turno
    if (!hayModalAbierto && document.querySelector('.modal.d-block')) return;
    if (e.key === 'Escape') {
      if (procesandoVenta || procesandoMovCaja || anulandoId !== null) return;
      if (modalCobro) { setModalCobro(false); return; }
      if (modalComun) { setModalComun(false); return; }
      if (modalCajaMov) { setModalCajaMov(null); return; }
      if (modalEspera) { setModalEspera(false); return; }
      if (modalVentasDia) { setModalVentasDia(false); return; }
    }
    if (e.key === 'F12') {
      e.preventDefault();
      if (carrito.length > 0 && !hayModalAbierto) abrirModalCobro();
      return;
    }
    if (e.key === 'F6' && !hayModalAbierto) {
      e.preventDefault();
      void abrirTicketsEspera();
      return;
    }
    if (e.key === 'F7' && !hayModalAbierto) {
      e.preventDefault();
      abrirMovimientoCaja('entrada');
      return;
    }
    if (e.key === 'F8' && !hayModalAbierto) {
      e.preventDefault();
      abrirMovimientoCaja('salida');
      return;
    }

    if (hayModalAbierto) return;

    const activeEl = document.activeElement as HTMLElement | null;
    const esInputScan = activeEl === inputScanRef.current;
    const esOtroInput =
      activeEl &&
      !esInputScan &&
      (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT');

    if (esOtroInput) {
      if (e.key === 'Enter') {
        activeEl.blur();
        inputScanRef.current?.focus();
      }
      return;
    }

    if (!esInputScan) {
      if (e.key === 'Enter') {
        if (busqueda.trim().length > 0) {
          e.preventDefault();
          procesarTerminoBusqueda(busqueda);
        }
        inputScanRef.current?.focus();
      } else if (e.key === 'Backspace') {
        // Sin preventDefault el navegador borraba otro carácter al pasar el foco al lector
        e.preventDefault();
        inputScanRef.current?.focus();
        setBusqueda((prev) => prev.slice(0, -1));
      } else if (e.key === ' ' && activeEl?.tagName === 'BUTTON') {
        return;
      } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        inputScanRef.current?.focus();
        setBusqueda((prev) => prev + e.key);
      }
    }
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => manejarTecla(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);


  const articulosEnVenta = carrito.reduce((a, b) => a + b.cantidad, 0);

  return (
    <div className="cajapos-ventas" onClick={mantenerFocoEnLector}>
      <AvisoFlotante aviso={mensaje} alCerrar={cerrarMensaje} />

      {/* Funciones de caja: cada una muestra su atajo */}
      <div className="cajapos-ventas-barra" role="toolbar" aria-label="Funciones de caja">
        <button type="button" className="cajapos-funcion" onClick={() => setModalComun(true)}>
          <i className="bi bi-plus-square" aria-hidden="true" />Artículo común
        </button>
        <BotonAccion
          className="cajapos-funcion"
          onClick={() => confirmarVenta('en_espera')}
          disabled={carrito.length === 0}
          cargando={procesandoVenta && !modalCobro}
          textoCargando="Guardando..."
        >
          <i className="bi bi-pause-circle" aria-hidden="true" />Poner en espera
        </BotonAccion>
        <BotonAccion className="cajapos-funcion" onClick={abrirTicketsEspera} cargando={cargandoLista === 'espera'} textoCargando="Recuperar">
          <i className="bi bi-arrow-counterclockwise" aria-hidden="true" />Recuperar<kbd>F6</kbd>
        </BotonAccion>
        <button type="button" className="cajapos-funcion" onClick={() => abrirMovimientoCaja('entrada')}>
          <i className="bi bi-box-arrow-in-down" aria-hidden="true" />Entrada<kbd>F7</kbd>
        </button>
        <button type="button" className="cajapos-funcion" onClick={() => abrirMovimientoCaja('salida')}>
          <i className="bi bi-box-arrow-up" aria-hidden="true" />Salida<kbd>F8</kbd>
        </button>
        <BotonAccion className="cajapos-funcion" onClick={abrirVentasDelDia} cargando={cargandoLista === 'ventas_dia'} textoCargando="Cargando...">
          <i className="bi bi-receipt" aria-hidden="true" />Ventas del día
        </BotonAccion>
        {turno && (
          <div className="cajapos-ventas-turno">
            <strong>Turno {numeroTurno(turno)}</strong>
            <span>abierto a las {new Date(turno.fecha_apertura).toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
        )}
      </div>

      <div className="cajapos-ventas-cuerpo">
        <section className="cajapos-ventas-centro" aria-label="Venta en curso">
          <div className="position-relative">
            <form onSubmit={handleScanSubmit} className="cajapos-buscador">
              <i className="bi bi-upc-scan" aria-hidden="true" />
              <input
                ref={inputScanRef}
                type="text"
                placeholder="Escanee o escriba el nombre del producto"
                aria-label="Código o nombre del producto"
                value={busqueda}
                onChange={(e) => {
                  setBusqueda(e.target.value);
                  setIndiceSugerencia(-1);
                }}
                onKeyDown={navegarSugerencias}
                autoComplete="off"
                // Sin autoFocus: le robaba el foco a la pantalla de ingreso (lo escrito iba al buscador
                // oculto). Se enfoca por código solo cuando no hay ventanas abiertas.
              />
              <button type="submit" className="cajapos-buscador-enter" title="Agregar producto">
                <kbd>Enter</kbd>
              </button>
            </form>

            {sugerenciasBusqueda.length > 0 && (
              <div className="list-group position-absolute w-100 shadow z-3 mt-1">
                {sugerenciasBusqueda.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`list-group-item list-group-item-action d-flex justify-content-between align-items-center${
                      idx === indiceSugerencia ? ' active' : ''
                    }`}
                    onMouseEnter={() => setIndiceSugerencia(idx)}
                    onClick={() => {
                      agregarProducto(p, 1);
                      setBusqueda('');
                      setIndiceSugerencia(-1);
                      inputScanRef.current?.focus();
                    }}
                  >
                    <div>
                      <strong>{p.nombre}</strong>
                      <span className="small ms-2 opacity-75">Código {p.codigo_barras}</span>
                    </div>
                    <span className="fw-bold num">₡{Number(p.precio_venta).toLocaleString('es-CR')}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="cajapos-tiquete">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-dark">
                <tr>
                  <th>Producto</th>
                  <th className="text-center" style={{ width: '150px' }}>Cantidad</th>
                  <th className="text-end">Precio</th>
                  <th className="text-end">Importe</th>
                  <th style={{ width: '56px' }} />
                </tr>
              </thead>
              <tbody>
                {carrito.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center text-muted py-5">
                      <div className="fs-5">Escanee un producto, búsquelo por nombre o toque un botón rápido.</div>
                    </td>
                  </tr>
                ) : (
                  carrito.map((item) => (
                    <tr key={item.uid}>
                      <td>
                        <div className="fw-bold fs-6">{item.descripcion_producto}</div>
                        <div className="cajapos-linea-detalle">
                          <span>Código {item.codigo_barras}</span>
                          <span>{item.controlar_stock ? `Quedan ${item.stock_actual}` : 'Existencia ilimitada'}</span>
                        </div>
                      </td>
                      <td className="text-center">
                        <div className="input-group input-group-sm justify-content-center cajapos-cantidad">
                          <button
                            className="btn btn-outline-secondary fw-bold px-2"
                            aria-label={`Quitar uno de ${item.descripcion_producto}`}
                            onClick={() => {
                              cambiarCantidadCarrito(item.uid, item.cantidad - 1);
                              inputScanRef.current?.focus();
                            }}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={item.controlar_stock ? item.stock_actual : undefined}
                            className="form-control text-center fw-bold"
                            style={{ maxWidth: '60px' }}
                            aria-label={`Cantidad de ${item.descripcion_producto}`}
                            value={item.cantidad}
                            onKeyDown={(e) => {
                              if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
                            }}
                            onChange={(e) => {
                              // Campo vacío mientras se escribe otra cantidad: no se borra la línea
                              if (e.target.value === '') return;
                              const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                              const err = cambiarCantidadCarrito(item.uid, val);
                              if (err) setMensaje({ tipo: 'warning', texto: err });
                            }}
                          />
                          <button
                            className="btn btn-outline-secondary fw-bold px-2"
                            aria-label={`Agregar uno de ${item.descripcion_producto}`}
                            onClick={() => {
                              const err = cambiarCantidadCarrito(item.uid, item.cantidad + 1);
                              if (err) setMensaje({ tipo: 'warning', texto: err });
                              inputScanRef.current?.focus();
                            }}
                          >
                            +
                          </button>
                        </div>
                      </td>
                      <td className="text-end">₡{item.precio_unitario.toLocaleString('es-CR')}</td>
                      <td className="text-end fw-bold fs-6">₡{item.subtotal.toLocaleString('es-CR')}</td>
                      <td className="text-end">
                        <button
                          className="cajapos-quitar"
                          aria-label={`Quitar ${item.descripcion_producto} del tiquete`}
                          onClick={() => {
                            eliminarDelCarrito(item.uid);
                            inputScanRef.current?.focus();
                          }}
                        >
                          <i className="bi bi-x-lg" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="cajapos-atajos">
            <span><kbd>3*</kbd> cantidad antes del código</span>
            <span><kbd>↑</kbd> <kbd>↓</kbd> elegir producto</span>
            <span><kbd>Esc</kbd> cerrar ventana</span>
            {carrito.length > 0 && (
              <button
                type="button"
                className="btn btn-sm btn-outline-danger ms-auto"
                onClick={() => {
                  limpiarCarrito();
                  setVentaEnEsperaId(null);
                  setClienteId('');
                  inputScanRef.current?.focus();
                }}
              >
                <i className="bi bi-trash me-1" />Vaciar tiquete
              </button>
            )}
          </div>
        </section>

        <aside className="cajapos-ventas-caja" aria-label="Botones rápidos y cobro">
          {mostrarRapidos && (
            <>
              <h2 className="cajapos-rapidos-titulo">Botones rápidos</h2>
              {botonesRapidos.length > 0 ? (
                <div className="cajapos-rapidos">
                  {botonesRapidos.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="btn-producto-rapido"
                      onClick={(e) => {
                        inputScanRef.current?.focus();
                        // Un mouse gastado o un doble clic mandan 2 clics seguidos: el repetido en < 250 ms no suma
                        const previo = ultimoToqueRapido.current;
                        if (previo.id === p.id && e.timeStamp - previo.t < 250) return;
                        ultimoToqueRapido.current = { id: p.id, t: e.timeStamp };
                        agregarProducto(p, 1);
                      }}
                    >
                      <span className="lh-sm">{p.nombre}</span>
                      <span className="cajapos-precio-rapido num">₡{Number(p.precio_venta).toLocaleString('es-CR')}</span>
                      {p.controlar_stock && Number(p.stock_actual) <= 5 && (
                        <span className={`badge ${Number(p.stock_actual) <= 0 ? 'bg-danger' : 'bg-warning text-dark'}`}>
                          {Number(p.stock_actual) <= 0 ? 'Agotado' : `Quedan ${p.stock_actual}`}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="small text-muted mb-0">Marque productos como botón rápido en Productos (F3) para tenerlos a un toque.</p>
              )}
            </>
          )}

          <div className="cajapos-total">
            <div className="d-flex justify-content-between align-items-baseline">
              <span>Total a cobrar</span>
              <span className="small">{articulosEnVenta} {articulosEnVenta === 1 ? 'artículo' : 'artículos'}</span>
            </div>
            <div className="cajapos-total-monto num">₡{totalVenta.toLocaleString('es-CR', { minimumFractionDigits: 2 })}</div>
          </div>
          <button type="button" className="btn btn-primary cajapos-cobrar" disabled={carrito.length === 0} onClick={abrirModalCobro}>
            Cobrar<kbd>F12</kbd>
          </button>
        </aside>
      </div>

      {/* Modal Ventas del Día (Ver tickets y eliminar/anular) */}
      {modalVentasDia && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-xl modal-dialog-centered modal-dialog-scrollable">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title fw-bold">
                  <i className="bi bi-receipt me-1" />Ventas del Día —{' '}
                  {new Date().toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'short' })} ({ventasDia.length} tickets)
                </h5>
                <button type="button" className="btn-close" aria-label="Cerrar" onClick={() => setModalVentasDia(false)} />
              </div>
              <div className="px-3 py-2 border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2 bg-body-tertiary">
                <div className="btn-group btn-group-sm" role="group" aria-label="Filtrar tickets">
                  {(
                    [
                      ['todas', 'Todas'],
                      ['completada', 'Completadas'],
                      ['anulada', 'Anuladas'],
                      ['en_espera', 'En espera'],
                    ] as const
                  ).map(([valor, etiqueta]) => (
                    <button
                      key={valor}
                      type="button"
                      className={`btn fw-semibold ${filtroVentasDia === valor ? 'btn-primary' : 'btn-outline-primary'}`}
                      onClick={() => setFiltroVentasDia(valor)}
                    >
                      {etiqueta} ({valor === 'todas' ? ventasDia.length : ventasDia.filter((v) => v.estado === valor).length})
                    </button>
                  ))}
                </div>
                <div className="d-flex flex-wrap gap-2 small">
                  {Object.entries(totalesPorMetodo).map(([metodo, total]) => (
                    <span key={metodo} className="badge text-bg-light border fw-semibold text-uppercase">
                      {metodo}: ₡{total.toLocaleString('es-CR')}
                    </span>
                  ))}
                </div>
              </div>
              <div className="modal-body p-0">
                <table className="table table-hover align-middle mb-0">
                  <thead className="table-dark">
                    <tr>
                      <th>Ticket #</th>
                      <th>Hora</th>
                      <th>Cajero</th>
                      <th>Cliente</th>
                      <th>Artículos</th>
                      <th>Método de Pago</th>
                      <th>Estado</th>
                      <th className="text-end">Total</th>
                      <th className="text-end">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ventasDiaFiltradas.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="text-center text-muted py-4">
                          {ventasDia.length === 0 ? 'Aún no hay ventas registradas el día de hoy.' : 'No hay tickets con este filtro.'}
                        </td>
                      </tr>
                    ) : (
                      ventasDiaFiltradas.map((v) => (
                        <tr key={v.id} className={v.estado === 'anulada' ? 'table-danger' : ''}>
                          <td className="fw-bold">#{numeroTicket(v)}</td>
                          <td className="small">{new Date(v.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                          <td className="small">{v.usuario?.nombre || '—'}</td>
                          <td>{v.cliente?.nombre || 'Contado'}</td>
                          <td className="small">
                            {(v.detalles || []).map((d) => `${d.cantidad}x ${d.descripcion_producto}`).join(', ')}
                            {v.motivo_anulacion && (
                              <div className="text-danger fw-bold">Motivo: {v.motivo_anulacion}</div>
                            )}
                          </td>
                          <td>
                            {v.pagos && v.pagos.length > 0 ? (
                              <div className="d-flex flex-wrap gap-1">
                                {v.pagos.map((p, i) => (
                                  <span key={i} className="badge bg-secondary text-uppercase">
                                    {p.metodo_pago}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="badge bg-warning text-dark">EN ESPERA</span>
                            )}
                          </td>
                          <td>
                            <span
                              className={`badge ${
                                v.estado === 'completada'
                                  ? 'bg-success'
                                  : v.estado === 'anulada'
                                  ? 'bg-danger'
                                  : 'bg-warning text-dark'
                              }`}
                            >
                              {v.estado.toUpperCase()}
                            </span>
                          </td>
                          <td className="text-end fw-bold">₡{Number(v.total).toLocaleString('es-CR')}</td>
                          <td className="text-end text-nowrap">
                            {v.estado === 'completada' && (
                              <button
                                className="btn btn-sm btn-outline-secondary fw-bold me-1"
                                title="Reimprimir tiquete"
                                onClick={() => imprimirTicket(v, configuracion, true)}
                              >
                                <i className="bi bi-printer" />
                              </button>
                            )}
                            {/* Solo se anulan tickets del turno abierto (el servidor lo exige) */}
                            {v.estado !== 'anulada' && v.turno_id === turno?.id && (
                              <BotonAccion
                                className="btn btn-sm btn-outline-danger fw-bold"
                                disabled={anulandoId !== null && anulandoId !== v.id}
                                cargando={anulandoId === v.id}
                                textoCargando="Anulando..."
                                onClick={() => eliminarTicketDelDia(v.id, numeroTicket(v))}
                              >
                                <i className="bi bi-trash me-1" />Eliminar
                              </BotonAccion>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="modal-footer justify-content-between">
                <span className="fw-bold text-primary">
                  Total Cobrado Hoy: ₡
                  {ventasDia
                    .filter((v) => v.estado === 'completada')
                    .reduce((acc, v) => acc + Number(v.total), 0)
                    .toLocaleString('es-CR')}
                </span>
                <button className="btn btn-secondary fw-bold" disabled={anulandoId !== null} onClick={() => setModalVentasDia(false)}>
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal F12 Cobrar */}
      {modalCobro && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered cajapos-modal-cobro">
            <form
              className="modal-content cajapos-modal"
              onSubmit={(e) => {
                e.preventDefault();
                confirmarVenta('completada');
              }}
            >
              <div className="cajapos-modal-cab">
                <h2>Cobrar</h2>
                <button type="button" className="cajapos-modal-cerrar" disabled={procesandoVenta} onClick={() => setModalCobro(false)} aria-label="Cancelar cobro">
                  <kbd>Esc</kbd>
                </button>
              </div>
              <div className="cajapos-cobro">
                <div className="cajapos-metodos" role="radiogroup" aria-label="Forma de pago">
                  {(
                    [
                      ['efectivo', 'bi-cash-stack', 'Efectivo'],
                      ['sinpe', 'bi-phone', 'SINPE Móvil'],
                      ['tarjeta', 'bi-credit-card', 'Tarjeta'],
                      ['credito', 'bi-journal-text', 'Crédito (fiado)'],
                      ['mixto', 'bi-shuffle', 'Mixto'],
                    ] as const
                  ).map(([m, icono, etiqueta]) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={metodoPrincipal === m}
                      className={`cajapos-metodo${metodoPrincipal === m ? ' is-activo' : ''}`}
                      onClick={() => setMetodoPrincipal(m)}
                    >
                      <i className={`bi ${icono}`} aria-hidden="true" />
                      {etiqueta}
                    </button>
                  ))}
                </div>

                <div className="cajapos-cobro-detalle">
                <div className="cajapos-cuadre mb-0">
                  <div className="cajapos-cuadre-caja">
                    <span>Total a cobrar</span>
                    <b className="num">₡{totalVenta.toLocaleString('es-CR')}</b>
                  </div>
                  {metodoPrincipal === 'efectivo' && (
                    <div className="cajapos-cuadre-caja cajapos-vuelto">
                      <span>Vuelto</span>
                      <b className="num">₡{Math.max(0, (Number(pagaCon) || 0) - totalVenta).toLocaleString('es-CR')}</b>
                    </div>
                  )}
                </div>

                {(metodoPrincipal === 'credito' || metodoPrincipal === 'mixto') && (
                  <div className="mb-3">
                    <label className="form-label fw-bold">Seleccionar Cliente (Requerido para Crédito / Fiado)</label>
                    <select
                      className="form-select form-select-lg"
                      value={clienteId}
                      onChange={(e) => setClienteId(e.target.value)}
                    >
                      <option value="">-- Seleccione un cliente --</option>
                      {clientes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nombre} (Deuda actual: ₡{Number(c.saldo_deudor).toLocaleString('es-CR')})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {(metodoPrincipal === 'sinpe' || metodoPrincipal === 'mixto') && configuracion['sinpe_telefono_receptor'] && (
                  <div className="cajapos-sinpe-info mb-3">
                    <i className="bi bi-phone-fill fs-3" />
                    <div>
                      <div className="small fw-bold text-uppercase">SINPE Móvil del negocio</div>
                      <div className="fs-4 fw-bolder">{configuracion['sinpe_telefono_receptor']}</div>
                    </div>
                  </div>
                )}

                {metodoPrincipal === 'efectivo' && (
                  <div>
                    <label className="form-label fw-bold" htmlFor="paga-con">Paga con</label>
                    <div className="cajapos-campo is-grande mb-2">
                      <span aria-hidden="true">₡</span>
                      <input
                        id="paga-con"
                        type="number"
                        min="0"
                        step="any"
                        className="num"
                        value={pagaCon}
                        onKeyDown={(e) => {
                          if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
                        }}
                        onChange={(e) => setPagaCon(e.target.value)}
                        // El monto sugerido queda seleccionado: lo que se escriba lo reemplaza
                        onFocus={(e) => e.target.select()}
                        autoFocus
                      />
                    </div>
                    <div className="cajapos-chips">
                      <button type="button" onClick={() => setPagaCon(String(totalVenta))}>
                        Pago exacto
                      </button>
                      {[1000, 2000, 5000, 10000, 20000].map((billete) => (
                        <button key={billete} type="button" onClick={() => setPagaCon(String(billete))}>
                          ₡{billete.toLocaleString('es-CR')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {metodoPrincipal === 'mixto' && (
                  <div className="row g-2">
                    <div className="col-6">
                      <label className="form-label fw-semibold">Monto en Efectivo (₡)</label>
                      <input type="number" min="0" step="any" className="form-control" value={montoEfectivoMixto} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onChange={(e) => setMontoEfectivoMixto(e.target.value)} />
                    </div>
                    <div className="col-6">
                      <label className="form-label fw-semibold">Monto en SINPE Móvil (₡)</label>
                      <input type="number" min="0" step="any" className="form-control" value={montoSinpeMixto} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onChange={(e) => setMontoSinpeMixto(e.target.value)} />
                    </div>
                    <div className="col-6">
                      <label className="form-label fw-semibold">Monto en Tarjeta (₡)</label>
                      <input type="number" min="0" step="any" className="form-control" value={montoTarjetaMixto} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onChange={(e) => setMontoTarjetaMixto(e.target.value)} />
                    </div>
                    <div className="col-6">
                      <label className="form-label fw-semibold">Monto a Crédito / Fiado (₡)</label>
                      <input type="number" min="0" step="any" className="form-control" value={montoCreditoMixto} onKeyDown={(e) => { if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault(); }} onChange={(e) => setMontoCreditoMixto(e.target.value)} />
                    </div>
                  </div>
                )}
                {excedeLimiteCredito && (
                  <div className="alert alert-warning py-2 mt-3 mb-0 small fw-bold">
                    <i className="bi bi-exclamation-triangle-fill me-1" />
                    Con esta venta {clienteCredito?.nombre} quedaría debiendo ₡{deudaResultante.toLocaleString('es-CR')}, más que el
                    límite sugerido de ₡{limiteCredito.toLocaleString('es-CR')}.
                  </div>
                )}
                {faltaClienteCredito && (
                  <div className="alert alert-warning py-2 mt-3 mb-0 small fw-bold">
                    <i className="bi bi-exclamation-triangle-fill me-1" />Debe seleccionar un cliente para registrar una venta a crédito.
                  </div>
                )}
                {!mixtoCuadra && (
                  <div className="alert alert-warning py-2 mt-3 mb-0 small fw-bold">
                    <i className="bi bi-exclamation-triangle-fill me-1" />La suma del pago mixto (₡{sumaMixto.toLocaleString('es-CR')}) debe coincidir con el total (₡{totalVenta.toLocaleString('es-CR')}). Diferencia: ₡{(totalVenta - sumaMixto).toLocaleString('es-CR')}.
                  </div>
                )}
                {!efectivoSuficiente && (
                  <div className="alert alert-warning py-2 mt-3 mb-0 small fw-bold">
                    <i className="bi bi-exclamation-triangle-fill me-1" />El monto recibido en efectivo es menor al total a cobrar.
                  </div>
                )}
                </div>
              </div>
              <div className="cajapos-modal-pie">
                <div className="form-check form-switch me-auto">
                  <input
                    id="imprimir-al-cobrar"
                    className="form-check-input"
                    type="checkbox"
                    checked={imprimirAlCobrar}
                    onChange={(e) => setImprimirAlCobrar(e.target.checked)}
                  />
                  <label className="form-check-label fw-semibold" htmlFor="imprimir-al-cobrar">
                    <i className="bi bi-printer me-1" />Imprimir tiquete
                  </label>
                </div>
                <button type="button" className="btn btn-outline-secondary" disabled={procesandoVenta} onClick={() => setModalCobro(false)}>
                  Cancelar <kbd className="ms-1">Esc</kbd>
                </button>
                <BotonAccion
                  type="submit"
                  className="btn btn-primary cajapos-btn-grande"
                  disabled={!cobroValido}
                  cargando={procesandoVenta}
                  textoCargando="Registrando venta..."
                  textoLento="El servidor está ocupado, reintentando..."
                >
                  Confirmar cobro<kbd>Enter</kbd>
                </BotonAccion>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Artículo Común */}
      {modalComun && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form
              className="modal-content"
              onSubmit={(e) => {
                e.preventDefault();
                agregarArticuloComun(comunDesc, Number(comunPrecio), Number(comunCant));
                setComunPrecio('');
                setComunCant('1');
                setModalComun(false);
              }}
            >
              <div className="modal-header">
                <h5 className="modal-title fw-bold">Agregar Artículo Común (Sin Código)</h5>
                <button type="button" className="btn-close" onClick={() => setModalComun(false)} />
              </div>
              <div className="modal-body">
                <div className="mb-2">
                  <label className="form-label">Descripción</label>
                  <input className="form-control" value={comunDesc} onChange={(e) => setComunDesc(e.target.value)} required />
                </div>
                <div className="mb-2">
                  <label className="form-label">Precio Unitario (₡)</label>
                  <input type="number" min="1" step="any" className="form-control" value={comunPrecio} onChange={(e) => setComunPrecio(e.target.value)} autoFocus required />
                </div>
                <div className="mb-2">
                  <label className="form-label">Cantidad</label>
                  <input type="number" min="1" className="form-control" value={comunCant} onChange={(e) => setComunCant(e.target.value)} required />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline-secondary" onClick={() => setModalComun(false)}>
                  Cancelar <kbd className="ms-1">Esc</kbd>
                </button>
                <button type="submit" className="btn btn-primary fw-bold">
                  Agregar al tiquete <kbd className="ms-1">Enter</kbd>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal F7 Entrada / F8 Salida */}
      {modalCajaMov && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form className="modal-content" onSubmit={guardarMovimientoCaja}>
              <div className="modal-header">
                <h5 className="modal-title fw-bold">
                  {modalCajaMov === 'entrada' ? 'Entrada de efectivo' : 'Salida de efectivo'}
                </h5>
                <button type="button" className="btn-close" disabled={procesandoMovCaja} onClick={() => setModalCajaMov(null)} />
              </div>
              <div className="modal-body">
                {errorMovCaja && <div className="alert alert-danger fw-semibold">{errorMovCaja}</div>}
                {modalCajaMov === 'salida' && (
                  <div className="d-flex justify-content-between align-items-center p-2 px-3 mb-3 rounded bg-body-secondary small">
                    <span className="fw-semibold">Efectivo disponible en gaveta:</span>
                    <strong className="fs-6">
                      {efectivoDisponible === null
                        ? 'Consultando...'
                        : `₡${efectivoDisponible.toLocaleString('es-CR', { minimumFractionDigits: 2 })}`}
                    </strong>
                  </div>
                )}
                <div className="mb-3">
                  <label className="form-label fw-semibold">Monto en Efectivo (₡)</label>
                  <input type="number" min="1" step="any" className="form-control form-control-lg" value={movMonto} onChange={(e) => setMovMonto(e.target.value)} autoFocus required />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Concepto / Motivo</label>
                  <input type="text" className="form-control" placeholder="Ej: Pago a proveedor / Ingreso de monedas" value={movConcepto} onChange={(e) => setMovConcepto(e.target.value)} required />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline-secondary" disabled={procesandoMovCaja} onClick={() => setModalCajaMov(null)}>
                  Cancelar <kbd className="ms-1">Esc</kbd>
                </button>
                <BotonAccion
                  type="submit"
                  className="btn btn-primary fw-bold"
                  cargando={procesandoMovCaja}
                  textoCargando="Guardando movimiento..."
                  textoLento="El servidor está ocupado, reintentando..."
                >
                  {modalCajaMov === 'entrada' ? 'Guardar entrada' : 'Guardar salida'} <kbd className="ms-1">Enter</kbd>
                </BotonAccion>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal F6 Tickets en Espera */}
      {modalEspera && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <div className="modal-content">
              <div className="modal-header">
                <h5 className="modal-title fw-bold">Tickets en Espera (F6)</h5>
                <button type="button" className="btn-close" onClick={() => setModalEspera(false)} />
              </div>
              <div className="modal-body">
                {ventasEnEspera.length === 0 ? (
                  <p className="text-muted text-center my-3">No hay tickets en espera actualmente.</p>
                ) : (
                  <div className="list-group">
                    {ventasEnEspera.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className="list-group-item list-group-item-action d-flex justify-content-between align-items-center"
                        onClick={() => recuperarTicketEspera(v)}
                      >
                        <div>
                          <strong>Ticket #{numeroTicket(v)}</strong> ({(v.detalles || []).length} líneas)
                        </div>
                        <span className="fw-bold text-primary">₡{Number(v.total).toLocaleString('es-CR')}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

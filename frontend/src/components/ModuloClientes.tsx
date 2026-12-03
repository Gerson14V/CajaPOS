import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { usePos } from '../context/PosContext';
import { api, generarClaveIdempotencia, mensajeError, postConReintento } from '../api/client';
import { Cliente, MovimientoCaja, Venta } from '../types/models';
import { BotonAccion } from './BotonAccion';
import { numeroTicket } from '../utils/ticket';
import { fechaLocalISO } from '../utils/fechaLocal';

const colones = (n: number | string) => `₡${Number(n).toLocaleString('es-CR')}`;
const fechaCorta = (fecha: string) => {
  const dia = fechaLocalISO(new Date(fecha));
  const hoy = fechaLocalISO();
  const ayer = fechaLocalISO(new Date(Date.now() - 86400000));
  return dia === hoy ? 'hoy' : dia === ayer ? 'ayer' : new Date(fecha).toLocaleDateString('es-CR', { day: 'numeric', month: 'short' });
};
const NOMBRE_MOVIMIENTO = { fiado: 'fiado', abono: 'abono', prestamo: 'préstamo' } as const;

export const ModuloClientes: React.FC = () => {
  const { clientes, usuario, turno, recargarCatalogos, configuracion } = usePos();
  const [filtro, setFiltro] = useState<'todos' | 'deuda' | 'limite'>('todos');
  const [busqueda, setBusqueda] = useState('');
  const [efectivoDisponibleCaja, setEfectivoDisponibleCaja] = useState<number>(0);

  const [clienteSeleccionado, setClienteSeleccionado] = useState<Cliente | null>(null);
  const [detalleCuenta, setDetalleCuenta] = useState<{ ventas_fiadas: Venta[]; prestamos_y_abonos: MovimientoCaja[] } | null>(null);
  const [cargandoCuenta, setCargandoCuenta] = useState(false);
  const consultaCuentaRef = useRef(0);

  const [modalCliente, setModalCliente] = useState(false);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [notas, setNotas] = useState('');

  const [modalOperacion, setModalOperacion] = useState<'abono_cliente' | 'prestamo_cliente' | null>(null);
  const [montoOp, setMontoOp] = useState('');
  const [metodoOp, setMetodoOp] = useState<'efectivo' | 'sinpe' | 'tarjeta'>('efectivo');
  const [conceptoOp, setConceptoOp] = useState('');
  const [alerta, setAlerta] = useState<{ tipo: 'success' | 'danger'; texto: string } | null>(null);
  const [errorModal, setErrorModal] = useState<string | null>(null);
  const [errorModalCliente, setErrorModalCliente] = useState<string | null>(null);
  const [guardandoCliente, setGuardandoCliente] = useState(false);
  const [procesandoOp, setProcesandoOp] = useState(false);
  const [claveOperacion, setClaveOperacion] = useState('');

  useEffect(() => {
    if (!modalCliente && !modalOperacion) return;
    const alPresionar = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (modalOperacion && !procesandoOp) setModalOperacion(null);
      else if (modalCliente && !guardandoCliente) setModalCliente(false);
    };
    window.addEventListener('keydown', alPresionar);
    return () => window.removeEventListener('keydown', alPresionar);
  }, [modalCliente, modalOperacion, guardandoCliente, procesandoOp]);

  const cargarEfectivoCaja = useCallback(async () => {
    if (!turno) return;
    try {
      const res = await api.get(`/turnos/${turno.id}/efectivo`);
      setEfectivoDisponibleCaja(Number(res.data.efectivo_disponible || 0));
    } catch (e) {
      console.error(e);
    }
  }, [turno]);

  useEffect(() => {
    if (!turno?.id) return;
    let cancelado = false;
    api
      .get(`/turnos/${turno.id}/efectivo`)
      .then((res) => {
        if (!cancelado) setEfectivoDisponibleCaja(Number(res.data.efectivo_disponible || 0));
      })
      .catch(() => {});
    return () => {
      cancelado = true;
    };
  }, [turno?.id]);

  // Límite de crédito general (Configuración > Formas de pago); 0 o vacío = sin límite
  const limiteCredito = Number(configuracion['limite_credito_default'] || 0);

  const clientesFiltrados = useMemo(() => {
    const q = busqueda.toLowerCase();
    return clientes.filter((c) => {
      const deuda = Number(c.saldo_deudor);
      if (filtro === 'deuda' && deuda <= 0) return false;
      if (filtro === 'limite' && (limiteCredito <= 0 || deuda <= limiteCredito)) return false;
      return c.nombre.toLowerCase().includes(q) || (c.telefono ?? '').includes(q);
    });
  }, [clientes, filtro, busqueda, limiteCredito]);

  const totalDeudaGeneral = useMemo(
    () => clientes.reduce((acc, c) => acc + Number(c.saldo_deudor), 0),
    [clientes]
  );

  const verEstadoCuenta = async (cliente: Cliente) => {
    const idConsulta = ++consultaCuentaRef.current;
    setClienteSeleccionado(cliente);
    setDetalleCuenta(null);
    setCargandoCuenta(true);
    try {
      const res = await api.get(`/clientes/${cliente.id}/estado-cuenta`);
      if (idConsulta !== consultaCuentaRef.current) return;
      setDetalleCuenta(res.data.cliente ? res.data : null);
      if (res.data.cliente) setClienteSeleccionado(res.data.cliente);
    } catch {
      if (idConsulta === consultaCuentaRef.current) {
        setAlerta({ tipo: 'danger', texto: 'No se pudo cargar el estado de cuenta del cliente.' });
      }
    } finally {
      if (idConsulta === consultaCuentaRef.current) {
        setCargandoCuenta(false);
      }
    }
  };

  const eliminarCliente = async (cliente: Cliente, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    if (Number(cliente.saldo_deudor) > 0) {
      setAlerta({
        tipo: 'danger',
        texto: `No se puede eliminar a "${cliente.nombre}" porque tiene una deuda pendiente de ₡${Number(
          cliente.saldo_deudor
        ).toLocaleString('es-CR')}. Debe saldar su cuenta primero.`,
      });
      return;
    }

    if (!window.confirm(`¿Está seguro de eliminar al cliente "${cliente.nombre}"?`)) return;

    try {
      await api.delete(`/clientes/${cliente.id}`);
      if (clienteSeleccionado?.id === cliente.id) {
        setClienteSeleccionado(null);
        setDetalleCuenta(null);
      }
      await recargarCatalogos();
      setAlerta({ tipo: 'success', texto: `Cliente "${cliente.nombre}" eliminado correctamente.` });
    } catch (err) {
      setAlerta({ tipo: 'danger', texto: mensajeError(err, 'No se pudo eliminar el cliente.') });
    }
  };

  const guardarCliente = async (e: React.FormEvent) => {
    e.preventDefault();
    if (guardandoCliente) return;
    setErrorModalCliente(null);
    setGuardandoCliente(true);
    try {
      await api.post('/clientes', { nombre, telefono, notas });
      setNombre('');
      setTelefono('');
      setNotas('');
      setModalCliente(false);
      await recargarCatalogos();
      setAlerta({ tipo: 'success', texto: 'Cliente registrado correctamente.' });
    } catch (err) {
      setErrorModalCliente(mensajeError(err, 'No se pudo registrar el cliente.'));
    } finally {
      setGuardandoCliente(false);
    }
  };

  const abrirModalOperacion = async (tipo: 'abono_cliente' | 'prestamo_cliente') => {
    setErrorModal(null);
    setMontoOp('');
    setConceptoOp('');
    setMetodoOp('efectivo');
    setClaveOperacion(generarClaveIdempotencia(tipo));
    setModalOperacion(tipo);
    // Se abre al instante; el efectivo disponible se actualiza en segundo plano
    void cargarEfectivoCaja();
  };

  const registrarOperacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (procesandoOp || !clienteSeleccionado || !turno || !usuario || !modalOperacion) return;
    setErrorModal(null);

    const monto = Number(montoOp);
    const deudaCliente = Number(clienteSeleccionado.saldo_deudor);

    if (modalOperacion === 'abono_cliente') {
      if (deudaCliente <= 0) {
        setErrorModal(`${clienteSeleccionado.nombre} no tiene deuda pendiente (Saldo: ₡0).`);
        return;
      }
      if (monto > deudaCliente) {
        setErrorModal(
          `No se puede abonar más plata de la que se debe. Deuda actual: ₡${deudaCliente.toLocaleString('es-CR')} (Intentó abonar: ₡${monto.toLocaleString('es-CR')}).`
        );
        return;
      }
    }

    if (modalOperacion === 'prestamo_cliente' && metodoOp === 'efectivo') {
      if (monto > efectivoDisponibleCaja) {
        setErrorModal(
          `No hay suficiente efectivo en caja para este préstamo. Efectivo disponible actual en gaveta: ₡${efectivoDisponibleCaja.toLocaleString('es-CR')} (Intentó prestar: ₡${monto.toLocaleString('es-CR')}).`
        );
        return;
      }
    }

    setProcesandoOp(true);
    try {
      await postConReintento(`/clientes/${clienteSeleccionado.id}/operacion-credito`, {
        idempotency_key: claveOperacion || generarClaveIdempotencia(modalOperacion),
        turno_id: turno.id,
        tipo: modalOperacion,
        metodo_pago: metodoOp,
        monto,
        concepto: conceptoOp || (modalOperacion === 'abono_cliente' ? 'Abono a deuda' : 'Préstamo de efectivo en caja'),
      });

      setModalOperacion(null);
      setAlerta({ tipo: 'success', texto: 'Operación registrada y saldo actualizado correctamente.' });
      // Refrescar saldos en paralelo sin bloquear la pantalla
      void Promise.all([recargarCatalogos(), verEstadoCuenta(clienteSeleccionado), cargarEfectivoCaja()]);
    } catch (err) {
      setErrorModal(mensajeError(err, 'No se pudo procesar la operación.'));
    } finally {
      setProcesandoOp(false);
    }
  };

  // Fiados, abonos y préstamos en una sola lista, del más reciente al más viejo
  const movimientos = detalleCuenta
    ? [
        ...detalleCuenta.ventas_fiadas.map((v) => ({
          clave: `v${v.id}`,
          fecha: v.created_at,
          titulo: `Fiado, tiquete ${numeroTicket(v)}`,
          detalle: (v.detalles || []).map((d) => `${d.cantidad} ${d.descripcion_producto}`).join(', '),
          monto: (v.pagos || []).filter((p) => p.metodo_pago === 'credito').reduce((a, p) => a + Number(p.monto), 0) || Number(v.total),
          suma: true,
        })),
        ...detalleCuenta.prestamos_y_abonos.map((m) => ({
          clave: `m${m.id}`,
          fecha: m.created_at,
          titulo: m.tipo === 'abono_cliente' ? `Abono en ${m.metodo_pago === 'sinpe' ? 'SINPE' : m.metodo_pago}` : 'Préstamo en efectivo',
          detalle: m.concepto,
          monto: Number(m.monto),
          suma: m.tipo !== 'abono_cliente',
        })),
      ].sort((a, b) => b.fecha.localeCompare(a.fecha))
    : [];

  const deudaSeleccionado = Number(clienteSeleccionado?.saldo_deudor ?? 0);

  return (
    <div className="cajapos-pagina">
      <div className="cajapos-pagina-barra">
        <h1>Clientes</h1>
        <div className="cajapos-campo is-compacto cajapos-pagina-buscar">
          <i className="bi bi-search" aria-hidden="true" />
          <input
            type="text"
            placeholder="Buscar por nombre o teléfono"
            aria-label="Buscar cliente"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
        </div>
        <div className="cajapos-segmento" role="group" aria-label="Filtrar clientes">
          {([
            ['todos', 'Todos'],
            ['deuda', 'Con deuda'],
            ['limite', 'Pasados del límite'],
          ] as const).map(([id, texto]) => (
            <button key={id} type="button" className={filtro === id ? 'is-activo' : ''} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>
              {texto}
            </button>
          ))}
        </div>
        <span className="cajapos-pagina-dato">
          Por cobrar <b className="num">{colones(totalDeudaGeneral)}</b>
        </span>
        <button
          type="button"
          className="btn btn-primary fw-bold ms-auto"
          onClick={() => {
            setErrorModalCliente(null);
            setModalCliente(true);
          }}
        >
          <i className="bi bi-person-plus me-2" />Nuevo cliente
        </button>
      </div>

      <div className="cajapos-pagina-cuerpo">
        <div className="cajapos-pagina-centro">
          {alerta && (
            <div className={`alert alert-${alerta.tipo} alert-dismissible py-2 mb-0`}>
              {alerta.texto}
              <button type="button" className="btn-close py-2" onClick={() => setAlerta(null)} aria-label="Cerrar aviso" />
            </div>
          )}
          <div className="cajapos-lista">
            <table className="table table-hover align-middle mb-0">
              <thead className="table-dark">
                <tr>
                  <th>Cliente</th>
                  <th>Teléfono</th>
                  <th className="text-end">Debe</th>
                  {limiteCredito > 0 && <th>Uso del límite ({colones(limiteCredito)})</th>}
                  <th>Último movimiento</th>
                </tr>
              </thead>
              <tbody>
                {clientesFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center text-muted py-5">
                      {clientes.length === 0 ? 'Registre su primer cliente para poder venderle fiado.' : 'Ningún cliente coincide con la búsqueda.'}
                    </td>
                  </tr>
                ) : (
                  clientesFiltrados.map((c) => {
                    const deuda = Number(c.saldo_deudor);
                    const uso = limiteCredito > 0 ? Math.min(100, (deuda / limiteCredito) * 100) : 0;
                    return (
                      <tr
                        key={c.id}
                        className={`cajapos-fila-elegible${clienteSeleccionado?.id === c.id ? ' is-elegida' : ''}`}
                        tabIndex={0}
                        aria-selected={clienteSeleccionado?.id === c.id}
                        onClick={() => verEstadoCuenta(c)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') verEstadoCuenta(c);
                        }}
                      >
                        <td>
                          <div className="fw-bold">{c.nombre}</div>
                          {c.notas && <div className="cajapos-linea-detalle">{c.notas}</div>}
                        </td>
                        <td>{c.telefono || '—'}</td>
                        <td className="text-end fw-bold">
                          {deuda > 0 ? colones(deuda) : <span className="cajapos-pastilla is-abierta">Al día</span>}
                        </td>
                        {limiteCredito > 0 && (
                          <td>
                            <div className={`cajapos-barrita${deuda > limiteCredito ? ' is-pasada' : ''}`}>
                              <i style={{ width: `${uso}%` }} />
                            </div>
                            {deuda > limiteCredito && <span className="cajapos-pastilla is-peligro mt-1 d-inline-block">Pasó el límite</span>}
                          </td>
                        )}
                        <td className="text-muted">
                          {c.ultimo_movimiento
                            ? `${fechaCorta(c.ultimo_movimiento.fecha)}, ${NOMBRE_MOVIMIENTO[c.ultimo_movimiento.tipo]} ${colones(c.ultimo_movimiento.monto)}`
                            : 'Sin movimientos'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <aside className="cajapos-panel" aria-label="Cuenta del cliente">
          {!clienteSeleccionado ? (
            <p className="text-muted m-auto text-center px-3">
              Elija un cliente para ver su cuenta, registrar un abono o prestarle efectivo.
            </p>
          ) : (
            <>
              <div className="d-flex justify-content-between align-items-start gap-2">
                <div>
                  <h2 className="cajapos-panel-titulo">{clienteSeleccionado.nombre}</h2>
                  {clienteSeleccionado.telefono && <div className="text-muted small">{clienteSeleccionado.telefono}</div>}
                </div>
                <button
                  type="button"
                  className="cajapos-quitar"
                  title="Eliminar cliente"
                  aria-label={`Eliminar a ${clienteSeleccionado.nombre}`}
                  onClick={() => eliminarCliente(clienteSeleccionado)}
                >
                  <i className="bi bi-trash" />
                </button>
              </div>

              <div className="cajapos-saldo">
                <span>Debe en total</span>
                <b className="num">{colones(deudaSeleccionado)}</b>
                {limiteCredito > 0 && (
                  <span>
                    {deudaSeleccionado > limiteCredito
                      ? `Pasó el límite por ${colones(deudaSeleccionado - limiteCredito)}`
                      : `Le quedan ${colones(limiteCredito - deudaSeleccionado)} de crédito`}
                  </span>
                )}
              </div>

              <div className="cajapos-panel-dos">
                <button
                  type="button"
                  className="btn btn-primary fw-bold"
                  disabled={deudaSeleccionado <= 0}
                  onClick={() => abrirModalOperacion('abono_cliente')}
                >
                  <i className="bi bi-cash me-2" />Registrar abono
                </button>
                <button type="button" className="cajapos-funcion justify-content-center" onClick={() => abrirModalOperacion('prestamo_cliente')}>
                  <i className="bi bi-wallet2" aria-hidden="true" />Prestar efectivo
                </button>
              </div>
              <div className="text-muted small">
                Efectivo en caja para préstamos: <b className="num">{colones(efectivoDisponibleCaja)}</b>
              </div>

              <h3 className="cajapos-panel-subtitulo">Movimientos</h3>
              <div className="cajapos-movimientos">
                {cargandoCuenta ? (
                  <div className="text-muted py-3">
                    <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />Cargando cuenta...
                  </div>
                ) : movimientos.length === 0 ? (
                  <p className="text-muted small py-2">Sin fiados, abonos ni préstamos.</p>
                ) : (
                  movimientos.map((m) => (
                    <div key={m.clave} className="cajapos-movimiento">
                      <div className="min-w-0">
                        <div>
                          {fechaCorta(m.fecha)} {new Date(m.fecha).toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="cajapos-linea-detalle d-block">{m.titulo}</div>
                        {m.detalle && <div className="cajapos-linea-detalle d-block text-truncate">{m.detalle}</div>}
                      </div>
                      <b className={`num ${m.suma ? 'cajapos-monto-suma' : 'cajapos-monto-resta'}`}>
                        {m.suma ? '+' : '−'} {colones(m.monto)}
                      </b>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Modal Nuevo Cliente */}
      {modalCliente && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form className="modal-content" onSubmit={guardarCliente}>
              <div className="modal-header">
                <h5 className="modal-title fw-bold">Registrar Nuevo Cliente</h5>
                <button type="button" className="btn-close" onClick={() => setModalCliente(false)} />
              </div>
              <div className="modal-body">
                {errorModalCliente && <div className="alert alert-danger fw-semibold py-2" role="alert">{errorModalCliente}</div>}
                <div className="mb-3">
                  <label className="form-label fw-semibold">Nombre Completo</label>
                  <input className="form-control" value={nombre} onChange={(e) => setNombre(e.target.value)} autoFocus required />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Teléfono (Opcional)</label>
                  <input className="form-control" value={telefono} onChange={(e) => setTelefono(e.target.value)} />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Notas / Referencia</label>
                  <textarea className="form-control" value={notas} onChange={(e) => setNotas(e.target.value)} />
                </div>
              </div>
              <div className="modal-footer">
                <button type="submit" className="btn btn-primary w-100 fw-bold" disabled={guardandoCliente}>{guardandoCliente ? 'Guardando...' : 'Guardar Cliente'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Abono o Préstamo */}
      {modalOperacion && clienteSeleccionado && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form className="modal-content" onSubmit={registrarOperacion}>
              <div className="modal-header">
                <h5 className="modal-title fw-bold">
                  {modalOperacion === 'abono_cliente'
                    ? `Registrar Abono — ${clienteSeleccionado.nombre}`
                    : `Prestar Efectivo de Caja — ${clienteSeleccionado.nombre}`}
                </h5>
                <button type="button" className="btn-close" disabled={procesandoOp} onClick={() => setModalOperacion(null)} />
              </div>
              <div className="modal-body">
                {errorModal && <div className="alert alert-danger fw-semibold">{errorModal}</div>}

                <div className="alert alert-secondary py-2 d-flex justify-content-between">
                  {modalOperacion === 'abono_cliente' ? (
                    <>
                      <span>Deuda máxima abonable:</span>
                      <strong className="text-danger">₡{Number(clienteSeleccionado.saldo_deudor).toLocaleString('es-CR')}</strong>
                    </>
                  ) : (
                    <>
                      <span>Efectivo disponible hoy en gaveta:</span>
                      <strong className="text-success">₡{efectivoDisponibleCaja.toLocaleString('es-CR')}</strong>
                    </>
                  )}
                </div>

                <div className="mb-3">
                  <label className="form-label fw-semibold">Monto (₡)</label>
                  <div className="input-group">
                    <input
                      type="number"
                      min="1"
                      step="any"
                      className="form-control form-control-lg fw-bold"
                      value={montoOp}
                      onChange={(e) => setMontoOp(e.target.value)}
                      autoFocus
                      required
                    />
                    {modalOperacion === 'abono_cliente' && (
                      <button
                        type="button"
                        className="btn btn-outline-success fw-bold"
                        onClick={() => setMontoOp(String(clienteSeleccionado.saldo_deudor))}
                      >
                        Saldar Total (₡{Number(clienteSeleccionado.saldo_deudor).toLocaleString('es-CR')})
                      </button>
                    )}
                  </div>
                </div>

                {modalOperacion === 'abono_cliente' && (
                  <div className="mb-3">
                    <label className="form-label fw-semibold">Método de Pago del Abono</label>
                    <select className="form-select" value={metodoOp} onChange={(e) => setMetodoOp(e.target.value as typeof metodoOp)}>
                      <option value="efectivo">Efectivo (Entra a Gaveta)</option>
                      <option value="sinpe">SINPE Móvil</option>
                      <option value="tarjeta">Tarjeta</option>
                    </select>
                  </div>
                )}

                <div className="mb-3">
                  <label className="form-label fw-semibold">Concepto / Observación</label>
                  <input
                    className="form-control"
                    placeholder="Ej: Abono quincenal / Préstamo en efectivo"
                    value={conceptoOp}
                    onChange={(e) => setConceptoOp(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <BotonAccion
                  type="submit"
                  className="btn btn-success w-100 fw-bold btn-lg"
                  cargando={procesandoOp}
                  textoCargando="Registrando..."
                  textoLento="El servidor está ocupado, reintentando..."
                >
                  Confirmar Operación
                </BotonAccion>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

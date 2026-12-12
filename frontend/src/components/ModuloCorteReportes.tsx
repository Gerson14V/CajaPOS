import React, { useState, useEffect, useEffectEvent, useMemo, useRef } from 'react';
import { usePos } from '../context/PosContext';
import { api, mensajeError } from '../api/client';
import { fechaLocalISO } from '../utils/fechaLocal';
import { BotonAccion } from './BotonAccion';
import { DejarEnCaja } from './CuadreCaja';
import { datosDejado, dejadoInvalido } from '../utils/dejadoCaja';
import { imprimirCorte, numeroTicket, numeroTurno } from '../utils/ticket';
import type { ReportePeriodo, ResumenCorte } from '../types/reportes';

// Etiqueta con el mismo formato de montos que el resto de la caja (₡20 000, no ₡20,000)
const DENOMINACIONES_CR = [
  { valor: 20000, tipo: 'Billete' },
  { valor: 10000, tipo: 'Billete' },
  { valor: 5000, tipo: 'Billete' },
  { valor: 2000, tipo: 'Billete' },
  { valor: 1000, tipo: 'Billete' },
  { valor: 500, tipo: 'Moneda' },
  { valor: 100, tipo: 'Moneda' },
  { valor: 50, tipo: 'Moneda' },
  { valor: 25, tipo: 'Moneda' },
  { valor: 10, tipo: 'Moneda' },
  { valor: 5, tipo: 'Moneda' },
];

type VistaModulo = 'corte' | 'reportes';
type ModoCorte = 'cajero' | 'dia';
type TipoPeriodo = 'un_dia' | 'semana' | 'mes' | 'intervalo';

interface FechaDisponible {
  fecha: string;
  cantidad_tickets: number;
  estado: 'abierto' | 'cerrado' | 'sin_cierre';
}

const colones = (n: unknown): string =>
  `₡${Number(n || 0).toLocaleString('es-CR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const horaCorta = (fecha?: string | null): string =>
  fecha ? new Date(fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—';

// Hora, con la fecha delante si no es de hoy (turnos que cruzan varios días)
const momento = (fecha?: string | null): string => {
  if (!fecha) return '—';
  const d = new Date(fecha);
  return fechaLocalISO(d) === fechaLocalISO()
    ? horaCorta(fecha)
    : `${d.toLocaleDateString('es-CR', { day: 'numeric', month: 'short' })} ${horaCorta(fecha)}`;
};

// Días calendario que lleva abierto un turno (0 = abierto hoy)
const diasAbierto = (fechaApertura?: string | null): number =>
  fechaApertura ? Math.round((Date.parse(fechaLocalISO()) - Date.parse(fechaLocalISO(new Date(fechaApertura)))) / 86400000) : 0;

const ETIQUETA_ESTADO_DIA: Record<string, string> = { abierto: 'EN CURSO', cerrado: 'CERRADO', sin_cierre: 'SIN CIERRE' };

const formatearFechaCorta = (ymd: string): string => {
  if (!ymd) return '';
  return new Date(`${ymd}T12:00:00`).toLocaleDateString('es-CR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

export const ModuloCorteReportes: React.FC = () => {
  const { turno, setTurno, setUsuario, limpiarCarrito, usuario, configuracion } = usePos();

  const hoyStr = fechaLocalISO();
  const [vista, setVista] = useState<VistaModulo>('corte');
  const [mensaje, setMensaje] = useState<{ tipo: 'success' | 'info' | 'danger'; texto: string } | null>(null);

  // Modos de Corte: "cajero" (Turno actual) o "dia" (Todos los turnos del día elegido)
  const [modoCorte, setModoCorte] = useState<ModoCorte>(turno ? 'cajero' : 'dia');
  const [fechaCorteDia, setFechaCorteDia] = useState<string>(hoyStr);
  const [fechasDisponibles, setFechasDisponibles] = useState<FechaDisponible[]>([]);
  const [resumen, setResumen] = useState<ResumenCorte | null>(null);

  // Conteo de Billetes y Monedas (oculto por defecto hasta pulsar el botón inferior centrado)
  const [mostrarConteo, setMostrarConteo] = useState(false);
  const [conteoDenominaciones, setConteoDenominaciones] = useState<Record<number, string>>({});
  const [efectivoContadoManual, setEfectivoContadoManual] = useState<string>('');
  const [observaciones, setObservaciones] = useState('');
  const [dejarEnCaja, setDejarEnCaja] = useState('');
  const [cerrando, setCerrando] = useState(false);
  const [cargandoCorte, setCargandoCorte] = useState(false);
  // Evita que una respuesta lenta de un corte o reporte anterior reemplace al actual
  const consultaCorteRef = useRef(0);
  const consultaReporteRef = useRef(0);

  // Estados de Reportes y Gráficos (Un Día Específico / Semana / Mes / Intervalo)
  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodo>('un_dia');
  const [diaUnico, setDiaUnico] = useState<string>(hoyStr);
  const [desde, setDesde] = useState<string>(hoyStr);
  const [hasta, setHasta] = useState<string>(hoyStr);
  const [reporte, setReporte] = useState<ReportePeriodo | null>(null);
  const [barraHover, setBarraHover] = useState<{ etiqueta: string; monto: number; cantidad: number } | null>(null);

  const cargarFechasDisponibles = async () => {
    try {
      const res = await api.get('/turnos/fechas-disponibles');
      setFechasDisponibles(res.data);
    } catch {
      setMensaje({ tipo: 'danger', texto: 'No se pudo cargar la lista de días con cortes.' });
    }
  };

  const cargarCorte = async (url: string, errorPorDefecto: string) => {
    const idConsulta = ++consultaCorteRef.current;
    setCargandoCorte(true);
    try {
      const resCorte = await api.get<ResumenCorte>(url);
      if (idConsulta === consultaCorteRef.current) setResumen(resCorte.data);
    } catch (err) {
      if (idConsulta === consultaCorteRef.current) {
        setMensaje({ tipo: 'danger', texto: mensajeError(err, errorPorDefecto) });
      }
    } finally {
      if (idConsulta === consultaCorteRef.current) setCargandoCorte(false);
    }
  };

  const cargarCorteCajero = (idTurno: number) =>
    cargarCorte(`/turnos/${idTurno}/resumen`, 'Error al cargar el corte del cajero.');

  const cargarCorteDia = (fecha: string) =>
    cargarCorte(`/turnos/corte-dia?fecha=${fecha}`, 'Error al cargar el corte completo del día.');

  const recargarCorteActual = () => {
    if (modoCorte === 'cajero' && turno) cargarCorteCajero(turno.id);
    else cargarCorteDia(fechaCorteDia);
  };

  const cargarReportePeriodo = async (fDesde = desde, fHasta = hasta) => {
    const idConsulta = ++consultaReporteRef.current;
    try {
      const res = await api.get<ReportePeriodo>(`/reportes/ventas-periodo?desde=${fDesde}&hasta=${fHasta}`);
      if (idConsulta === consultaReporteRef.current) setReporte(res.data);
    } catch (err) {
      if (idConsulta === consultaReporteRef.current) {
        setMensaje({ tipo: 'danger', texto: mensajeError(err, 'Error al consultar el reporte del período.') });
      }
    }
  };

  // Sin turno abierto no hay corte de cajero: se ajusta durante el render, sin efecto
  if (!turno && modoCorte === 'cajero') setModoCorte('dia');

  // Effect Events: leen el estado actual sin que desde/hasta disparen nuevas consultas
  const alCambiarTurno = useEffectEvent(() => void cargarFechasDisponibles());
  const alCambiarCorte = useEffectEvent(() => recargarCorteActual());
  const alAbrirReportes = useEffectEvent(() => void cargarReportePeriodo(desde, hasta));

  // Las tres cargas consultan al servidor; el linter no distingue el setState posterior al await
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- recarga los días con cortes al abrir o cerrar turno
    alCambiarTurno();
  }, [turno]);

  useEffect(() => {
    if (vista !== 'corte') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga el corte elegido desde el servidor
    alCambiarCorte();
  }, [vista, modoCorte, fechaCorteDia, turno]);

  useEffect(() => {
    if (vista !== 'reportes') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga el reporte del período al abrir la vista
    alAbrirReportes();
  }, [vista]);

  const totalPorDenominaciones = useMemo(() => {
    return DENOMINACIONES_CR.reduce((acc, d) => {
      const cant = Math.max(0, Number(conteoDenominaciones[d.valor]) || 0);
      return acc + cant * d.valor;
    }, 0);
  }, [conteoDenominaciones]);

  const hayDenominacionesLlenas = Object.values(conteoDenominaciones).some((v) => Number(v) > 0);
  const efectivoContadoFinal = hayDenominacionesLlenas
    ? totalPorDenominaciones
    : efectivoContadoManual !== ''
    ? Math.max(0, Number(efectivoContadoManual) || 0)
    : null;

  // Corte con datos: los días sin turnos ni ventas no traen montos
  const corte = resumen && !resumen.sin_datos ? resumen : null;
  const esperado = Number(corte?.gaveta_efectivo.efectivo_esperado || 0);
  const diferenciaVista = efectivoContadoFinal !== null ? efectivoContadoFinal - esperado : null;

  const seleccionarModoPeriodo = (tipo: TipoPeriodo) => {
    setTipoPeriodo(tipo);
    const ahora = new Date();
    const fin = fechaLocalISO(ahora);

    if (tipo === 'un_dia') {
      setDesde(diaUnico);
      setHasta(diaUnico);
      cargarReportePeriodo(diaUnico, diaUnico);
    } else if (tipo === 'semana') {
      const d = new Date(ahora);
      d.setDate(d.getDate() - 6);
      const inicio = fechaLocalISO(d);
      setDesde(inicio);
      setHasta(fin);
      cargarReportePeriodo(inicio, fin);
    } else if (tipo === 'mes') {
      const d = new Date(ahora.getFullYear(), ahora.getMonth(), 1);
      const inicio = fechaLocalISO(d);
      setDesde(inicio);
      setHasta(fin);
      cargarReportePeriodo(inicio, fin);
    }
  };

  const cambiarDiaUnico = (nuevaFecha: string) => {
    setDiaUnico(nuevaFecha);
    setDesde(nuevaFecha);
    setHasta(nuevaFecha);
    if (nuevaFecha) {
      cargarReportePeriodo(nuevaFecha, nuevaFecha);
    }
  };

  const cerrarTurnoDefinitivo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!turno || efectivoContadoFinal === null || cerrando || dejadoInvalido(efectivoContadoFinal, dejarEnCaja)) return;
    if (!window.confirm(`¿Confirmar CIERRE DE CAJA con ₡${efectivoContadoFinal.toLocaleString('es-CR')} contados en gaveta?`)) return;

    setCerrando(true);
    try {
      const res = await api.post(
        `/turnos/${turno.id}/cerrar`,
        {
          total_efectivo_contado: efectivoContadoFinal,
          ...datosDejado(dejarEnCaja),
          observaciones: observaciones || (hayDenominacionesLlenas ? 'Cierre con conteo de billetes y monedas' : ''),
        },
        { timeout: 60000 }
      );
      // Tiquete de cierre con cifras definitivas del servidor (evita imprimir un resumen desactualizado)
      const debeImprimir = (configuracion['impresion_escpos_activa'] ?? '0') === '1';
      let datosImpresion = null;
      if (debeImprimir) {
        try {
          const resDefinitivo = await api.get<ResumenCorte>(`/turnos/${turno.id}/resumen`);
          if (!resDefinitivo.data.sin_datos) {
            datosImpresion = resDefinitivo.data;
          }
        } catch {
          if (resumen && !resumen.sin_datos) {
            datosImpresion = {
              ...resumen,
              gaveta_efectivo: {
                ...resumen.gaveta_efectivo,
                efectivo_esperado: Number(res.data.turno?.total_efectivo_esperado ?? resumen.gaveta_efectivo.efectivo_esperado),
              },
              turno: { ...resumen.turno, ...res.data.turno },
            };
          }
        }
      }
      if (datosImpresion) {
        imprimirCorte(datosImpresion, configuracion);
        // Dar margen a que el iframe dispare window.print() antes de que alert() bloquee el hilo
        await new Promise((r) => window.setTimeout(r, 350));
      }
      alert(`Turno #${numeroTurno(turno)} cerrado con éxito.\nEl respaldo de la base de datos se guarda en segundo plano.`);
      limpiarCarrito();
      // Igual que "Salir": la sesión también se cierra en el servidor
      await api.post('/auth/logout').catch(() => {});
      setTurno(null);
      setUsuario(null);
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'Error al cerrar turno.') });
    } finally {
      setCerrando(false);
    }
  };

  const mostrarCierreDeCajero = modoCorte === 'cajero' && !!turno && resumen && !resumen.sin_datos && resumen.turno?.estado === 'abierto';

  const movimientosLista = (corte?.movimientos_caja || [])
    .map((m) => ({ m, entra: m.tipo === 'entrada' || m.tipo === 'abono_cliente' }))
    .sort((a, b) => a.m.created_at.localeCompare(b.m.created_at));
  const abonosSinpe = Number(corte?.abonos_otros_metodos?.sinpe || 0);
  const abonosTarjeta = Number(corte?.abonos_otros_metodos?.tarjeta || 0);

  const datosGrafico = useMemo(() => {
    if (!reporte) return [];
    const esUnSoloDia = reporte.desde === reporte.hasta;

    if (esUnSoloDia) {
      return (reporte.ventas_por_hora || []).map((h) => ({
        etiqueta: `${h.hora}:00`,
        monto: Number(h.total_ventas || 0),
        cantidad: Number(h.cantidad || 0),
      }));
    }

    return (reporte.ventas_por_dia || []).map((d) => ({
      etiqueta: d.fecha.slice(5),
      monto: Number(d.total_ventas || 0),
      cantidad: Number(d.cantidad || 0),
    }));
  }, [reporte]);

  const maxMontoGrafico = Math.max(...datosGrafico.map((d) => d.monto), 1);

  const verGanancia = usuario?.rol === 'admin';
  const formasDePago = corte
    ? [
        { nombre: 'Efectivo', valor: Number(corte.desglose_pagos.efectivo) },
        { nombre: 'SINPE Móvil', valor: Number(corte.desglose_pagos.sinpe) },
        { nombre: 'Tarjeta', valor: Number(corte.desglose_pagos.tarjeta) },
        { nombre: 'Crédito (fiados)', valor: Number(corte.desglose_pagos.credito) },
      ]
    : [];
  const estadoCorte = corte
    ? corte.es_corte_dia
      ? corte.turno.estado === 'abierto'
        ? 'Día en curso'
        : corte.turno.estado === 'sin_cierre'
        ? 'Día sin cierre: el turno siguió'
        : 'Día cerrado'
      : corte.turno.estado === 'abierto'
      ? 'Turno en curso'
      : 'Turno cerrado'
    : '';

  return (
    <div className="cajapos-pagina">
      <div className="cajapos-pagina-barra no-print">
        <h1>Corte</h1>
        <div className="cajapos-segmento" role="group" aria-label="Vista">
          <button type="button" className={vista === 'corte' ? 'is-activo' : ''} aria-pressed={vista === 'corte'} onClick={() => setVista('corte')}>
            Corte de caja
          </button>
          <button type="button" className={vista === 'reportes' ? 'is-activo' : ''} aria-pressed={vista === 'reportes'} onClick={() => setVista('reportes')}>
            Reportes
          </button>
        </div>

        {vista === 'corte' ? (
          <>
            <div className="cajapos-segmento" role="group" aria-label="Qué corte ver">
              {turno && (
                <button type="button" className={modoCorte === 'cajero' ? 'is-activo' : ''} aria-pressed={modoCorte === 'cajero'} onClick={() => setModoCorte('cajero')}>
                  Mi turno
                </button>
              )}
              <button
                type="button"
                className={modoCorte === 'dia' && fechaCorteDia === hoyStr ? 'is-activo' : ''}
                aria-pressed={modoCorte === 'dia' && fechaCorteDia === hoyStr}
                onClick={() => {
                  setFechaCorteDia(fechaLocalISO());
                  setModoCorte('dia');
                  setMostrarConteo(false);
                }}
              >
                Día completo
              </button>
            </div>
            <select
              className="form-select cajapos-pagina-select"
              aria-label="Ver el corte de otro día"
              value={modoCorte === 'dia' && fechaCorteDia !== hoyStr ? fechaCorteDia : ''}
              onChange={(e) => {
                if (!e.target.value) return;
                setFechaCorteDia(e.target.value);
                setModoCorte('dia');
                setMostrarConteo(false);
              }}
            >
              <option value="">Otro día</option>
              {fechasDisponibles.map((f) => (
                <option key={f.fecha} value={f.fecha}>
                  {formatearFechaCorta(f.fecha)}, {f.cantidad_tickets} {f.cantidad_tickets === 1 ? 'tiquete' : 'tiquetes'} ({(ETIQUETA_ESTADO_DIA[f.estado] || f.estado).toLowerCase()})
                </option>
              ))}
            </select>
            <input
              type="date"
              className="form-control cajapos-pagina-fecha"
              aria-label="Elegir fecha del corte"
              value={fechaCorteDia}
              onChange={(e) => {
                if (!e.target.value) return;
                setFechaCorteDia(e.target.value);
                setModoCorte('dia');
                setMostrarConteo(false);
              }}
            />
            <BotonAccion className="cajapos-funcion ms-auto" onClick={recargarCorteActual} cargando={cargandoCorte} textoCargando="Actualizando...">
              <i className="bi bi-arrow-clockwise" aria-hidden="true" />Actualizar
            </BotonAccion>
            <button type="button" className="cajapos-funcion" onClick={() => window.print()} title="Imprimir en hoja carta">
              <i className="bi bi-printer" aria-hidden="true" />Hoja
            </button>
            <button
              type="button"
              className="cajapos-funcion"
              disabled={!corte}
              onClick={() => corte && imprimirCorte(corte, configuracion)}
              title="Imprimir en la impresora de tiquetes"
            >
              <i className="bi bi-receipt-cutoff" aria-hidden="true" />Tiquete
            </button>
          </>
        ) : (
          <>
            <div className="cajapos-segmento" role="group" aria-label="Período">
              {([
                ['un_dia', 'Un día'],
                ['semana', '7 días'],
                ['mes', 'Este mes'],
                ['intervalo', 'Rango'],
              ] as const).map(([id, texto]) => (
                <button
                  key={id}
                  type="button"
                  className={tipoPeriodo === id ? 'is-activo' : ''}
                  aria-pressed={tipoPeriodo === id}
                  onClick={() => (id === 'intervalo' ? setTipoPeriodo('intervalo') : seleccionarModoPeriodo(id))}
                >
                  {texto}
                </button>
              ))}
            </div>
            {tipoPeriodo === 'un_dia' ? (
              <input
                type="date"
                className="form-control cajapos-pagina-fecha"
                aria-label="Día del reporte"
                value={diaUnico}
                onChange={(e) => cambiarDiaUnico(e.target.value)}
              />
            ) : (
              <>
                <input
                  type="date"
                  className="form-control cajapos-pagina-fecha"
                  aria-label="Desde"
                  value={desde}
                  onChange={(e) => {
                    setTipoPeriodo('intervalo');
                    setDesde(e.target.value);
                  }}
                />
                <span className="text-muted">al</span>
                <input
                  type="date"
                  className="form-control cajapos-pagina-fecha"
                  aria-label="Hasta"
                  value={hasta}
                  onChange={(e) => {
                    setTipoPeriodo('intervalo');
                    setHasta(e.target.value);
                  }}
                />
                <button type="button" className="cajapos-funcion" onClick={() => cargarReportePeriodo(desde, hasta)}>
                  <i className="bi bi-search" aria-hidden="true" />Consultar
                </button>
              </>
            )}
          </>
        )}
      </div>

      <div className="cajapos-pagina-cuerpo is-sin-panel">
        <div className="cajapos-pagina-centro cajapos-pagina-desplazable">
          {mensaje && (
            <div className={`alert alert-${mensaje.tipo} alert-dismissible py-2 mb-0 no-print`}>
              {mensaje.texto}
              <button type="button" className="btn-close py-2" onClick={() => setMensaje(null)} aria-label="Cerrar aviso" />
            </div>
          )}

          {vista === 'corte' && (
            <>
              {cargandoCorte && !resumen && (
                <div className="text-center text-muted py-5">
                  <div className="spinner-border text-primary mb-2" role="status" aria-hidden="true" />
                  <div className="fw-semibold">Calculando corte...</div>
                </div>
              )}

              {resumen?.sin_datos && (
                <div className="text-center text-muted py-5">
                  <h2 className="fs-5 fw-bold mb-1">Sin movimientos el {formatearFechaCorta(resumen.fecha)}</h2>
                  <p className="mb-0">No hubo ventas ni turnos abiertos en esta fecha.</p>
                </div>
              )}

              {corte && (
                <div className={`d-flex flex-column gap-3 cajapos-corte-hoja${cargandoCorte ? ' is-actualizando' : ''}`}>
                  <div className="cajapos-corte-cab">
                    <div>
                      <h2>
                        {corte.es_corte_dia
                          ? `Corte del día ${formatearFechaCorta(corte.fecha)}`
                          : `Turno ${numeroTurno(corte.turno)} de ${corte.turno.usuario?.nombre ?? 'cajero'}`}
                      </h2>
                      <div className="text-muted">
                        {corte.es_corte_dia
                          ? `${corte.cantidad_turnos} ${corte.cantidad_turnos === 1 ? 'turno' : 'turnos'}, cajeros: ${corte.cajeros.join(', ') || 'ninguno'}. De ${horaCorta(corte.turno.fecha_apertura)} a ${corte.turno.fecha_cierre ? horaCorta(corte.turno.fecha_cierre) : 'ahora'}`
                          : `Desde ${momento(corte.turno.fecha_apertura)} hasta ${corte.turno.fecha_cierre ? momento(corte.turno.fecha_cierre) : 'ahora'}`}
                      </div>
                      <span className={`cajapos-pastilla mt-1 d-inline-block${corte.turno.estado === 'abierto' ? ' is-abierta' : corte.turno.estado === 'sin_cierre' ? ' is-alerta' : ''}`}>
                        {estadoCorte}
                      </span>
                    </div>
                    <div className="cajapos-corte-total">
                      <span>{corte.es_corte_dia ? 'Vendido en el día' : 'Vendido en el turno'}</span>
                      <b className="num">{colones(corte.ventas_totales)}</b>
                      {corte.turno.estado === 'cerrado' && corte.turno.total_efectivo_contado != null && (
                        <span>
                          Contado al cierre {colones(corte.turno.total_efectivo_contado)},{' '}
                          {Number(corte.turno.diferencia_arqueo) === 0
                            ? 'cuadró'
                            : Number(corte.turno.diferencia_arqueo) > 0
                            ? `sobraron ${colones(corte.turno.diferencia_arqueo)}`
                            : `faltaron ${colones(Math.abs(Number(corte.turno.diferencia_arqueo)))}`}
                        </span>
                      )}
                    </div>
                  </div>

                  {corte.es_corte_dia &&
                    corte.turnos_del_dia
                      .filter((t) => Number(t.diferencia_apertura ?? 0) !== 0)
                      .map((t) => (
                        <div key={`alerta-${t.id}`} className="alert alert-warning py-2 mb-0 small fw-semibold" role="status">
                          <i className="bi bi-exclamation-triangle me-2" aria-hidden="true" />
                          Alerta entre turnos: el turno {numeroTurno(t)} abrió con {colones(Math.abs(Number(t.diferencia_apertura)))}{' '}
                          {Number(t.diferencia_apertura) < 0 ? 'menos' : 'más'} de lo que dejó en caja el turno anterior.
                        </div>
                      ))}

                  {!corte.es_corte_dia && !corte.turno.fecha_cierre && diasAbierto(corte.turno.fecha_apertura) > 0 && (
                    <div className="alert alert-warning py-2 mb-0 small fw-semibold no-print">
                      Este turno lleva {diasAbierto(corte.turno.fecha_apertura) + 1} días abierto y el corte suma todos esos días. Para ver solo un
                      día use Día completo.
                    </div>
                  )}

                  <div className="cajapos-kpis">
                    <div><span>Tiquetes</span><b className="num">{corte.estadisticas.cantidad_tickets}</b></div>
                    <div><span>Tiquete promedio</span><b className="num">{colones(corte.estadisticas.ticket_promedio)}</b></div>
                    <div><span>Artículos</span><b className="num">{corte.estadisticas.articulos_vendidos}</b></div>
                    {verGanancia ? (
                      <div><span>Ganancia</span><b className="num">{colones(corte.ganancia_bruta_total)}</b></div>
                    ) : (
                      <div>
                        <span>Primera y última venta</span>
                        <b className="num fs-6">{momento(corte.estadisticas.primera_venta)} a {momento(corte.estadisticas.ultima_venta)}</b>
                      </div>
                    )}
                  </div>

                  <div className="cajapos-dos-columnas">
                    <section className="cajapos-libro">
                      <h3>Dinero en la gaveta</h3>
                      <div className="cajapos-libro-fila"><span>{corte.es_corte_dia ? 'Efectivo al iniciar el día' : 'Fondo inicial'}</span><span className="num">{colones(corte.gaveta_efectivo.monto_inicial)}</span></div>
                      <div className="cajapos-libro-fila"><span>Ventas en efectivo</span><span className="num cajapos-monto-resta">+ {colones(corte.gaveta_efectivo.ventas_efectivo)}</span></div>
                      <div className="cajapos-libro-fila"><span>Abonos de clientes</span><span className="num cajapos-monto-resta">+ {colones(corte.gaveta_efectivo.abonos_efectivo)}</span></div>
                      <div className="cajapos-libro-fila"><span>Entradas (F7)</span><span className="num cajapos-monto-resta">+ {colones(corte.gaveta_efectivo.entradas_efectivo)}</span></div>
                      <div className="cajapos-libro-fila"><span>Salidas (F8)</span><span className="num cajapos-monto-suma">− {colones(corte.gaveta_efectivo.salidas_efectivo)}</span></div>
                      <div className="cajapos-libro-fila"><span>Préstamos a clientes</span><span className="num cajapos-monto-suma">− {colones(corte.gaveta_efectivo.prestamos_efectivo)}</span></div>
                      {Number(corte.gaveta_efectivo.diferencias_apertura ?? 0) !== 0 && (
                        <div className="cajapos-libro-fila">
                          <span>Diferencia al abrir turnos</span>
                          <span className={`num ${Number(corte.gaveta_efectivo.diferencias_apertura) < 0 ? 'cajapos-monto-suma' : 'cajapos-monto-resta'}`}>
                            {Number(corte.gaveta_efectivo.diferencias_apertura) < 0 ? '−' : '+'} {colones(Math.abs(Number(corte.gaveta_efectivo.diferencias_apertura)))}
                          </span>
                        </div>
                      )}
                      <div className="cajapos-libro-fila is-resultado"><span>Debería haber</span><span className="num">{colones(esperado)}</span></div>
                      {Number(corte.gaveta_efectivo.retirado_caja_fuerte ?? 0) > 0 && (
                        <div className="cajapos-libro-fila text-muted">
                          <span>Incluye lo llevado a caja fuerte al cerrar turnos</span>
                          <span className="num">{colones(corte.gaveta_efectivo.retirado_caja_fuerte)}</span>
                        </div>
                      )}
                    </section>

                    <section className="cajapos-libro">
                      <h3>Ventas por forma de pago</h3>
                      {formasDePago.map((f) => (
                        <div key={f.nombre} className="cajapos-forma-pago">
                          <span>{f.nombre}</span>
                          <div className="cajapos-barrita w-100">
                            <i style={{ width: `${corte.ventas_totales > 0 ? (f.valor / corte.ventas_totales) * 100 : 0}%` }} />
                          </div>
                          <span className="num text-end">{colones(f.valor)}</span>
                        </div>
                      ))}
                      {corte.anulaciones.cantidad > 0 && (
                        <div className="cajapos-libro-fila text-muted">
                          <span>Tiquetes anulados ({corte.anulaciones.cantidad}), no se suman</span>
                          <span className="num">{colones(corte.anulaciones.monto_total_anulado)}</span>
                        </div>
                      )}
                      {abonosSinpe > 0 && (
                        <div className="cajapos-libro-fila text-muted">
                          <span>Abonos de clientes por SINPE Móvil (no suman a ventas ni gaveta)</span>
                          <span className="num">{colones(abonosSinpe)}</span>
                        </div>
                      )}
                      {abonosTarjeta > 0 && (
                        <div className="cajapos-libro-fila text-muted">
                          <span>Abonos de clientes con tarjeta (no suman a ventas ni gaveta)</span>
                          <span className="num">{colones(abonosTarjeta)}</span>
                        </div>
                      )}
                      <div className="cajapos-libro-fila is-resultado"><span>Total vendido</span><span className="num">{colones(corte.ventas_totales)}</span></div>
                    </section>
                  </div>

                  {corte.es_corte_dia && corte.turnos_del_dia.length > 0 && (
                    <section className="cajapos-lista">
                      <table className="table table-sm align-middle mb-0">
                        <thead className="table-dark">
                          <tr>
                            <th>Turnos del día</th>
                            <th>Cajero</th>
                            <th>Horario</th>
                            <th className="text-end">Fondo</th>
                            <th className="text-center">Al abrir</th>
                            <th className="text-end">Debería haber</th>
                            <th className="text-end">Contado</th>
                            <th className="text-end">Dejó en caja</th>
                            <th className="text-end">Diferencia</th>
                          </tr>
                        </thead>
                        <tbody>
                          {corte.turnos_del_dia.map((t) => (
                            <tr key={t.id}>
                              <td className="fw-bold">Turno {numeroTurno(t)}</td>
                              <td>{t.cajero || '—'}</td>
                              <td>{momento(t.fecha_apertura)} a {t.estado === 'abierto' ? 'ahora' : momento(t.fecha_cierre)}</td>
                              <td className="text-end">{colones(t.monto_inicial)}</td>
                              <td className="text-center">
                                {Number(t.diferencia_apertura ?? 0) === 0 ? (
                                  '—'
                                ) : (
                                  <span className="cajapos-pastilla is-alerta">
                                    {Number(t.diferencia_apertura) < 0 ? 'Faltaron' : 'Sobraron'} {colones(Math.abs(Number(t.diferencia_apertura)))}
                                  </span>
                                )}
                              </td>
                              <td className="text-end">{t.total_efectivo_esperado === null ? '—' : colones(t.total_efectivo_esperado)}</td>
                              <td className="text-end">{t.total_efectivo_contado === null ? '—' : colones(t.total_efectivo_contado)}</td>
                              <td className="text-end">{t.efectivo_dejado_caja === null ? '—' : colones(t.efectivo_dejado_caja)}</td>
                              <td className="text-end">
                                {t.diferencia_arqueo === null ? (
                                  <span className="cajapos-pastilla is-abierta">En curso</span>
                                ) : (
                                  <b className={t.diferencia_arqueo < 0 ? 'cajapos-monto-suma' : t.diferencia_arqueo > 0 ? 'cajapos-monto-resta' : ''}>
                                    {t.diferencia_arqueo > 0 ? '+' : ''}
                                    {colones(t.diferencia_arqueo)}
                                  </b>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  )}

                  <section className="cajapos-lista">
                    <table className="table table-sm align-middle mb-0">
                      <thead className="table-dark">
                        <tr>
                          <th colSpan={3}>Entradas, salidas y anulaciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {movimientosLista.length + corte.anulaciones.lista.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="text-muted">No hubo entradas, salidas ni anulaciones.</td>
                          </tr>
                        ) : (
                          <>
                            {movimientosLista.map(({ m, entra }) => (
                              <tr key={`m${m.id}`}>
                                <td className="text-muted" style={{ width: '90px' }}>{horaCorta(m.created_at)}</td>
                                <td>
                                  {m.concepto}
                                  {m.cliente ? `, ${m.cliente.nombre}` : ''}
                                  {m.metodo_pago !== 'efectivo' && (
                                    <span className="cajapos-pastilla ms-2">
                                      {m.metodo_pago === 'sinpe' ? 'SINPE Móvil' : 'Tarjeta'} (fuera de gaveta)
                                    </span>
                                  )}
                                </td>
                                <td className={`text-end fw-bold ${entra ? 'cajapos-monto-resta' : 'cajapos-monto-suma'}`}>
                                  {entra ? '+' : '−'} {colones(m.monto)}
                                </td>
                              </tr>
                            ))}
                            {corte.anulaciones.lista.map((v) => (
                              <tr key={`a${v.id}`}>
                                <td className="text-muted">{horaCorta(v.fecha_anulacion || v.updated_at)}</td>
                                <td>
                                  Tiquete {numeroTicket(v)} anulado{v.anulada_por?.nombre ? ` por ${v.anulada_por.nombre}` : ''}
                                  {v.motivo_anulacion ? `: ${v.motivo_anulacion}` : ''}
                                </td>
                                <td className="text-end text-muted">{colones(v.total)}</td>
                              </tr>
                            ))}
                          </>
                        )}
                      </tbody>
                    </table>
                  </section>
                </div>
              )}

              {/* Cierre de turno: último bloque, debajo de los reportes y movimientos */}
              {mostrarCierreDeCajero && turno && (
                <aside className="cajapos-panel is-abajo no-print" aria-label="Cerrar turno">
                  <form className="d-flex flex-column gap-3" onSubmit={cerrarTurnoDefinitivo}>
                    <h2 className="cajapos-panel-titulo">Cerrar turno {numeroTurno(turno)}</h2>

                    <button
                      type="button"
                      className={`cajapos-funcion justify-content-between${mostrarConteo ? ' is-activo' : ''}`}
                      aria-expanded={mostrarConteo}
                      onClick={() => {
                        // Al abrir el conteo se recalcula el efectivo esperado con las últimas ventas
                        if (!mostrarConteo) recargarCorteActual();
                        setMostrarConteo(!mostrarConteo);
                      }}
                    >
                      <span>
                        <i className="bi bi-cash-stack me-2" aria-hidden="true" />Contar billetes y monedas
                      </span>
                      <i className={`bi ${mostrarConteo ? 'bi-chevron-up' : 'bi-chevron-down'}`} aria-hidden="true" />
                    </button>

                    {mostrarConteo && (
                      <div className="cajapos-conteo">
                        {DENOMINACIONES_CR.map((d) => {
                          return (
                            <label key={d.valor} className="cajapos-denominacion">
                              <span>₡{d.valor.toLocaleString('es-CR')}</span>
                              <input
                                type="number"
                                min="0"
                                className="form-control form-control-sm text-center fw-bold"
                                placeholder="0"
                                aria-label={`Cantidad de ${d.tipo.toLowerCase()}s de ₡${d.valor.toLocaleString('es-CR')}`}
                                value={conteoDenominaciones[d.valor] || ''}
                                onKeyDown={(e) => {
                                  if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
                                }}
                                onChange={(e) => setConteoDenominaciones({ ...conteoDenominaciones, [d.valor]: e.target.value })}
                              />
                            </label>
                          );
                        })}
                        <button
                          type="button"
                          className="btn btn-sm btn-link p-0 text-start"
                          onClick={() => {
                            setConteoDenominaciones({});
                            setEfectivoContadoManual('');
                          }}
                        >
                          Borrar conteo
                        </button>
                      </div>
                    )}

                    <div className="cajapos-cuadre mb-0">
                      <div className="cajapos-cuadre-caja">
                        <span>Debería haber</span>
                        <b className="num">{colones(esperado)}</b>
                      </div>
                      {hayDenominacionesLlenas ? (
                        <div className="cajapos-cuadre-caja is-entrada">
                          <span>Contado</span>
                          <b className="num">{colones(totalPorDenominaciones)}</b>
                        </div>
                      ) : (
                        <label className="cajapos-cuadre-caja is-entrada">
                          <span>Contado</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="num"
                            placeholder="₡0"
                            value={efectivoContadoManual}
                            onKeyDown={(e) => {
                              if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
                            }}
                            onChange={(e) => setEfectivoContadoManual(e.target.value)}
                          />
                        </label>
                      )}
                    </div>

                    {diferenciaVista !== null && (
                      <div className={`cajapos-diferencia mb-0 ${diferenciaVista === 0 ? 'is-cuadra' : diferenciaVista > 0 ? 'is-sobra' : 'is-falta'}`} role="status">
                        <span>{diferenciaVista === 0 ? 'La caja cuadra' : diferenciaVista > 0 ? 'Sobran' : 'Faltan'}</span>
                        {diferenciaVista !== 0 && <b className="num">₡{Math.abs(diferenciaVista).toLocaleString('es-CR')}</b>}
                      </div>
                    )}

                    <DejarEnCaja contado={efectivoContadoFinal} dejar={dejarEnCaja} alCambiar={setDejarEnCaja} />

                    <input
                      className="form-control"
                      placeholder="Observaciones (opcional)"
                      aria-label="Observaciones del cierre"
                      value={observaciones}
                      onChange={(e) => setObservaciones(e.target.value)}
                    />

                    <BotonAccion
                      type="submit"
                      className="btn btn-primary cajapos-btn-grande mt-auto"
                      disabled={efectivoContadoFinal === null || dejadoInvalido(efectivoContadoFinal, dejarEnCaja)}
                      cargando={cerrando}
                      textoCargando="Cerrando y respaldando..."
                    >
                      Cerrar turno y salir<kbd>Enter</kbd>
                    </BotonAccion>
                  </form>
                </aside>
              )}
            </>
          )}

          {vista === 'reportes' && reporte && (
            <>
              <div className="cajapos-kpis">
                <div><span>Vendido</span><b className="num">{colones(reporte.ventas_totales)}</b></div>
                {verGanancia ? (
                  <div><span>Ganancia</span><b className="num">{colones(reporte.ganancia_total)}</b></div>
                ) : (
                  <div><span>Tiquete promedio</span><b className="num">{colones(reporte.venta_promedio)}</b></div>
                )}
                <div><span>Tiquetes</span><b className="num">{reporte.numero_ventas}</b></div>
                <div>
                  <span>Anulados</span>
                  <b className="num">
                    {reporte.anulaciones?.cantidad || 0}, {colones(reporte.anulaciones?.monto || 0)}
                  </b>
                </div>
              </div>

              <section className="cajapos-libro">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h3 className="mb-0">
                    {reporte.desde === reporte.hasta ? `Ventas por hora, ${formatearFechaCorta(reporte.desde)}` : 'Ventas por día'}
                  </h3>
                  {barraHover && (
                    <span className="cajapos-pastilla">
                      {barraHover.etiqueta}: ₡{barraHover.monto.toLocaleString('es-CR')}, {barraHover.cantidad} tiquetes
                    </span>
                  )}
                </div>
                {datosGrafico.length === 0 ? (
                  <div className="text-center text-muted py-5">No hay ventas en este período.</div>
                ) : (
                  <div style={{ width: '100%', overflowX: 'auto' }}>
                    <svg
                      viewBox={`0 0 ${Math.max(680, datosGrafico.length * 64)} 260`}
                      style={{ width: '100%', height: '260px', minWidth: '500px' }}
                      role="img"
                      aria-label="Gráfico de ventas del período"
                    >
                      {[0.25, 0.5, 0.75, 1].map((pct) => {
                        const y = 210 - pct * 170;
                        return (
                          <g key={pct}>
                            <line x1="55" y1={y} x2="98%" y2={y} style={{ stroke: 'var(--color-borde)' }} strokeDasharray="4" />
                            <text x="50" y={y + 4} textAnchor="end" fontSize="11" style={{ fill: 'var(--color-texto-suave)' }}>
                              ₡{Math.round(maxMontoGrafico * pct).toLocaleString('es-CR')}
                            </text>
                          </g>
                        );
                      })}
                      {datosGrafico.map((item, idx) => {
                        const anchoZona = (Math.max(680, datosGrafico.length * 64) - 80) / datosGrafico.length;
                        const anchoBarra = Math.min(44, anchoZona * 0.65);
                        const altura = (item.monto / maxMontoGrafico) * 170;
                        const x = 65 + idx * anchoZona + (anchoZona - anchoBarra) / 2;
                        const y = 210 - altura;
                        const activa = barraHover?.etiqueta === item.etiqueta;
                        return (
                          <g key={idx} style={{ cursor: 'pointer' }} onMouseEnter={() => setBarraHover(item)} onMouseLeave={() => setBarraHover(null)}>
                            <rect
                              x={x}
                              y={y}
                              width={anchoBarra}
                              height={Math.max(4, altura)}
                              rx="6"
                              style={{ fill: activa ? 'var(--color-primario-claro)' : 'var(--color-primario)' }}
                            />
                            <text x={x + anchoBarra / 2} y={y - 6} textAnchor="middle" fontSize="10" fontWeight="bold" style={{ fill: 'var(--color-texto)' }}>
                              {item.monto >= 1000 ? `₡${(item.monto / 1000).toFixed(1)}k` : `₡${item.monto}`}
                            </text>
                            <text x={x + anchoBarra / 2} y="232" textAnchor="middle" fontSize="11" style={{ fill: 'var(--color-texto-suave)' }}>
                              {item.etiqueta}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}
              </section>

              <div className="cajapos-dos-columnas">
                <section className="cajapos-libro">
                  <h3>Ventas por forma de pago</h3>
                  {[
                    { nombre: 'Efectivo', valor: reporte.desglose_pagos.efectivo },
                    { nombre: 'SINPE Móvil', valor: reporte.desglose_pagos.sinpe },
                    { nombre: 'Tarjeta', valor: reporte.desglose_pagos.tarjeta },
                    { nombre: 'Crédito (fiados)', valor: reporte.desglose_pagos.credito },
                  ].map((f) => (
                    <div key={f.nombre} className="cajapos-forma-pago">
                      <span>{f.nombre}</span>
                      <div className="cajapos-barrita w-100">
                        <i style={{ width: `${reporte.ventas_totales > 0 ? (f.valor / reporte.ventas_totales) * 100 : 0}%` }} />
                      </div>
                      <span className="num text-end">{colones(f.valor)}</span>
                    </div>
                  ))}
                </section>
                <section className="cajapos-lista">
                  <table className="table table-sm align-middle mb-0">
                    <thead className="table-dark">
                      <tr>
                        <th>Más vendidos</th>
                        <th className="text-end">Unidades</th>
                        <th className="text-end">Vendido</th>
                        {verGanancia && <th className="text-end">Ganancia</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(reporte.top_productos || []).length === 0 ? (
                        <tr>
                          <td colSpan={4} className="text-muted">Sin productos vendidos en el período.</td>
                        </tr>
                      ) : (
                        reporte.top_productos.map((p, idx) => (
                          <tr key={idx}>
                            <td className="fw-semibold">{p.producto}</td>
                            <td className="text-end">{p.unidades}</td>
                            <td className="text-end fw-bold">{colones(p.total_ventas)}</td>
                            {verGanancia && <td className="text-end">{colones(p.ganancia)}</td>}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </section>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

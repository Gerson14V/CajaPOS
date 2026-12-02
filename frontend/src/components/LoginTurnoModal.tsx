import React, { useState, useEffect, useRef } from 'react';
import { usePos } from '../context/PosContext';
import { api, setAuthToken, mensajeError, urlLogo } from '../api/client';
import { BotonAccion } from './BotonAccion';
import { fechaLocalISO } from '../utils/fechaLocal';
import { numeroTurno } from '../utils/ticket';

export const LoginTurnoModal: React.FC = () => {
  const {
    usuario, setUsuario, turno, setTurno, configuracion, carrito, recargarCatalogos,
    decidirTurno, setDecidirTurno, restaurandoSesion, limpiarCarrito,
  } = usePos();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [montoInicial, setMontoInicial] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [ultimoCierre, setUltimoCierre] = useState<{ id: number; numero_dia?: number | null; fecha_cierre: string } | null>(null);
  const [bloqMayus, setBloqMayus] = useState(false);
  const [avisoNumerico, setAvisoNumerico] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  // "No, hacer turno nuevo": primero se cierra el turno en curso contando el efectivo
  const [modoCierre, setModoCierre] = useState(false);
  const [efectivoEsperado, setEfectivoEsperado] = useState<number | null>(null);
  const [efectivoContado, setEfectivoContado] = useState('');
  const [observacionesCierre, setObservacionesCierre] = useState('');
  const [saltarConfirmacion, setSaltarConfirmacion] = useState(false);
  const [avisoExito, setAvisoExito] = useState('');

  const montoInicialValor = montoInicial ?? configuracion['fondo_inicial_sugerido'] ?? '10000';

  // En la pantalla de apertura: saber cuándo se cerró el último turno
  const mostrandoApertura = !!usuario && !turno;
  useEffect(() => {
    if (!mostrandoApertura) return;
    let cancelado = false;
    api
      .get('/sistema/publico')
      .then((res) => {
        if (!cancelado) setUltimoCierre(res.data.ultimo_cierre || null);
      })
      .catch(() => {
        if (!cancelado) setUltimoCierre(null);
      });
    return () => {
      cancelado = true;
    };
  }, [mostrandoApertura]);

  const cierreDeHoy =
    ultimoCierre?.fecha_cierre && fechaLocalISO(new Date(ultimoCierre.fecha_cierre)) === fechaLocalISO()
      ? new Date(ultimoCierre.fecha_cierre)
      : null;

  // Con turno activo y sin pregunta pendiente, entra directo al POS
  if (usuario && turno && !decidirTurno) return null;

  // Bloq Mayús y teclado numérico con Bloq Num apagado: causas típicas de "contraseña incorrecta"
  const revisarTeclado = (e: React.KeyboardEvent<HTMLInputElement>) => {
    setBloqMayus(e.getModifierState('CapsLock'));
    if (e.code.startsWith('Numpad') && /^(Home|End|PageUp|PageDown|Arrow|Clear|Insert|Delete)/.test(e.key)) {
      setAvisoNumerico(true);
      e.preventDefault();
    } else if (/^\d$/.test(e.key)) {
      setAvisoNumerico(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cargando) return;
    setError('');
    setCargando(true);
    try {
      // La primera petición tras encender la PC puede tardar (PHP y antivirus en frío)
      const res = await api.post('/auth/login', { username: username.trim(), password }, { timeout: 60000 });
      setAuthToken(res.data.token);
      const turnoAbierto = await recargarCatalogos();
      setUsuario(res.data.usuario);
      if (turnoAbierto) setDecidirTurno(true);
      setPassword('');
    } catch (err) {
      setError(mensajeError(err, 'Credenciales de acceso incorrectas.'));
      setPassword('');
      passwordRef.current?.focus();
    } finally {
      setCargando(false);
    }
  };

  const iniciarCierreParaTurnoNuevo = () => {
    if (!turno) return;
    setError('');
    setModoCierre(true);
    setEfectivoEsperado(null);
    api
      .get(`/turnos/${turno.id}/efectivo`)
      .then((res) => setEfectivoEsperado(Number(res.data.efectivo_disponible)))
      .catch(() => setEfectivoEsperado(null));
  };

  const cerrarParaTurnoNuevo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!turno || cargando) return;
    setError('');
    setCargando(true);
    try {
      const res = await api.post(
        `/turnos/${turno.id}/cerrar`,
        {
          total_efectivo_contado: Number(efectivoContado),
          observaciones: observacionesCierre || 'Cierre para abrir un turno nuevo',
        },
        { timeout: 60000 }
      );
      const dif = Number(res.data.turno?.diferencia_arqueo ?? 0);
      setAvisoExito(
        `Turno #${numeroTurno(turno)} cerrado (${
          dif === 0 ? 'caja exacta' : dif > 0 ? `sobrante ₡${dif.toLocaleString('es-CR')}` : `faltante ₡${Math.abs(dif).toLocaleString('es-CR')}`
        }). Ahora abra el turno nuevo.`
      );
      limpiarCarrito();
      setModoCierre(false);
      setDecidirTurno(false);
      setSaltarConfirmacion(true);
      setEfectivoContado('');
      setObservacionesCierre('');
      setTurno(null);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cerrar el turno.'));
    } finally {
      setCargando(false);
    }
  };

  const handleAbrirTurno = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usuario) return;
    // Evita abrir sin querer un turno nuevo justo después de cerrar el del día
    if (
      cierreDeHoy &&
      !saltarConfirmacion &&
      !window.confirm(
        `El turno #${numeroTurno(ultimoCierre!)} ya se cerró hoy a las ${cierreDeHoy.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.\n\n¿Seguro que desea ABRIR UN TURNO NUEVO?`
      )
    ) {
      return;
    }
    setError('');
    setCargando(true);
    try {
      const res = await api.post('/turnos/abrir', {
        monto_inicial: Number(montoInicialValor),
      });
      setMontoInicial(null);
      setSaltarConfirmacion(false);
      setAvisoExito('');
      setDecidirTurno(false);
      setTurno(res.data);
    } catch (err) {
      setError(mensajeError(err, 'Error al abrir el turno de caja.'));
    } finally {
      setCargando(false);
    }
  };

  const nombreNegocio = configuracion['nombre_negocio'] || 'CajaPOS';

  return (
    <div
      className="modal d-block"
      style={{
        backgroundColor: 'var(--color-velo)',
      }}
    >
      <div className="modal-dialog modal-lg modal-dialog-centered">
        <div className="modal-content border-0 shadow-lg overflow-hidden" style={{ borderRadius: '14px' }}>
          <div className="row g-0">
            {/* Panel Izquierdo Sobrio Institucional */}
            <div
              className="col-md-5 d-flex flex-column justify-content-between p-4 text-white"
              style={{ backgroundColor: 'var(--color-primario-oscuro)' }}
            >
              <div>
                <div className="small text-uppercase fw-bold opacity-75 mb-1" style={{ letterSpacing: '1px' }}>
                  Sistema de Punto de Venta
                </div>
                {configuracion['logo_archivo'] && (
                  <img src={urlLogo(configuracion['logo_archivo'])} alt="Logo" className="cajapos-logo cajapos-logo-ingreso mb-3" />
                )}
                <h3 className="fw-bold mb-3">{nombreNegocio}</h3>
                <p className="small opacity-75 lh-base">
                  Control transaccional de caja, inventario y proveedores con protección local ante cortes de energía.
                </p>
              </div>

              {/* Indicador en tiempo real del estado del turno en la base de datos */}
              <div className="p-3 rounded" style={{ backgroundColor: 'var(--color-velo-claro)' }}>
                <div className="small fw-bold text-uppercase opacity-75 mb-1">Estado del Sistema</div>
                {turno ? (
                  <div>
                    <span className="badge bg-warning text-dark mb-1">TURNO EN CURSO DETECTADO</span>
                    <div className="small opacity-90">
                      Turno #{numeroTurno(turno)} abierto{' '}
                      {fechaLocalISO(new Date(turno.fecha_apertura)) === fechaLocalISO()
                        ? 'hoy'
                        : `el ${new Date(turno.fecha_apertura).toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'short' })}`}{' '}
                      a las {new Date(turno.fecha_apertura).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
                      {!usuario && ' Al ingresar podrá continuarlo o abrir uno nuevo.'}
                    </div>
                    {carrito.length > 0 && (
                      <div className="small text-warning fw-semibold mt-1">
                        • {carrito.reduce((a, b) => a + b.cantidad, 0)} artículo(s) en espera de cobro restaurados.
                      </div>
                    )}
                  </div>
                ) : (
                  <div>
                    <span className="badge bg-secondary mb-1">CAJA CERRADA</span>
                    <div className="small opacity-90">
                      Inicie sesión con sus credenciales para aperturar un nuevo turno de trabajo.
                    </div>
                  </div>
                )}
              </div>

              <div className="small opacity-50 mt-3">
                SQLite WAL Activo • Operación 100% Local
              </div>
            </div>

            {/* Panel Derecho: Formulario Sobrio de Credenciales o Fondo Inicial */}
            <div className="col-md-7 p-4 p-md-5 bg-body">
              {error && (
                <div className="alert alert-danger py-2 small fw-semibold mb-3">
                  {error}
                </div>
              )}
              {avisoExito && !error && (
                <div className="alert alert-success py-2 small fw-semibold mb-3">
                  <i className="bi bi-check-circle-fill me-1" />
                  {avisoExito}
                </div>
              )}

              {!usuario && restaurandoSesion ? (
                <div className="text-center text-muted py-5">
                  <div className="spinner-border text-primary mb-3" role="status" aria-hidden="true" />
                  <div className="fw-semibold">Recuperando sesión...</div>
                </div>
              ) : usuario && turno && modoCierre ? (
                // key: cada panel se monta de cero (si React reutiliza los campos, el autoenfoque no se aplica)
                <form key="cierre" onSubmit={cerrarParaTurnoNuevo}>
                  <h4 className="fw-bold mb-1">Cerrar turno #{numeroTurno(turno)}</h4>
                  <p className="text-muted small mb-3">
                    Para abrir un turno nuevo, primero se cierra el turno en curso contando el efectivo de la gaveta.
                  </p>
                  <div className="d-flex justify-content-between align-items-center p-3 mb-3 rounded bg-body-secondary">
                    <span className="fw-semibold">Efectivo esperado en caja:</span>
                    <strong className="fs-5 text-primary">
                      {efectivoEsperado === null ? 'Consultando...' : `₡${efectivoEsperado.toLocaleString('es-CR')}`}
                    </strong>
                  </div>
                  <div className="mb-3">
                    <label className="form-label small fw-bold text-uppercase text-muted">Efectivo contado en gaveta (₡)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="form-control form-control-lg fw-bold fs-4"
                      value={efectivoContado}
                      onChange={(e) => setEfectivoContado(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === '-' || e.key === 'e' || e.key === 'E') e.preventDefault();
                      }}
                      autoFocus
                      required
                    />
                    {efectivoContado !== '' && efectivoEsperado !== null && (
                      <div className="small fw-semibold mt-1">
                        Diferencia: ₡{(Number(efectivoContado) - efectivoEsperado).toLocaleString('es-CR')}
                      </div>
                    )}
                  </div>
                  <div className="mb-4">
                    <input
                      type="text"
                      className="form-control form-control-sm"
                      placeholder="Observaciones (opcional)"
                      value={observacionesCierre}
                      onChange={(e) => setObservacionesCierre(e.target.value)}
                    />
                  </div>
                  <div className="d-flex gap-2">
                    <button type="button" className="btn btn-outline-secondary px-3" disabled={cargando} onClick={() => setModoCierre(false)}>
                      Volver
                    </button>
                    <BotonAccion
                      type="submit"
                      className="btn btn-danger btn-lg flex-grow-1 fw-bold"
                      cargando={cargando}
                      textoCargando="Cerrando turno..."
                      textoLento="Generando respaldo, no cierre la ventana..."
                    >
                      Cerrar turno y abrir uno nuevo
                    </BotonAccion>
                  </div>
                </form>
              ) : usuario && turno ? (
                <div key="decision">
                  <h4 className="fw-bold mb-1">Turno en curso</h4>
                  <p className="text-muted mb-3">
                    El turno #{numeroTurno(turno)}
                    {turno.usuario?.nombre ? ` de ${turno.usuario.nombre}` : ''} está abierto desde{' '}
                    {fechaLocalISO(new Date(turno.fecha_apertura)) === fechaLocalISO()
                      ? 'hoy'
                      : `el ${new Date(turno.fecha_apertura).toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'short' })}`}{' '}
                    a las {new Date(turno.fecha_apertura).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.
                  </p>
                  <p className="fw-bold fs-5 mb-4">¿Desea continuar el turno o abrir uno nuevo?</p>
                  <div className="d-grid gap-2">
                    <button type="button" className="btn btn-success btn-lg fw-bold" autoFocus onClick={() => setDecidirTurno(false)}>
                      <i className="bi bi-play-fill me-1" />Sí, continuar
                    </button>
                    <button type="button" className="btn btn-outline-danger fw-bold" onClick={iniciarCierreParaTurnoNuevo}>
                      <i className="bi bi-arrow-repeat me-1" />No, hacer turno nuevo
                    </button>
                  </div>
                </div>
              ) : !usuario ? (
                <form key="login" onSubmit={handleLogin} autoComplete="off">
                  <h4 className="fw-bold mb-1">Iniciar Sesión</h4>
                  <p className="text-muted small mb-4">
                    Ingrese sus credenciales de operador para desbloquear la terminal.
                  </p>

                  <div className="mb-3">
                    <label className="form-label small fw-bold text-uppercase text-muted">
                      Nombre de Usuario
                    </label>
                    <input
                      type="text"
                      name="cajapos-usuario"
                      className="form-control form-control-lg"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Usuario"
                      // El usuario del ingreso anterior queda seleccionado: lo que se escriba lo reemplaza
                      onFocus={(e) => e.target.select()}
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      autoFocus
                      required
                    />
                  </div>

                  <div className="mb-4">
                    <label className="form-label small fw-bold text-uppercase text-muted">
                      Contraseña
                    </label>
                    {/* Texto enmascarado en vez de type="password": así Edge no autocompleta
                        la contraseña guardada de otro cajero (causa de "contraseña incorrecta") */}
                    <input
                      ref={passwordRef}
                      type="text"
                      name="cajapos-clave"
                      className="form-control form-control-lg cajapos-clave"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      onKeyDown={revisarTeclado}
                      onKeyUp={(e) => setBloqMayus(e.getModifierState('CapsLock'))}
                      placeholder="••••••••"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      required
                    />
                    {bloqMayus && (
                      <div className="small fw-semibold text-warning-emphasis mt-1">
                        <i className="bi bi-capslock-fill me-1" />Bloq Mayús está activado.
                      </div>
                    )}
                    {avisoNumerico && (
                      <div className="small fw-semibold text-warning-emphasis mt-1">
                        <i className="bi bi-exclamation-triangle-fill me-1" />Bloq Num está apagado: el teclado numérico no escribe números.
                      </div>
                    )}
                  </div>

                  <BotonAccion
                    type="submit"
                    className="btn btn-primary btn-lg w-100 fw-bold py-2"
                    cargando={cargando}
                    textoCargando="Verificando..."
                  >
                    Ingresar al Sistema
                  </BotonAccion>
                </form>
              ) : (
                <form key="apertura" onSubmit={handleAbrirTurno}>
                  <div className="d-flex justify-content-between align-items-center mb-2">
                    <h4 className="fw-bold mb-0">Apertura de Nuevo Turno</h4>
                    <span className="badge bg-secondary">{usuario.nombre}</span>
                  </div>
                  <p className="text-muted small mb-4">
                    No hay un turno abierto actualmente. Digite el efectivo inicial en gaveta para iniciar las operaciones del día.
                  </p>

                  <div className="mb-4">
                    <label className="form-label small fw-bold text-uppercase text-muted">
                      Fondo Inicial en Caja (₡)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="form-control form-control-lg fw-bold fs-4"
                      value={montoInicialValor}
                      onChange={(e) => setMontoInicial(e.target.value)}
                      autoFocus
                      required
                    />
                  </div>

                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-outline-secondary px-3"
                      onClick={() => {
                        api.post('/auth/logout').catch(() => {});
                        setUsuario(null);
                      }}
                    >
                      Volver
                    </button>
                    <BotonAccion
                      type="submit"
                      className="btn btn-success btn-lg flex-grow-1 fw-bold"
                      cargando={cargando}
                      textoCargando="Abriendo caja..."
                    >
                      Confirmar y Abrir Turno
                    </BotonAccion>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

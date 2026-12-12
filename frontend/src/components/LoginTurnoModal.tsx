import React, { useState, useEffect, useRef } from 'react';
import { usePos } from '../context/PosContext';
import { api, setAuthToken, mensajeError, urlLogo } from '../api/client';
import { BotonAccion } from './BotonAccion';
import { fechaLocalISO } from '../utils/fechaLocal';
import { numeroTurno } from '../utils/ticket';
import { CuadreCaja, DejarEnCaja } from './CuadreCaja';
import { datosDejado, dejadoInvalido } from '../utils/dejadoCaja';
import { AsistenteInicial } from './AsistenteInicial';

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
  const [dejarEnCaja, setDejarEnCaja] = useState('');
  const [observacionesCierre, setObservacionesCierre] = useState('');
  const [saltarConfirmacion, setSaltarConfirmacion] = useState(false);
  const [avisoExito, setAvisoExito] = useState('');

  // Efectivo que dejó en caja el último turno cerrado (null: no hay turno anterior)
  const [dejadoAnterior, setDejadoAnterior] = useState<number | null>(null);
  const montoInicialValor =
    montoInicial ?? (dejadoAnterior !== null ? String(dejadoAnterior) : configuracion['fondo_inicial_sugerido'] ?? '10000');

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
    // La apertura arranca con lo que dejó el turno anterior; sin respuesta, con el fondo sugerido
    api
      .get('/turnos/activo')
      .then((res) => {
        const dejado = res.data.efectivo_dejado_anterior;
        if (!cancelado) setDejadoAnterior(dejado === null || dejado === undefined ? null : Number(dejado));
      })
      .catch(() => {
        if (!cancelado) setDejadoAnterior(null);
      });
    return () => {
      cancelado = true;
    };
  }, [mostrandoApertura]);

  // Hora y fecha grandes en la franja superior
  const [ahora, setAhora] = useState(() => new Date());
  const mostrandoPantalla = !(usuario && turno && !decidirTurno);
  useEffect(() => {
    if (!mostrandoPantalla) return;
    const t = window.setInterval(() => setAhora(new Date()), 20000);
    return () => window.clearInterval(t);
  }, [mostrandoPantalla]);

  // Al decidir si se continúa el turno: cuánto se ha vendido y cuánto efectivo debería haber
  const [resumenTurno, setResumenTurno] = useState<{ tickets: number; vendido: number; efectivo: number } | null>(null);
  const idTurnoADecidir = usuario && turno && decidirTurno ? turno.id : null;
  useEffect(() => {
    if (idTurnoADecidir === null) return;
    let cancelado = false;
    api
      .get(`/turnos/${idTurnoADecidir}/resumen`)
      .then((res) => {
        if (cancelado) return;
        setResumenTurno({
          tickets: Number(res.data.estadisticas?.cantidad_tickets ?? 0),
          vendido: Number(res.data.ventas_totales ?? 0),
          efectivo: Number(res.data.gaveta_efectivo?.efectivo_esperado ?? 0),
        });
      })
      .catch(() => {
        if (!cancelado) setResumenTurno(null);
      });
    return () => {
      cancelado = true;
    };
  }, [idTurnoADecidir]);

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
      if (turnoAbierto === undefined) {
        setAuthToken(null);
        setError('No se pudieron cargar los datos de la caja desde el servidor. Intente ingresar de nuevo.');
        return;
      }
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
    setDejarEnCaja('');
    setEfectivoEsperado(null);
    api
      .get(`/turnos/${turno.id}/efectivo`)
      .then((res) => setEfectivoEsperado(Number(res.data.efectivo_disponible)))
      .catch(() => setEfectivoEsperado(null));
  };

  const cerrarParaTurnoNuevo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!turno || cargando || dejadoInvalido(efectivoContado === '' ? null : Number(efectivoContado), dejarEnCaja)) return;
    setError('');
    setCargando(true);
    try {
      const res = await api.post(
        `/turnos/${turno.id}/cerrar`,
        {
          total_efectivo_contado: Number(efectivoContado),
          ...datosDejado(dejarEnCaja),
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
      setDejarEnCaja('');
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

  // Instalación nueva: hasta completar el asistente no se puede abrir turno
  const asistentePendiente = configuracion['asistente_completado'] === '0';
  const mostrarAsistente = asistentePendiente && usuario?.rol === 'admin';
  const nombreNegocio = configuracion['nombre_negocio'] || 'CajaPOS';
  const fondoSugerido = configuracion['fondo_inicial_sugerido'] || '10000';
  const sumarAlFondo = (monto: number) => setMontoInicial(String((Number(montoInicialValor) || 0) + monto));
  const hora = (fecha: string | Date) => new Date(fecha).toLocaleTimeString('es-CR', { hour: '2-digit', minute: '2-digit' });
  const diaApertura = (fecha: string) =>
    fechaLocalISO(new Date(fecha)) === fechaLocalISO()
      ? 'hoy'
      : `el ${new Date(fecha).toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'short' })}`;

  return (
    <div className="cajapos-ingreso">
      <header className="cajapos-ingreso-franja">
        <div className="cajapos-ingreso-marca">
          <div className="cajapos-riel-marca">
            {configuracion['logo_archivo'] ? (
              <img src={urlLogo(configuracion['logo_archivo'])} alt="" className="cajapos-logo" />
            ) : (
              <i className="bi bi-shop" aria-hidden="true" />
            )}
          </div>
          <div>
            <h1>{mostrarAsistente ? 'Configuración inicial' : asistentePendiente ? 'CajaPOS' : nombreNegocio}</h1>
            <p>{mostrarAsistente ? 'Cinco pasos, menos de dos minutos' : 'Punto de venta'}</p>
          </div>
        </div>
        <div className="cajapos-ingreso-reloj">
          <b className="num">{hora(ahora)}</b>
          {ahora.toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
      </header>

      <div className="cajapos-ingreso-centro">
        {mostrarAsistente ? (
          <AsistenteInicial />
        ) : (
        <>
        <ol className="cajapos-pasos" aria-label="Pasos para empezar a vender">
          <li className={usuario ? 'is-hecho' : 'is-actual'} aria-current={usuario ? undefined : 'step'}>
            <i>{usuario ? <span className="bi bi-check-lg" aria-hidden="true" /> : 1}</i>
            {usuario ? usuario.nombre.split(' ')[0] : 'Ingresar'}
          </li>
          <li className={usuario ? 'is-actual' : ''} aria-current={usuario ? 'step' : undefined}>
            <i>2</i>{asistentePendiente ? 'Configurar la caja' : 'Turno'}
          </li>
        </ol>

        <div className="cajapos-hoja">
          {error && <div className="alert alert-danger py-2 small fw-semibold mb-3">{error}</div>}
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
              <h2>Cerrar turno {numeroTurno(turno)}</h2>
              <p className="cajapos-hoja-sub">Para abrir un turno nuevo, primero cuente el efectivo de la gaveta.</p>
              <CuadreCaja esperado={efectivoEsperado} contado={efectivoContado} alCambiar={setEfectivoContado} />
              <DejarEnCaja contado={efectivoContado === '' ? null : Number(efectivoContado)} dejar={dejarEnCaja} alCambiar={setDejarEnCaja} />
              <input
                type="text"
                className="form-control mb-3"
                placeholder="Observaciones (opcional)"
                aria-label="Observaciones"
                value={observacionesCierre}
                onChange={(e) => setObservacionesCierre(e.target.value)}
              />
              <div className="cajapos-hoja-botones">
                <button type="button" className="btn btn-outline-secondary" disabled={cargando} onClick={() => setModoCierre(false)}>
                  Volver
                </button>
                <BotonAccion
                  type="submit"
                  className="btn btn-primary cajapos-btn-grande"
                  cargando={cargando}
                  textoCargando="Cerrando turno..."
                >
                  Cerrar y abrir uno nuevo<kbd>Enter</kbd>
                </BotonAccion>
              </div>
            </form>
          ) : usuario && turno ? (
            <div key="decision">
              <h2>Turno {numeroTurno(turno)} en curso</h2>
              <p className="cajapos-hoja-sub">
                Lo abrió {turno.usuario?.nombre ?? 'otro usuario'} {diaApertura(turno.fecha_apertura)} a las {hora(turno.fecha_apertura)}
              </p>
              <dl className="cajapos-resumen-turno">
                <div><dt>Ventas</dt><dd className="num">{resumenTurno ? resumenTurno.tickets : '…'}</dd></div>
                <div><dt>Vendido</dt><dd className="num">{resumenTurno ? `₡${resumenTurno.vendido.toLocaleString('es-CR')}` : '…'}</dd></div>
                <div><dt>Efectivo en caja</dt><dd className="num">{resumenTurno ? `₡${resumenTurno.efectivo.toLocaleString('es-CR')}` : '…'}</dd></div>
              </dl>
              {carrito.length > 0 && (
                <div className="cajapos-venta-pendiente" role="status">
                  <div>
                    <b>Venta sin terminar</b>
                    <span className="num">
                      {carrito.reduce((a, i) => a + i.cantidad, 0)} artículos · ₡{carrito.reduce((a, i) => a + i.subtotal, 0).toLocaleString('es-CR')}
                    </span>
                    <small>Al continuar se recupera tal como quedó.</small>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary"
                    onClick={() => {
                      limpiarCarrito();
                      // El botón desaparece: Enter debe seguir continuando el turno
                      document.querySelector<HTMLButtonElement>('.cajapos-hoja .btn-primary')?.focus();
                    }}
                  >
                    Descartar esa venta
                  </button>
                </div>
              )}
              <div className="d-grid gap-2">
                <button type="button" className="btn btn-primary cajapos-btn-grande" autoFocus onClick={() => setDecidirTurno(false)}>
                  Continuar este turno<kbd>Enter</kbd>
                </button>
                <button type="button" className="btn btn-outline-secondary cajapos-btn-grande" onClick={iniciarCierreParaTurnoNuevo}>
                  Cerrar este turno y abrir uno nuevo
                </button>
              </div>
            </div>
          ) : !usuario ? (
            <form key="login" onSubmit={handleLogin} autoComplete="off">
              {asistentePendiente ? (
                <>
                  <h2>Bienvenido a CajaPOS</h2>
                  <p className="cajapos-hoja-sub">
                    Para empezar, ingrese con el administrador: usuario <b>admin</b>, contraseña temporal <b>admin123</b>. En unos pasos va a
                    elegir una contraseña nueva.
                  </p>
                </>
              ) : (
                <>
                  <h2>Ingresar a la caja</h2>
                  <p className="cajapos-hoja-sub">Use su usuario y contraseña.</p>
                </>
              )}

              <label className="form-label fw-bold" htmlFor="ingreso-usuario">Usuario</label>
              <div className="cajapos-campo mb-3">
                <i className="bi bi-person" aria-hidden="true" />
                <input
                  id="ingreso-usuario"
                  type="text"
                  name="cajapos-usuario"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  // El usuario del ingreso anterior queda seleccionado: lo que se escriba lo reemplaza
                  onFocus={(e) => e.target.select()}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  autoFocus
                  required
                />
              </div>

              <label className="form-label fw-bold" htmlFor="ingreso-clave">Contraseña</label>
              <div className="cajapos-campo">
                <i className="bi bi-key" aria-hidden="true" />
                {/* Texto enmascarado en vez de type="password": así Edge no autocompleta
                    la contraseña guardada de otro cajero (causa de "contraseña incorrecta") */}
                <input
                  id="ingreso-clave"
                  ref={passwordRef}
                  type="text"
                  name="cajapos-clave"
                  className="cajapos-clave"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={revisarTeclado}
                  onKeyUp={(e) => setBloqMayus(e.getModifierState('CapsLock'))}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  required
                />
              </div>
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

              <BotonAccion type="submit" className="btn btn-primary cajapos-btn-grande w-100 mt-4" cargando={cargando} textoCargando="Verificando...">
                Ingresar<kbd>Enter</kbd>
              </BotonAccion>
            </form>
          ) : asistentePendiente ? (
            <div key="pendiente">
              <h2>La caja todavía no está configurada</h2>
              <p className="cajapos-hoja-sub">Pida al administrador que ingrese y complete la configuración inicial. Después podrá abrir el turno.</p>
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => {
                  api.post('/auth/logout').catch(() => {});
                  setUsuario(null);
                }}
              >
                Salir
              </button>
            </div>
          ) : (
            <form key="apertura" onSubmit={handleAbrirTurno}>
              <h2>Abrir turno</h2>
              <p className="cajapos-hoja-sub">Cuente el efectivo con el que empieza la gaveta.</p>

              <label className="form-label fw-bold" htmlFor="fondo-inicial">Fondo inicial</label>
              <div className="cajapos-campo is-grande mb-2">
                <span aria-hidden="true">₡</span>
                <input
                  id="fondo-inicial"
                  type="number"
                  min="0"
                  step="any"
                  className="num"
                  value={montoInicialValor}
                  onChange={(e) => setMontoInicial(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              {dejadoAnterior !== null &&
                (Number(montoInicialValor) === dejadoAnterior ? (
                  <p className="small text-muted mb-2">Es lo que dejó en caja el turno anterior.</p>
                ) : (
                  <div className="alert alert-warning py-2 mb-2 small fw-semibold" role="status">
                    Distinto a lo que dejó en caja el turno anterior (₡{dejadoAnterior.toLocaleString('es-CR')}). La diferencia quedará como
                    alerta en el corte del día.
                  </div>
                ))}
              <div className="cajapos-chips mb-4">
                {dejadoAnterior !== null && (
                  <button type="button" onClick={() => setMontoInicial(String(dejadoAnterior))}>
                    Lo dejado ₡{dejadoAnterior.toLocaleString('es-CR')}
                  </button>
                )}
                <button type="button" onClick={() => setMontoInicial(fondoSugerido)}>
                  Usar sugerido ₡{Number(fondoSugerido).toLocaleString('es-CR')}
                </button>
                {[1000, 5000, 10000].map((m) => (
                  <button key={m} type="button" onClick={() => sumarAlFondo(m)}>
                    + ₡{m.toLocaleString('es-CR')}
                  </button>
                ))}
                <button type="button" onClick={() => setMontoInicial('0')}>Borrar</button>
              </div>

              <div className="cajapos-hoja-botones">
                <button
                  type="button"
                  className="btn btn-outline-secondary"
                  onClick={() => {
                    api.post('/auth/logout').catch(() => {});
                    setUsuario(null);
                  }}
                >
                  Volver
                </button>
                <BotonAccion type="submit" className="btn btn-primary cajapos-btn-grande" cargando={cargando} textoCargando="Abriendo caja...">
                  Abrir turno y vender<kbd>Enter</kbd>
                </BotonAccion>
              </div>
            </form>
          )}
        </div>
        </>
        )}
      </div>

      <footer className="cajapos-ingreso-estado">
        {asistentePendiente ? (
          <>
            <span className="cajapos-pastilla is-alerta">Configuración inicial pendiente</span>
            <span>No se puede vender hasta completarla.</span>
          </>
        ) : turno ? (
          <>
            <span className="cajapos-pastilla is-abierta">Turno {numeroTurno(turno)} abierto</span>
            <span>Desde {diaApertura(turno.fecha_apertura)} a las {hora(turno.fecha_apertura)}</span>
            {!usuario && <span>Al ingresar podrá continuarlo o abrir uno nuevo.</span>}
            {carrito.length > 0 && (
              <span className="text-warning-emphasis fw-semibold">
                Hay {carrito.reduce((a, b) => a + b.cantidad, 0)} artículos de una venta sin cobrar
              </span>
            )}
          </>
        ) : (
          <>
            <span className="cajapos-pastilla">Caja cerrada</span>
            <span>
              {ultimoCierre?.fecha_cierre
                ? `Último cierre: turno ${numeroTurno(ultimoCierre)} ${diaApertura(ultimoCierre.fecha_cierre)} a las ${hora(ultimoCierre.fecha_cierre)}`
                : 'Al ingresar podrá abrir el turno.'}
            </span>
          </>
        )}
        <span className="ms-auto">Datos guardados en esta computadora</span>
      </footer>
    </div>
  );
};

import React, { useState, useEffect } from 'react';
import { PosProvider, usePos } from './context/PosContext';
import { LoginTurnoModal } from './components/LoginTurnoModal';
import { ModuloVentas } from './components/ModuloVentas';
import { ModuloClientes } from './components/ModuloClientes';
import { ModuloProductosInventario } from './components/ModuloProductosInventario';
import { ModuloProveedores } from './components/ModuloProveedores';
import { ModuloCorteReportes } from './components/ModuloCorteReportes';
import { ModuloConfiguracion } from './components/ModuloConfiguracion';
import { api, mensajeError, urlLogo } from './api/client';
import { BotonAccion } from './components/BotonAccion';
import { CuadreCaja, DejarEnCaja } from './components/CuadreCaja';
import { datosDejado, dejadoInvalido } from './utils/dejadoCaja';
import { fechaLocalISO } from './utils/fechaLocal';
import { numeroTurno } from './utils/ticket';

const MainLayout: React.FC = () => {
  const { usuario, setUsuario, turno, setTurno, limpiarCarrito, configuracion } = usePos();

  // Con sesión iniciada, cerrar la ventana (X o Alt+F4) pide confirmación al navegador.
  // Edge/Chrome no permiten un texto propio: muestran "¿Quieres salir de este sitio?".
  useEffect(() => {
    if (!usuario) return;
    const confirmarCierre = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', confirmarCierre);
    return () => window.removeEventListener('beforeunload', confirmarCierre);
  }, [usuario]);
  const [moduloActivo, setModuloActivo] = useState<'ventas' | 'clientes' | 'productos_inventario' | 'proveedores' | 'corte' | 'config'>('ventas');

  // Estados para el modal del botón "Salir" (Cierre de Turno y Salida del Sistema)
  const [modalSalir, setModalSalir] = useState(false);
  const [efectivoEsperadoSalir, setEfectivoEsperadoSalir] = useState<number>(0);
  const [efectivoContadoSalir, setEfectivoContadoSalir] = useState('');
  const [dejarSalir, setDejarSalir] = useState('');
  const [observacionesSalir, setObservacionesSalir] = useState('');
  const [cerrandoCaja, setCerrandoCaja] = useState(false);
  const [abriendoSalir, setAbriendoSalir] = useState(false);
  const [errorSalir, setErrorSalir] = useState<string | null>(null);

  const clientesVisible = (configuracion['modulo_clientes_activo'] ?? '1') === '1';

  // Si la sesión cambia, se desactiva Clientes o un admin se degrada a cajero, volver a Ventas sin loops de render.
  const [hoyIso, setHoyIso] = useState(() => fechaLocalISO());
  useEffect(() => {
    const t = window.setInterval(() => {
      const actual = fechaLocalISO();
      setHoyIso((prev) => (prev === actual ? prev : actual));
    }, 5 * 60 * 1000);
    return () => window.clearInterval(t);
  }, []);

  const moduloVisible =
    !usuario
      ? 'ventas'
      : moduloActivo === 'clientes' && !clientesVisible
      ? 'ventas'
      : moduloActivo === 'config' && usuario.rol !== 'admin'
      ? 'ventas'
      : moduloActivo;

  // Turno abierto desde un día anterior: se recomienda cerrarlo para que el corte
  // del día y los respaldos de cierre queden al día.
  const turnoDeOtroDia =
    !!turno?.fecha_apertura && fechaLocalISO(new Date(turno.fecha_apertura)) !== hoyIso;
  const diasTurnoAbierto = turnoDeOtroDia
    ? Math.max(
        1,
        Math.round(
          (Date.parse(hoyIso) - Date.parse(fechaLocalISO(new Date(turno!.fecha_apertura)))) / 86400000
        )
      )
    : 0;

  useEffect(() => {
    const handleNavKeys = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modalSalir && !cerrandoCaja) {
        setModalSalir(false);
        return;
      }
      // F1-F4 no escriben texto: funcionan aunque el cursor esté en el buscador de Ventas.
      // Con una ventana abierta (cobro, entrada, etc.) se ignoran para no salir a mitad de una operación.
      if (modalSalir || document.querySelector('.modal.d-block')) {
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        setModuloActivo('ventas');
      } else if (e.key === 'F2' && clientesVisible) {
        e.preventDefault();
        setModuloActivo('clientes');
      } else if (e.key === 'F3') {
        e.preventDefault();
        setModuloActivo('productos_inventario');
      } else if (e.key === 'F4') {
        e.preventDefault();
        setModuloActivo('proveedores');
      }
    };
    window.addEventListener('keydown', handleNavKeys);
    return () => window.removeEventListener('keydown', handleNavKeys);
  }, [clientesVisible, modalSalir, cerrandoCaja]);

  // Se aplica al instante y se guarda en segundo plano; si el servidor falla se revierte
  const alternarModo = async () => {
    if (!usuario) return;
    const anterior = usuario;
    const tema_preferido = usuario.tema_preferido === 'dark' ? 'light' : 'dark';
    setUsuario({ ...usuario, tema_preferido });
    try {
      await api.put('/auth/preferencias', { tema_preferido });
    } catch (err) {
      setUsuario(anterior);
      alert(mensajeError(err, 'No se pudo guardar el modo de color.'));
    }
  };

  const abrirModalSalir = async () => {
    if (abriendoSalir) return;
    if (!turno) {
      await api.post('/auth/logout').catch(() => {});
      setUsuario(null);
      return;
    }
    setAbriendoSalir(true);
    try {
      // Consulta liviana: solo el efectivo esperado, no el corte completo
      const res = await api.get(`/turnos/${turno.id}/efectivo`);
      setEfectivoEsperadoSalir(Number(res.data.efectivo_disponible || 0));
      setEfectivoContadoSalir('');
      setDejarSalir('');
      setObservacionesSalir('');
      setErrorSalir(null);
      setModalSalir(true);
    } catch (e) {
      alert(mensajeError(e, 'No se pudo obtener el efectivo esperado en caja.'));
    } finally {
      setAbriendoSalir(false);
    }
  };

  const confirmarSalidaYCierre = async (e: React.FormEvent) => {
    e.preventDefault();
    const contadoSalir = efectivoContadoSalir === '' ? null : Number(efectivoContadoSalir);
    if (!turno || cerrandoCaja || dejadoInvalido(contadoSalir, dejarSalir)) return;
    setErrorSalir(null);
    setCerrandoCaja(true);
    try {
      await api.post(
        `/turnos/${turno.id}/cerrar`,
        {
          total_efectivo_contado: Number(efectivoContadoSalir),
          ...datosDejado(dejarSalir),
          observaciones: observacionesSalir || 'Cierre de turno desde botón Salir',
        },
        { timeout: 60000 }
      );

      limpiarCarrito();
      setModalSalir(false);
      await api.post('/auth/logout').catch(() => {});
      setTurno(null);
      setUsuario(null);
      setModuloActivo('ventas');

      alert('Turno cerrado correctamente.\nEl respaldo de la base de datos se guarda en segundo plano.');
    } catch (err) {
      setErrorSalir(mensajeError(err, 'Error al cerrar el turno.'));
    } finally {
      setCerrandoCaja(false);
    }
  };

  const modulos = [
    { id: 'ventas', nombre: 'Ventas', titulo: 'Ventas', icono: 'bi-cart3', tecla: 'F1', visible: true },
    { id: 'clientes', nombre: 'Clientes', titulo: 'Clientes y fiados', icono: 'bi-people', tecla: 'F2', visible: clientesVisible },
    { id: 'productos_inventario', nombre: 'Productos', titulo: 'Productos e inventario', icono: 'bi-box-seam', tecla: 'F3', visible: true },
    { id: 'proveedores', nombre: 'Proveedores', titulo: 'Proveedores', icono: 'bi-truck', tecla: 'F4', visible: true },
    { id: 'corte', nombre: 'Corte', titulo: 'Corte y reportes', icono: 'bi-cash-coin', tecla: null, visible: true },
    { id: 'config', nombre: 'Ajustes', titulo: 'Configuración', icono: 'bi-sliders', tecla: null, visible: usuario?.rol === 'admin' },
  ] as const;

  const iniciales = (usuario?.nombre ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  return (
    <div className="cajapos-app">
      <LoginTurnoModal />

      <nav className="cajapos-riel no-print" aria-label="Módulos">
        <div className="cajapos-riel-marca" title={configuracion['nombre_negocio'] || 'CajaPOS'}>
          {configuracion['logo_archivo'] ? (
            <img src={urlLogo(configuracion['logo_archivo'])} alt={configuracion['nombre_negocio'] || 'Logo'} className="cajapos-logo" />
          ) : (
            <i className="bi bi-shop" aria-hidden="true" />
          )}
        </div>

        {modulos
          .filter((m) => m.visible)
          .map((m) => (
            <button
              key={m.id}
              type="button"
              className={`cajapos-riel-item${moduloVisible === m.id ? ' is-activo' : ''}`}
              aria-current={moduloVisible === m.id ? 'page' : undefined}
              title={m.tecla ? `${m.titulo} (${m.tecla})` : m.titulo}
              onClick={() => setModuloActivo(m.id)}
            >
              <i className={`bi ${m.icono}`} aria-hidden="true" />
              <span>{m.nombre}</span>
              {m.tecla && <kbd>{m.tecla}</kbd>}
            </button>
          ))}

        {usuario && (
          <div className="cajapos-riel-pie">
            <button
              type="button"
              className="cajapos-riel-modo"
              onClick={alternarModo}
              title={usuario.tema_preferido === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              aria-label={usuario.tema_preferido === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              <i className={`bi ${usuario.tema_preferido === 'dark' ? 'bi-sun' : 'bi-moon-stars'}`} />
            </button>
            <div className="cajapos-avatar" title={`${usuario.nombre} (${usuario.rol})`} aria-hidden="true">
              {iniciales}
            </div>
            <span className="cajapos-riel-usuario">{usuario.nombre.split(' ')[0]}</span>
            <BotonAccion className="btn btn-sm cajapos-riel-salir" onClick={abrirModalSalir} cargando={abriendoSalir} textoCargando="Salir">
              Salir
            </BotonAccion>
          </div>
        )}
      </nav>

      <div className="cajapos-contenido">
        {usuario && turnoDeOtroDia && moduloActivo !== 'corte' && (
          <div className="cajapos-franja-turno no-print">
            <i className="bi bi-clock-history fs-5" />
            <span>
              El turno #{numeroTurno(turno!)} está abierto desde el{' '}
              <strong>
                {new Date(turno!.fecha_apertura).toLocaleDateString('es-CR', { weekday: 'long', day: 'numeric', month: 'short' })}
              </strong>{' '}
              ({diasTurnoAbierto === 1 ? 'ayer' : `hace ${diasTurnoAbierto} días`}). Se recomienda cerrar el turno al final de cada día.
            </span>
            <button className="btn btn-sm btn-warning fw-bold ms-auto" onClick={() => setModuloActivo('corte')}>
              <i className="bi bi-scissors me-1" />Ir al corte
            </button>
          </div>
        )}

        <main>
          {moduloVisible === 'ventas' && <ModuloVentas />}
          {moduloVisible === 'clientes' && <ModuloClientes />}
          {moduloVisible === 'productos_inventario' && <ModuloProductosInventario />}
          {moduloVisible === 'proveedores' && <ModuloProveedores />}
          {moduloVisible === 'corte' && <ModuloCorteReportes />}
          {moduloVisible === 'config' && <ModuloConfiguracion />}
        </main>
      </div>

      {/* Botón "Salir": se cuenta el efectivo y se cierra el turno */}
      {modalSalir && turno && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered modal-lg">
            <form className="modal-content cajapos-modal" onSubmit={confirmarSalidaYCierre}>
              <div className="cajapos-modal-cab">
                <h2>Cerrar turno {numeroTurno(turno)} y salir</h2>
                <button type="button" className="cajapos-modal-cerrar" disabled={cerrandoCaja} onClick={() => setModalSalir(false)} aria-label="Cancelar">
                  <kbd>Esc</kbd>
                </button>
              </div>
              <div className="cajapos-modal-cuerpo">
                {errorSalir && <div className="alert alert-danger fw-semibold py-2">{errorSalir}</div>}
                <CuadreCaja esperado={efectivoEsperadoSalir} contado={efectivoContadoSalir} alCambiar={setEfectivoContadoSalir} />
                <DejarEnCaja contado={efectivoContadoSalir === '' ? null : Number(efectivoContadoSalir)} dejar={dejarSalir} alCambiar={setDejarSalir} />
                <input
                  type="text"
                  className="form-control mb-3"
                  placeholder="Observaciones (opcional)"
                  aria-label="Observaciones del turno"
                  value={observacionesSalir}
                  onChange={(e) => setObservacionesSalir(e.target.value)}
                />
                <div className="cajapos-hoja-botones">
                  <button type="button" className="btn btn-outline-secondary" disabled={cerrandoCaja} onClick={() => setModalSalir(false)}>
                    Cancelar<kbd className="ms-2">Esc</kbd>
                  </button>
                  <BotonAccion
                    type="submit"
                    className="btn btn-primary cajapos-btn-grande"
                    cargando={cerrandoCaja}
                    textoCargando="Cerrando y respaldando..."
                  >
                    Cerrar turno y salir<kbd>Enter</kbd>
                  </BotonAccion>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default function App() {
  return (
    <PosProvider>
      <MainLayout />
    </PosProvider>
  );
}

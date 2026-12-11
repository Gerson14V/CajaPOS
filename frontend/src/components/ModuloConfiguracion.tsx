import React, { useState, useEffect, useEffectEvent, useCallback, useRef } from 'react';
import { usePos } from '../context/PosContext';
import { api, mensajeError, urlLogo } from '../api/client';
import { Usuario } from '../types/models';
import { imprimirTicket } from '../utils/ticket';
import { sonidos } from '../utils/sonidos';
import { aplicarTema, TEMA_POR_DEFECTO, TEMAS } from '../utils/tema';
import { BotonAccion } from './BotonAccion';
import { ProductosCsv } from './ProductosCsv';

type SeccionConfig =
  | 'opciones_habilitadas'
  | 'cajeros'
  | 'base_datos'
  | 'logotipo'
  | 'tema'
  | 'ticket'
  | 'formas_pago'
  | 'corte'
  | 'impresora'
  | 'lector'
  | 'cajon'
  | 'respaldo'
  | 'productos_csv';

// Menú de Ajustes: grupos y secciones (los ids son los de cada bloque de abajo)
const MENU_AJUSTES: { grupo: string; secciones: { id: SeccionConfig; nombre: string; icono: string }[] }[] = [
  {
    grupo: 'Negocio',
    secciones: [
      { id: 'logotipo', nombre: 'Datos y logo', icono: 'bi-shop' },
      { id: 'tema', nombre: 'Tema de color', icono: 'bi-palette' },
      { id: 'ticket', nombre: 'Tiquete', icono: 'bi-receipt' },
    ],
  },
  {
    grupo: 'Caja',
    secciones: [
      { id: 'formas_pago', nombre: 'Formas de pago y crédito', icono: 'bi-credit-card' },
      { id: 'corte', nombre: 'Corte de caja', icono: 'bi-scissors' },
      { id: 'opciones_habilitadas', nombre: 'Módulos y opciones', icono: 'bi-toggles' },
    ],
  },
  {
    grupo: 'Equipos',
    secciones: [
      { id: 'impresora', nombre: 'Impresora', icono: 'bi-printer' },
      { id: 'lector', nombre: 'Lector de códigos', icono: 'bi-upc-scan' },
      { id: 'cajon', nombre: 'Cajón de dinero', icono: 'bi-inbox' },
    ],
  },
  {
    grupo: 'Usuarios y datos',
    secciones: [
      { id: 'cajeros', nombre: 'Cajeros', icono: 'bi-people' },
      { id: 'respaldo', nombre: 'Respaldos', icono: 'bi-floppy' },
      { id: 'productos_csv', nombre: 'Productos CSV', icono: 'bi-filetype-csv' },
      { id: 'base_datos', nombre: 'Base de datos', icono: 'bi-database' },
    ],
  },
];

// Secciones que no usan el formulario general (tienen sus propios botones o solo información)
const SIN_GUARDAR: SeccionConfig[] = ['cajeros', 'base_datos', 'productos_csv', 'cajon'];
// Claves que se actualizan fuera del formulario general (logo, respaldos, asistente)
const CLAVES_SOLO_LECTURA = new Set(['logo_archivo', 'ultimo_respaldo', 'ultimo_respaldo_diario', 'asistente_completado', 'excel_diario_estado']);

interface UltimoRespaldo {
  fecha: string;
  ruta_local?: string;
  copiado_usb?: boolean;
  error?: string;
}

// El comando del Excel diario guarda su resultado en excel_diario_estado (JSON)
interface EstadoExcelDiario {
  estado: 'ok' | 'aviso' | 'pendiente' | 'error';
  ruta: string;
  fecha: string;
  mensaje: string;
}

const leerEstadoExcel = (valor?: string): EstadoExcelDiario | null => {
  try {
    return valor ? (JSON.parse(valor) as EstadoExcelDiario) : null;
  } catch {
    return null;
  }
};

// El comando de respaldo guarda su resultado en la clave ultimo_respaldo (JSON)
const leerUltimoRespaldo = (valor?: string): UltimoRespaldo | null => {
  try {
    return valor ? (JSON.parse(valor) as UltimoRespaldo) : null;
  } catch {
    return null;
  }
};

export const ModuloConfiguracion: React.FC = () => {
  const { configuracion, recargarCatalogos, usuario: usuarioActual, setUsuario } = usePos();
  const [seccionActiva, setSeccionActiva] = useState<SeccionConfig>('logotipo');
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [formConfig, setFormConfig] = useState<Record<string, string>>(configuracion);
  const [mensaje, setMensaje] = useState<{ tipo: 'success' | 'danger'; texto: string } | null>(null);

  const [nombre, setNombre] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rol, setRol] = useState<'admin' | 'cajero'>('cajero');
  const [guardandoConfig, setGuardandoConfig] = useState(false);
  const [creandoUsuario, setCreandoUsuario] = useState(false);
  const [procesandoUsuarioId, setProcesandoUsuarioId] = useState<number | null>(null);
  const [respaldando, setRespaldando] = useState(false);
  const [ultimoRespaldo, setUltimoRespaldo] = useState(() => leerUltimoRespaldo(configuracion['ultimo_respaldo']));
  const [generandoExcel, setGenerandoExcel] = useState(false);
  const [estadoExcel, setEstadoExcel] = useState(() => leerEstadoExcel(configuracion['excel_diario_estado']));
  const [subiendoLogo, setSubiendoLogo] = useState(false);
  const [editandoUsuario, setEditandoUsuario] = useState<Usuario | null>(null);
  const [editNombre, setEditNombre] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [errorEdicionUsuario, setErrorEdicionUsuario] = useState<string | null>(null);
  const montadoRef = useRef(true);

  useEffect(() => {
    montadoRef.current = true;
    return () => {
      montadoRef.current = false;
    };
  }, []);

  const cargarUsuarios = useCallback(async () => {
    try {
      const res = await api.get('/usuarios');
      setUsuarios(res.data);
    } catch {
      setMensaje({ tipo: 'danger', texto: 'No se pudo cargar la lista de usuarios.' });
    }
  }, []);

  useEffect(() => {
    let cancelado = false;
    api
      .get('/usuarios')
      .then((res) => {
        if (!cancelado) setUsuarios(res.data);
      })
      .catch(() => {
        if (!cancelado) setMensaje({ tipo: 'danger', texto: 'No se pudo cargar la lista de usuarios.' });
      });
    return () => {
      cancelado = true;
    };
  }, []);

  const hayCambios = Object.keys(formConfig).some(
    (k) => !CLAVES_SOLO_LECTURA.has(k) && (formConfig[k] ?? '') !== (configuracion[k] ?? '')
  );

  const abrirSeccion = (id: SeccionConfig) => {
    if (id === seccionActiva) return;
    if (hayCambios && !window.confirm('Hay cambios sin guardar en esta sección. ¿Descartarlos?')) return;
    setMensaje(null);
    setFormConfig(configuracion);
    setSeccionActiva(id);
  };

  // Vista previa del tema mientras se elige; al salir de la sección vuelve el tema guardado
  const temaGuardado = configuracion['tema_color'];
  const temaEnVista = (seccionActiva === 'tema' && formConfig['tema_color']) || temaGuardado;
  useEffect(() => {
    aplicarTema(temaEnVista);
    return () => aplicarTema(temaGuardado);
  }, [temaEnVista, temaGuardado]);

  // El logo se sube apenas se elige el archivo (no espera a "Guardar Cambios")
  const subirLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo || subiendoLogo) return;
    if (archivo.size > 1024 * 1024) {
      setMensaje({ tipo: 'danger', texto: 'El logo no puede pesar más de 1 MB.' });
      return;
    }
    setSubiendoLogo(true);
    try {
      const datos = new FormData();
      datos.append('logo', archivo);
      // Sin este encabezado axios convertiría el FormData a JSON y el archivo no llegaría
      const res = await api.post('/configuracion/logo', datos, { headers: { 'Content-Type': 'multipart/form-data' } });
      setFormConfig((prev) => ({ ...prev, logo_archivo: res.data.logo_archivo ?? '' }));
      await recargarCatalogos();
      setMensaje({ tipo: 'success', texto: 'Logo actualizado.' });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo subir el logo.') });
    } finally {
      setSubiendoLogo(false);
    }
  };

  const quitarLogo = async () => {
    if (subiendoLogo) return;
    setSubiendoLogo(true);
    try {
      await api.delete('/configuracion/logo');
      setFormConfig((prev) => {
        const copia = { ...prev };
        delete copia['logo_archivo'];
        return copia;
      });
      await recargarCatalogos();
      setMensaje({ tipo: 'success', texto: 'Logo quitado.' });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo quitar el logo.') });
    } finally {
      setSubiendoLogo(false);
    }
  };

  const guardarConfiguracion = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (guardandoConfig) return;
    setGuardandoConfig(true);
    try {
      const res = await api.put('/configuracion', { configuraciones: formConfig });
      setFormConfig(res.data);
      await recargarCatalogos();
      setMensaje({ tipo: 'success', texto: 'Cambios guardados en la configuración de CajaPOS.' });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudieron guardar los cambios de configuración.') });
    } finally {
      setGuardandoConfig(false);
    }
  };

  useEffect(() => {
    if (!editandoUsuario) return;
    const alPresionar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !guardandoEdicion) {
        setEditandoUsuario(null);
      }
    };
    window.addEventListener('keydown', alPresionar);
    return () => window.removeEventListener('keydown', alPresionar);
  }, [editandoUsuario, guardandoEdicion]);

  // Ctrl+S guarda la sección abierta (Effect Event: usa siempre el formulario actual)
  const guardarConAtajo = useEffectEvent((e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
    e.preventDefault();
    if (!SIN_GUARDAR.includes(seccionActiva)) void guardarConfiguracion();
  });
  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => guardarConAtajo(e);
    window.addEventListener('keydown', alPresionar);
    return () => window.removeEventListener('keydown', alPresionar);
  }, []);

  const crearUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creandoUsuario) return;
    setCreandoUsuario(true);
    try {
      await api.post('/usuarios', { nombre: nombre.trim(), username: username.trim(), password, rol });
      setNombre('');
      setUsername('');
      setPassword('');
      await cargarUsuarios();
      setMensaje({ tipo: 'success', texto: 'Cajero / Usuario creado correctamente.' });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'Error al crear usuario.') });
    } finally {
      setCreandoUsuario(false);
    }
  };

  const alternarRolRapido = async (u: Usuario) => {
    if (procesandoUsuarioId !== null) return;
    const nuevoRol = u.rol === 'admin' ? 'cajero' : 'admin';
    setProcesandoUsuarioId(u.id);
    try {
      const res = await api.put(`/usuarios/${u.id}`, { rol: nuevoRol });
      if (usuarioActual && usuarioActual.id === u.id) {
        setUsuario(res.data);
      }
      await cargarUsuarios();
      setMensaje({ tipo: 'success', texto: `Rol de ${u.nombre} cambiado a ${nuevoRol.toUpperCase()}.` });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se puede degradar al único Administrador.') });
    } finally {
      setProcesandoUsuarioId(null);
    }
  };

  const eliminarUsuario = async (u: Usuario) => {
    if (procesandoUsuarioId !== null) return;
    if (!window.confirm(`¿Está seguro de eliminar al usuario "${u.nombre}" (${u.username})?`)) return;
    setProcesandoUsuarioId(u.id);
    try {
      await api.delete(`/usuarios/${u.id}`);
      await cargarUsuarios();
      setMensaje({ tipo: 'success', texto: `Usuario "${u.nombre}" eliminado correctamente.` });
    } catch (err) {
      setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo eliminar el usuario.') });
    } finally {
      setProcesandoUsuarioId(null);
    }
  };



  const abrirEdicionUsuario = (u: Usuario) => {
    setErrorEdicionUsuario(null);
    setEditandoUsuario(u);
    setEditNombre(u.nombre);
    setEditUsername(u.username);
    setEditPassword('');
  };

  const guardarEdicionUsuario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editandoUsuario || guardandoEdicion) return;
    setErrorEdicionUsuario(null);
    setGuardandoEdicion(true);
    try {
      const payload: Record<string, string> = {
        nombre: editNombre.trim(),
        username: editUsername.trim(),
      };
      if (editPassword.trim() !== '') {
        payload.password = editPassword;
      }
      const res = await api.put(`/usuarios/${editandoUsuario.id}`, payload);
      if (usuarioActual && usuarioActual.id === editandoUsuario.id) {
        setUsuario(res.data);
      }
      setEditandoUsuario(null);
      setEditPassword('');
      await cargarUsuarios();
      setMensaje({ tipo: 'success', texto: `Datos de "${res.data.nombre}" actualizados correctamente.` });
    } catch (err) {
      setErrorEdicionUsuario(mensajeError(err, 'No se pudo actualizar el usuario.'));
    } finally {
      setGuardandoEdicion(false);
    }
  };

  const regenerarExcelDiario = async () => {
    if (generandoExcel) return;
    setGenerandoExcel(true);
    try {
      const anterior = estadoExcel?.fecha;
      await api.post('/sistema/excel-diario');
      if (!montadoRef.current) return;
      // Se genera aparte: se consulta su resultado hasta que aparezca uno nuevo
      for (let intento = 0; intento < 10; intento++) {
        await new Promise((r) => window.setTimeout(r, 1500));
        if (!montadoRef.current) return;
        const res = await api.get('/configuracion');
        if (!montadoRef.current) return;
        const nuevo = leerEstadoExcel(res.data['excel_diario_estado']);
        if (nuevo && nuevo.fecha !== anterior) {
          setEstadoExcel(nuevo);
          break;
        }
      }
    } catch (err) {
      if (montadoRef.current) {
        setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo regenerar el Excel diario.') });
      }
    } finally {
      if (montadoRef.current) {
        setGenerandoExcel(false);
      }
    }
  };

  const dispararBackupManual = async () => {
    if (respaldando) return;
    setRespaldando(true);
    try {
      const anterior = ultimoRespaldo?.fecha;
      await api.post('/sistema/backup');
      if (!montadoRef.current) return;
      setMensaje({ tipo: 'success', texto: 'Respaldo iniciado: se guarda en segundo plano y puede seguir trabajando.' });
      // El respaldo corre aparte: se consulta su resultado hasta que aparezca uno nuevo
      for (let intento = 0; intento < 10; intento++) {
        await new Promise((r) => window.setTimeout(r, 1500));
        if (!montadoRef.current) return;
        const res = await api.get('/configuracion');
        if (!montadoRef.current) return;
        const nuevo = leerUltimoRespaldo(res.data['ultimo_respaldo']);
        if (nuevo && nuevo.fecha !== anterior) {
          setUltimoRespaldo(nuevo);
          break;
        }
      }
    } catch (err) {
      if (montadoRef.current) {
        setMensaje({ tipo: 'danger', texto: mensajeError(err, 'No se pudo ejecutar el respaldo manual.') });
      }
    } finally {
      if (montadoRef.current) {
        setRespaldando(false);
      }
    }
  };

  return (
    <div className="cajapos-ajustes">
      <nav className="cajapos-ajustes-menu" aria-label="Secciones de ajustes">
        <h1>Ajustes</h1>
        {MENU_AJUSTES.map((g) => (
          <div key={g.grupo}>
            <div className="cajapos-ajustes-grupo">{g.grupo}</div>
            {g.secciones.map((sec) => (
              <button
                key={sec.id}
                type="button"
                className={`cajapos-ajustes-item${seccionActiva === sec.id ? ' is-activo' : ''}`}
                aria-current={seccionActiva === sec.id ? 'page' : undefined}
                onClick={() => abrirSeccion(sec.id)}
              >
                <i className={`bi ${sec.icono}`} aria-hidden="true" />
                {sec.nombre}
              </button>
            ))}
          </div>
        ))}
      </nav>

      <div className="cajapos-ajustes-seccion">
        <div className="cajapos-ajustes-cuerpo">
          {mensaje && (
            <div className={`alert alert-${mensaje.tipo} alert-dismissible py-2 mb-3`}>
              {mensaje.texto}
              <button type="button" className="btn-close py-2" onClick={() => setMensaje(null)} aria-label="Cerrar aviso" />
            </div>
          )}
          <div className="cajapos-ajustes-contenido">
            {/* 1. Opciones Habilitadas */}
            {seccionActiva === 'opciones_habilitadas' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-gear-fill me-1" />Opciones y Módulos Habilitados</h5>
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={(formConfig['modulo_clientes_activo'] ?? '1') === '1'}
                    onChange={(e) => setFormConfig({ ...formConfig, modulo_clientes_activo: e.target.checked ? '1' : '0' })}
                  />
                  <label className="form-check-label fw-semibold">
                    Habilitar Módulo F2 Clientes, Cuentas por Cobrar (Fiados) y Préstamos
                  </label>
                </div>
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={(formConfig['panel_botones_rapidos'] ?? '1') === '1'}
                    onChange={(e) => setFormConfig({ ...formConfig, panel_botones_rapidos: e.target.checked ? '1' : '0' })}
                  />
                  <label className="form-check-label fw-semibold">
                    Mostrar panel lateral de Botones rápidos en F1 Ventas
                  </label>
                </div>
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={(formConfig['habilitar_bitacora_kardex'] ?? '0') === '1'}
                    onChange={(e) => setFormConfig({ ...formConfig, habilitar_bitacora_kardex: e.target.checked ? '1' : '0' })}
                  />
                  <label className="form-check-label fw-semibold">
                    Habilitar Botón de Auditoría Kardex de Inventario para el Administrador
                  </label>
                </div>
                
              </div>
            )}

            {/* 2. Cajeros */}
            {seccionActiva === 'cajeros' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-people-fill me-1" />Administración de Cajeros y Permisos</h5>
                <div className="table-responsive mb-4">
                  <table className="table table-bordered align-middle">
                    <thead className="table-dark">
                      <tr>
                        <th>Nombre</th>
                        <th>Usuario Login</th>
                        <th>Rol</th>
                        <th>Estado</th>
                        <th className="text-end">Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {usuarios.map((u) => (
                        <tr key={u.id}>
                          <td className="fw-bold">{u.nombre}</td>
                          <td><code>{u.username}</code></td>
                          <td>
                            <span className={`badge ${u.rol === 'admin' ? 'bg-danger' : 'bg-secondary'}`}>
                              {u.rol.toUpperCase()}
                            </span>
                          </td>
                          <td>
                            <span className={`badge ${u.activo ? 'bg-success' : 'bg-warning text-dark'}`}>
                              {u.activo ? 'ACTIVO' : 'INACTIVO'}
                            </span>
                          </td>
                          <td className="text-end">
                            <button className="btn btn-sm btn-outline-success me-1" disabled={procesandoUsuarioId !== null} onClick={() => abrirEdicionUsuario(u)}>
                              Editar
                            </button>
                            <button className="btn btn-sm btn-outline-primary me-1" disabled={procesandoUsuarioId !== null} onClick={() => alternarRolRapido(u)}>
                              Cambiar a {u.rol === 'admin' ? 'CAJERO' : 'ADMIN'}
                            </button>

                            <button
                              className="btn btn-sm btn-outline-danger"
                              disabled={procesandoUsuarioId !== null || usuarioActual?.id === u.id}
                              title={usuarioActual?.id === u.id ? 'No puede eliminar su propio usuario' : 'Eliminar usuario'}
                              onClick={() => eliminarUsuario(u)}
                            >
                              Eliminar
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <form className="p-3 border rounded bg-body-tertiary" onSubmit={crearUsuario}>
                  <h6 className="fw-bold mb-3"><i className="bi bi-plus-circle me-1" />Registrar Nuevo Cajero</h6>
                  <div className="row g-2">
                    <div className="col-md-3">
                      <input className="form-control" placeholder="Nombre completo" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
                    </div>
                    <div className="col-md-2">
                      <input className="form-control" placeholder="Usuario login" value={username} onChange={(e) => setUsername(e.target.value)} required />
                    </div>
                    <div className="col-md-2">
                      <input type="password" className="form-control" placeholder="Contraseña" value={password} onChange={(e) => setPassword(e.target.value)} required />
                    </div>
                    <div className="col-md-2">
                      <select className="form-select" value={rol} onChange={(e) => setRol(e.target.value as "admin" | "cajero")}>
                        <option value="cajero">Cajero</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                    <div className="col-md-3">
                      <button type="submit" className="btn btn-primary w-100 fw-bold" disabled={creandoUsuario}>{creandoUsuario ? 'Creando...' : 'Crear Usuario'}</button>
                    </div>
                  </div>
                </form>
              </div>
            )}

            {/* 3. Base de Datos */}
            {seccionActiva === 'productos_csv' && <ProductosCsv />}

            {seccionActiva === 'base_datos' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-database me-1" />Estado y Mantenimiento de Base de Datos SQLite</h5>
                <div className="alert alert-success">
                  <strong>Motor SQLite Blindado Activo:</strong> Operando con <code>PRAGMA journal_mode = WAL</code> y <code>synchronous = FULL</code> (Resistente a cortes de energía eléctrica).
                </div>
                <BotonAccion
                  type="button"
                  className="btn btn-primary fw-bold"
                  cargando={respaldando}
                  textoCargando="Respaldando base de datos..."
                  onClick={dispararBackupManual}
                >
                  <i className="bi bi-floppy me-1" />Compactar (VACUUM) y Generar Copia de Seguridad Ahora
                </BotonAccion>
              </div>
            )}

            {/* 5. Logotipo, Ticket, Formas de Pago y Corte */}
            {seccionActiva === 'logotipo' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-shop me-1" />Datos comerciales del negocio</h5>
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label fw-semibold">Nombre del Negocio</label>
                    <input className="form-control" value={formConfig['nombre_negocio'] || ''} onChange={(e) => setFormConfig({ ...formConfig, nombre_negocio: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label fw-semibold">Cédula Física / Jurídica</label>
                    <input className="form-control" value={formConfig['cedula_negocio'] || ''} onChange={(e) => setFormConfig({ ...formConfig, cedula_negocio: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label fw-semibold">Teléfono</label>
                    <input className="form-control" value={formConfig['telefono_negocio'] || ''} onChange={(e) => setFormConfig({ ...formConfig, telefono_negocio: e.target.value })} />
                  </div>
                  <div className="col-md-6">
                    <label className="form-label fw-semibold">Dirección</label>
                    <input className="form-control" value={formConfig['direccion_negocio'] || ''} onChange={(e) => setFormConfig({ ...formConfig, direccion_negocio: e.target.value })} />
                  </div>
                  <div className="col-12">
                    <label className="form-label fw-semibold d-block">Logo del negocio</label>
                    <div className="d-flex align-items-center gap-3 flex-wrap">
                      <div className="cajapos-logo-vista">
                        {configuracion['logo_archivo'] ? (
                          <img src={urlLogo(configuracion['logo_archivo'])} alt="Logo actual" className="cajapos-logo" />
                        ) : (
                          <span className="text-muted small">Sin logo</span>
                        )}
                      </div>
                      <label className={`btn btn-outline-primary mb-0${subiendoLogo ? ' disabled' : ''}`}>
                        <i className="bi bi-upload me-1" />
                        {subiendoLogo ? 'Procesando...' : configuracion['logo_archivo'] ? 'Cambiar logo' : 'Subir logo'}
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={subirLogo} disabled={subiendoLogo} />
                      </label>
                      {configuracion['logo_archivo'] && (
                        <button type="button" className="btn btn-outline-danger" onClick={quitarLogo} disabled={subiendoLogo}>
                          <i className="bi bi-trash me-1" />Quitar logo
                        </button>
                      )}
                    </div>
                    <div className="form-text">
                      PNG, JPG o WEBP de hasta 1 MB. Se muestra en la barra superior y en la pantalla de ingreso; nunca en el tiquete.
                    </div>
                  </div>
                </div>
              </div>
            )}

            {seccionActiva === 'tema' && (
              <div>
                <h5 className="fw-bold mb-1"><i className="bi bi-palette-fill me-1" />Tema de Color</h5>
                <p className="text-muted small mb-3">
                  Se aplica a todas las pantallas al guardar. El modo claro u oscuro lo elige cada usuario desde la barra superior.
                </p>
                <div className="cajapos-temas">
                  {TEMAS.map((t) => {
                    const activo = (formConfig['tema_color'] || TEMA_POR_DEFECTO) === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        data-tema={t.id}
                        className={`cajapos-muestra-tema${activo ? ' is-activa' : ''}`}
                        aria-pressed={activo}
                        onClick={() => setFormConfig({ ...formConfig, tema_color: t.id })}
                      >
                        <span className="cajapos-muestra-color" />
                        <span className="fw-semibold">{t.nombre}</span>
                        {activo && <i className="bi bi-check-circle-fill cajapos-muestra-check" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {seccionActiva === 'ticket' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-file-text me-1" />Diseño de Encabezado y Pie de Ticket</h5>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Lema / Encabezado del Ticket</label>
                  <input className="form-control" value={formConfig['encabezado_ticket'] || ''} placeholder="Ej: Calidad y buen precio" onChange={(e) => setFormConfig({ ...formConfig, encabezado_ticket: e.target.value })} />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Mensaje de Agradecimiento (Pie de Ticket)</label>
                  <textarea rows={3} className="form-control" placeholder="¡Gracias por su compra!" value={formConfig['mensaje_ticket'] ?? ''} onChange={(e) => setFormConfig({ ...formConfig, mensaje_ticket: e.target.value })} />
                </div>
              </div>
            )}

            {seccionActiva === 'formas_pago' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-credit-card me-1" />Formas de Pago y Límites de Crédito</h5>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Teléfono SINPE Móvil del Negocio (Para mostrar en pantalla al cobrar)</label>
                  <input className="form-control" placeholder="Ej: 8888-8888 a nombre de..." value={formConfig['sinpe_telefono_receptor'] ?? ''} onChange={(e) => setFormConfig({ ...formConfig, sinpe_telefono_receptor: e.target.value })} />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Límite de Crédito (Fiado) Sugerido por Cliente (₡)</label>
                  <input type="number" min="0" className="form-control" placeholder="0 o vacío: sin límite" value={formConfig['limite_credito_default'] ?? ''} onChange={(e) => setFormConfig({ ...formConfig, limite_credito_default: e.target.value })} />
                </div>
              </div>
            )}

            {seccionActiva === 'corte' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-scissors me-1" />Parámetros de Apertura y Corte de Caja</h5>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Fondo Inicial de Caja por Defecto (₡)</label>
                  <input type="number" min="0" className="form-control" placeholder="10000" value={formConfig['fondo_inicial_sugerido'] ?? ''} onChange={(e) => setFormConfig({ ...formConfig, fondo_inicial_sugerido: e.target.value })} />
                </div>
              </div>
            )}

            {seccionActiva === 'impresora' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-printer me-1" />Impresora Térmica de Tiquetes</h5>
                <div className="alert alert-info py-2 small">
                  <i className="bi bi-info-circle-fill me-1" />CajaPOS imprime en la <strong>impresora predeterminada de Windows</strong>.
                  Instale el controlador de su impresora térmica (58 u 80 mm) y márquela como predeterminada en
                  <em> Configuración de Windows &gt; Impresoras</em>.
                </div>
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={(formConfig['impresion_escpos_activa'] ?? '0') === '1'}
                    onChange={(e) => setFormConfig({ ...formConfig, impresion_escpos_activa: e.target.checked ? '1' : '0' })}
                  />
                  <label className="form-check-label fw-bold">Imprimir tiquete automáticamente al cobrar</label>
                  <div className="form-text">Se puede cambiar en cada cobro con la casilla "Imprimir tiquete".</div>
                </div>
                <div className="form-check form-switch mb-3">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={(formConfig['impresion_silenciosa'] ?? '0') === '1'}
                    onChange={(e) => setFormConfig({ ...formConfig, impresion_silenciosa: e.target.checked ? '1' : '0' })}
                  />
                  <label className="form-check-label fw-bold">Impresión silenciosa (sin ventana de diálogo)</label>
                  <div className="form-text">
                    El tiquete sale directo a la impresora predeterminada. Se aplica la próxima vez que se abra CajaPOS desde
                    el acceso directo del Escritorio.
                  </div>
                </div>
                <div className="row g-3">
                  <div className="col-md-6">
                    <label className="form-label fw-semibold">Ancho del Rollo Térmico</label>
                    <select className="form-select" value={formConfig['ancho_papel_mm'] || '80'} onChange={(e) => setFormConfig({ ...formConfig, ancho_papel_mm: e.target.value })}>
                      <option value="80">80 mm (Estándar)</option>
                      <option value="58">58 mm (Compacto)</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline-primary fw-bold mt-3"
                  onClick={() =>
                    imprimirTicket(
                      {
                        numero_ticket: 0,
                        total: 1500,
                        created_at: new Date().toISOString(),
                        usuario: { nombre: usuarioActual?.nombre || 'Cajero' },
                        detalles: [
                          { cantidad: 2, descripcion_producto: 'Artículo de prueba', precio_unitario: 500, subtotal: 1000 },
                          { cantidad: 1, descripcion_producto: 'Café de prueba', precio_unitario: 500, subtotal: 500 },
                        ],
                        pagos: [{ metodo_pago: 'efectivo', monto: 1500, monto_recibido: 2000, vuelto_entregado: 500 }],
                      },
                      formConfig
                    )
                  }
                >
                  <i className="bi bi-printer me-1" />Imprimir tiquete de prueba
                </button>
              </div>
            )}

            {seccionActiva === 'lector' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-upc-scan me-1" />Lector de Códigos de Barras</h5>
                <p className="text-muted">El campo de código enfoca automáticamente al abrir F1 Ventas y después de cada cobro. Compatible con cualquier lector láser/2D USB HID y códigos cortos manuales <code>01</code> a <code>99</code>.</p>
                <div className="form-check form-switch mb-2">
                  <input
                    className="form-check-input"
                    type="checkbox"
                    checked={(formConfig['sonidos_caja'] ?? '1') === '1'}
                    onChange={(e) => setFormConfig({ ...formConfig, sonidos_caja: e.target.checked ? '1' : '0' })}
                  />
                  <label className="form-check-label fw-bold">Sonidos de caja</label>
                  <div className="form-text">Pitido corto al agregar un producto, tono de error si no existe o está agotado, y tono de cobro.</div>
                </div>
                <div className="d-flex gap-2">
                  <button type="button" className="btn btn-sm btn-outline-success fw-bold" onClick={() => sonidos.agregado()}>
                    <i className="bi bi-volume-up me-1" />Probar pitido
                  </button>
                  <button type="button" className="btn btn-sm btn-outline-danger fw-bold" onClick={() => sonidos.error()}>
                    <i className="bi bi-volume-up me-1" />Probar error
                  </button>
                </div>
              </div>
            )}

            {seccionActiva === 'cajon' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-cash-stack me-1" />Cajón de Dinero (RJ11 conectado a Impresora)</h5>
                <div className="alert alert-info py-2 small mb-0">
                  <i className="bi bi-info-circle-fill me-1" />La gaveta conectada por RJ11 se abre desde el controlador de la impresora:
                  en <em>Windows &gt; Impresoras &gt; (su impresora) &gt; Preferencias</em> active la opción
                  <strong> "Abrir cajón / Cash drawer"</strong> al iniciar o terminar cada impresión.
                </div>
              </div>
            )}

            {seccionActiva === 'respaldo' && (
              <div>
                <h5 className="fw-bold mb-3"><i className="bi bi-floppy me-1" />Rutas de Respaldo Automático (Local + Llave Maya USB)</h5>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Carpeta Local de Respaldos en la PC</label>
                  <input className="form-control" placeholder="Vacío: carpeta de respaldos dentro de CajaPOS" value={formConfig['ruta_respaldo_local'] || ''} onChange={(e) => setFormConfig({ ...formConfig, ruta_respaldo_local: e.target.value })} />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Ruta de Llave Maya / USB Externa (Copia automática al cerrar turno)</label>
                  <input className="form-control" placeholder="Ej: E:\Respaldos_CajaPOS" value={formConfig['ruta_respaldo_usb'] || ''} onChange={(e) => setFormConfig({ ...formConfig, ruta_respaldo_usb: e.target.value })} />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold" htmlFor="ruta-reportes-csv">Carpeta de reportes CSV</label>
                  <input
                    id="ruta-reportes-csv"
                    className="form-control"
                    placeholder="Vacío: carpeta reportes dentro de CajaPOS"
                    value={formConfig['ruta_reportes_csv'] || ''}
                    onChange={(e) => setFormConfig({ ...formConfig, ruta_reportes_csv: e.target.value })}
                  />
                  <div className="form-text">Aquí se guarda el catálogo exportado desde Productos CSV.</div>
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold" htmlFor="ruta-excel-diario">Carpeta del Excel diario</label>
                  <input
                    id="ruta-excel-diario"
                    className="form-control"
                    placeholder="Vacío: la carpeta de reportes"
                    value={formConfig['ruta_excel_diario'] || ''}
                    onChange={(e) => setFormConfig({ ...formConfig, ruta_excel_diario: e.target.value })}
                  />
                  <div className="form-text">
                    Al cerrar cada turno se actualiza aquí Ventas_Diarias_CajaPOS.xlsx: una fila por día con las ventas y el arqueo de caja.
                  </div>
                  {estadoExcel && estadoExcel.estado !== 'ok' && (
                    <div className={`alert ${estadoExcel.estado === 'aviso' ? 'alert-warning' : 'alert-danger'} py-2 small fw-semibold mt-2 mb-0`} role="alert">
                      {estadoExcel.mensaje} ({estadoExcel.fecha})
                    </div>
                  )}
                  <div className="d-flex flex-wrap align-items-center gap-2 mt-2">
                    <BotonAccion
                      type="button"
                      className="btn btn-outline-primary btn-sm"
                      cargando={generandoExcel}
                      textoCargando="Generando Excel..."
                      onClick={regenerarExcelDiario}
                    >
                      <i className="bi bi-file-earmark-spreadsheet me-1" />Regenerar Excel diario
                    </BotonAccion>
                    {estadoExcel?.estado === 'ok' && (
                      <span className="small text-muted">
                        Actualizado {estadoExcel.fecha} en <span className="text-break">{estadoExcel.ruta}</span>
                      </span>
                    )}
                  </div>
                </div>
                <BotonAccion
                  type="button"
                  className="btn btn-warning fw-bold"
                  cargando={respaldando}
                  textoCargando="Creando respaldo..."
                  onClick={dispararBackupManual}
                >
                  <i className="bi bi-floppy me-1" />Respaldar ahora
                </BotonAccion>
                <p className="small mt-3 mb-0" role="status">
                  {!ultimoRespaldo ? (
                    <span className="text-muted">Todavía no hay respaldos. Se hace uno al cerrar cada turno y al iniciar el sistema; se conservan los últimos 30.</span>
                  ) : ultimoRespaldo.error ? (
                    <span className="text-danger fw-semibold">
                      El último respaldo ({ultimoRespaldo.fecha}) falló: {ultimoRespaldo.error}. Revise que la carpeta exista y tenga permiso de escritura.
                    </span>
                  ) : (
                    <span className="text-muted">
                      Último respaldo: {ultimoRespaldo.fecha} en <span className="text-break">{ultimoRespaldo.ruta_local}</span>
                      {ultimoRespaldo.copiado_usb ? ' (también en la USB)' : ''}. Se conservan los últimos 30.
                    </span>
                  )}
                </p>
              </div>
            )}
          </div>
        </div>

        {!SIN_GUARDAR.includes(seccionActiva) && (
          <div className="cajapos-ajustes-guardar">
            {hayCambios && <span className="cajapos-pastilla is-alerta me-auto">Hay cambios sin guardar</span>}
            <button type="button" className="btn btn-outline-secondary" disabled={!hayCambios || guardandoConfig} onClick={() => setFormConfig(configuracion)}>
              Descartar
            </button>
            <BotonAccion type="button" className="btn btn-primary fw-bold" cargando={guardandoConfig} textoCargando="Guardando..." onClick={() => guardarConfiguracion()}>
              Guardar cambios <kbd>Ctrl</kbd> <kbd>S</kbd>
            </BotonAccion>
          </div>
        )}
      </div>

      {/* Modal Editar Usuario (Nombre, Username y Contraseña) */}
      {editandoUsuario && (
        <div className="modal d-block" style={{ backgroundColor: 'var(--color-velo)' }}>
          <div className="modal-dialog modal-dialog-centered">
            <form className="modal-content" onSubmit={guardarEdicionUsuario}>
              <div className="modal-header">
                <h5 className="modal-title fw-bold"><i className="bi bi-pencil-square me-1" />Editar Usuario — {editandoUsuario.nombre}</h5>
                <button type="button" className="btn-close" aria-label="Cerrar" onClick={() => setEditandoUsuario(null)} />
              </div>
              <div className="modal-body">
                {errorEdicionUsuario && <div className="alert alert-danger fw-semibold py-2" role="alert">{errorEdicionUsuario}</div>}
                <div className="mb-3">
                  <label className="form-label fw-semibold">Nombre Completo</label>
                  <input
                    className="form-control"
                    value={editNombre}
                    onChange={(e) => setEditNombre(e.target.value)}
                    required
                  />
                </div>
                <div className="mb-3">
                  <label className="form-label fw-semibold">Usuario de Acceso (Login)</label>
                  <input
                    className="form-control"
                    value={editUsername}
                    onChange={(e) => setEditUsername(e.target.value)}
                    required
                  />
                </div>
                <div className="mb-2">
                  <label className="form-label fw-semibold">Nueva Contraseña (Opcional)</label>
                  <input
                    type="password"
                    minLength={4}
                    className="form-control"
                    placeholder="Deje en blanco para mantener la actual"
                    value={editPassword}
                    onChange={(e) => setEditPassword(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn btn-outline-secondary" onClick={() => setEditandoUsuario(null)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-success fw-bold px-4" disabled={guardandoEdicion}>
                  {guardandoEdicion ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

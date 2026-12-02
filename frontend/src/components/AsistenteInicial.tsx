import React, { useState } from 'react';
import { usePos } from '../context/PosContext';
import { api, mensajeError, urlLogo } from '../api/client';
import { aplicarTema, TEMA_POR_DEFECTO, TEMAS } from '../utils/tema';
import { BotonAccion } from './BotonAccion';

const PASOS = ['Nombre', 'Logo', 'Tema', 'Papel', 'Contraseña'] as const;

/**
 * Asistente de primer arranque (solo admin). Se muestra dentro de la pantalla de
 * ingreso mientras asistente_completado = 0; al terminar se pasa a abrir el turno.
 */
export const AsistenteInicial: React.FC = () => {
  const { configuracion, recargarCatalogos } = usePos();
  const [paso, setPaso] = useState(0);
  const [nombre, setNombre] = useState(configuracion['nombre_negocio'] === 'Mi negocio' ? '' : configuracion['nombre_negocio'] ?? '');
  const [tema, setTema] = useState(configuracion['tema_color'] || TEMA_POR_DEFECTO);
  const [ancho, setAncho] = useState<'58' | '80'>(configuracion['ancho_papel_mm'] === '58' ? '58' : '80');
  const [clave, setClave] = useState('');
  const [claveRepetida, setClaveRepetida] = useState('');
  const [error, setError] = useState('');
  const [procesando, setProcesando] = useState(false);

  const siguiente = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setPaso((p) => Math.min(p + 1, PASOS.length - 1));
  };
  const atras = () => {
    setError('');
    setPaso((p) => Math.max(p - 1, 0));
  };

  const elegirTema = (id: string) => {
    setTema(id);
    aplicarTema(id); // vista previa: toda la pantalla cambia de color
  };

  const subirLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = e.target.files?.[0];
    e.target.value = '';
    if (!archivo || procesando) return;
    if (archivo.size > 1024 * 1024) {
      setError('El logo no puede pesar más de 1 MB.');
      return;
    }
    setError('');
    setProcesando(true);
    try {
      const datos = new FormData();
      datos.append('logo', archivo);
      // Sin este encabezado axios convertiría el FormData a JSON y el archivo no llegaría
      await api.post('/configuracion/logo', datos, { headers: { 'Content-Type': 'multipart/form-data' } });
      await recargarCatalogos();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo subir el logo.'));
    } finally {
      setProcesando(false);
    }
  };

  const terminar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (procesando) return;
    if (clave.length < 6) {
      setError('La contraseña debe tener al menos 6 caracteres.');
      return;
    }
    if (clave !== claveRepetida) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setError('');
    setProcesando(true);
    try {
      await api.post('/sistema/asistente', {
        nombre_negocio: nombre.trim(),
        tema_color: tema,
        ancho_papel_mm: ancho,
        password: clave,
        password_confirmation: claveRepetida,
      });
      // Con asistente_completado = 1 la pantalla de ingreso pasa sola a abrir el turno
      await recargarCatalogos();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la configuración inicial.'));
    } finally {
      setProcesando(false);
    }
  };

  const botones = (textoSiguiente: React.ReactNode) => (
    <div className="cajapos-asistente-botones">
      {paso > 0 ? (
        <button type="button" className="btn btn-outline-secondary" onClick={atras} disabled={procesando}>
          <i className="bi bi-arrow-left me-2" />Atrás
        </button>
      ) : (
        <span />
      )}
      {textoSiguiente}
    </div>
  );

  return (
    <>
      <ol className="cajapos-pasos" aria-label="Pasos de la configuración inicial">
        {PASOS.map((nombrePaso, i) => (
          <li key={nombrePaso} className={i < paso ? 'is-hecho' : i === paso ? 'is-actual' : ''} aria-current={i === paso ? 'step' : undefined}>
            <i>{i < paso ? <span className="bi bi-check-lg" aria-hidden="true" /> : i + 1}</i>
            {nombrePaso}
          </li>
        ))}
      </ol>

      <div className="cajapos-hoja">
        {error && (
          <div className="alert alert-danger py-2 small fw-semibold mb-3" role="alert">
            {error}
          </div>
        )}

        {paso === 0 && (
          <form key="nombre" onSubmit={siguiente}>
            <h2>¿Cómo se llama su negocio?</h2>
            <p className="cajapos-hoja-sub">Sale en la pantalla y arriba de cada tiquete. Lo puede cambiar después en Ajustes.</p>
            <label className="form-label fw-bold" htmlFor="asistente-nombre">Nombre del negocio</label>
            <div className="cajapos-campo">
              <input id="asistente-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={100} autoFocus required />
            </div>
            {botones(
              <button type="submit" className="btn btn-primary cajapos-btn-grande">
                Siguiente<kbd>Enter</kbd>
              </button>
            )}
          </form>
        )}

        {paso === 1 && (
          <form key="logo" onSubmit={siguiente}>
            <h2>Logo del negocio</h2>
            <p className="cajapos-hoja-sub">Opcional. Se muestra en la barra lateral y en esta pantalla, nunca en el tiquete.</p>
            <div className="d-flex align-items-center gap-3 flex-wrap">
              <div className="cajapos-logo-vista">
                {configuracion['logo_archivo'] ? (
                  <img src={urlLogo(configuracion['logo_archivo'])} alt="Logo actual" className="cajapos-logo" />
                ) : (
                  <span className="text-muted small">Sin logo</span>
                )}
              </div>
              <label className={`btn btn-outline-primary mb-0${procesando ? ' disabled' : ''}`}>
                <i className="bi bi-upload me-2" />
                {procesando ? 'Subiendo...' : configuracion['logo_archivo'] ? 'Cambiar logo' : 'Subir logo'}
                <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={subirLogo} disabled={procesando} />
              </label>
            </div>
            <div className="form-text">PNG, JPG o WEBP de hasta 1 MB.</div>
            {botones(
              <button type="submit" className="btn btn-primary cajapos-btn-grande" autoFocus>
                {configuracion['logo_archivo'] ? 'Siguiente' : 'Omitir'}
                <kbd>Enter</kbd>
              </button>
            )}
          </form>
        )}

        {paso === 2 && (
          <form key="tema" onSubmit={siguiente}>
            <h2>Elija los colores</h2>
            <p className="cajapos-hoja-sub">Cada usuario puede usar además el modo claro u oscuro.</p>
            <div className="cajapos-temas cajapos-asistente-temas">
              {TEMAS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-tema={t.id}
                  className={`cajapos-muestra-tema${tema === t.id ? ' is-activa' : ''}`}
                  aria-pressed={tema === t.id}
                  onClick={() => elegirTema(t.id)}
                >
                  <span className="cajapos-muestra-color" />
                  <span className="fw-semibold">{t.nombre}</span>
                </button>
              ))}
            </div>
            {botones(
              <button type="submit" className="btn btn-primary cajapos-btn-grande">
                Siguiente<kbd>Enter</kbd>
              </button>
            )}
          </form>
        )}

        {paso === 3 && (
          <form key="papel" onSubmit={siguiente}>
            <h2>¿De qué ancho es el rollo de la impresora?</h2>
            <p className="cajapos-hoja-sub">Viene escrito en la caja del rollo o en la impresora.</p>
            <div className="cajapos-papeles" role="radiogroup" aria-label="Ancho del papel">
              {([
                ['58', 'Impresoras pequeñas o portátiles'],
                ['80', 'El más común en cajas'],
              ] as const).map(([valor, ayuda]) => (
                <button
                  key={valor}
                  type="button"
                  role="radio"
                  aria-checked={ancho === valor}
                  className={`cajapos-papel${ancho === valor ? ' is-activo' : ''}`}
                  onClick={() => setAncho(valor)}
                >
                  <span className={`cajapos-rollo is-${valor}`} aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  <b>{valor} mm</b>
                  <small>{ayuda}</small>
                </button>
              ))}
            </div>
            {botones(
              <button type="submit" className="btn btn-primary cajapos-btn-grande">
                Siguiente<kbd>Enter</kbd>
              </button>
            )}
          </form>
        )}

        {paso === 4 && (
          <form key="clave" onSubmit={terminar}>
            <h2>Cambie la contraseña del administrador</h2>
            <p className="cajapos-hoja-sub">
              La contraseña temporal deja de funcionar. Guárdela en un lugar seguro: con ella se entra a Ajustes y se cierran turnos.
            </p>
            <label className="form-label fw-bold" htmlFor="asistente-clave">Contraseña nueva</label>
            <div className="cajapos-campo">
              {/* Texto enmascarado en vez de type="password", como en el ingreso (Edge no la autocompleta) */}
              <input
                id="asistente-clave"
                type="text"
                className="cajapos-clave"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                autoComplete="off"
                autoFocus
                required
              />
            </div>
            <div className="form-text">Al menos 6 caracteres, distinta de la temporal.</div>
            <label className="form-label fw-bold mt-3" htmlFor="asistente-clave-2">Repítala</label>
            <div className="cajapos-campo">
              <input
                id="asistente-clave-2"
                type="text"
                className="cajapos-clave"
                value={claveRepetida}
                onChange={(e) => setClaveRepetida(e.target.value)}
                autoComplete="off"
                required
              />
            </div>
            {claveRepetida !== '' && (
              <div className={`small fw-semibold mt-2 ${clave === claveRepetida ? 'text-success' : 'text-danger'}`} role="status">
                {clave === claveRepetida ? 'Las contraseñas coinciden' : 'Las contraseñas no coinciden'}
              </div>
            )}
            {botones(
              <BotonAccion type="submit" className="btn btn-primary cajapos-btn-grande" cargando={procesando} textoCargando="Guardando...">
                Terminar y abrir la caja<kbd>Enter</kbd>
              </BotonAccion>
            )}
          </form>
        )}
      </div>
    </>
  );
};

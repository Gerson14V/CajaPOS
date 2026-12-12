<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ConfiguracionSistema;
use App\Models\TurnoCaja;
use App\Models\Usuario;
use App\Services\AsistenteService;
use App\Services\BackupService;
use App\Services\LogoService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class UsuarioConfigController extends Controller
{
    private const CLAVES_CONFIG_PERMITIDAS = [
        'nombre_negocio',
        'cedula_negocio',
        'telefono_negocio',
        'direccion_negocio',
        'modulo_clientes_activo',
        'panel_botones_rapidos',
        'habilitar_bitacora_kardex',
        'impresion_escpos_activa',
        'ancho_papel_mm',
        'ruta_respaldo_local',
        'ruta_respaldo_usb',
        'ruta_reportes_csv',
        'ruta_excel_diario',
        'encabezado_ticket',
        'mensaje_ticket',
        'sinpe_telefono_receptor',
        'limite_credito_default',
        'fondo_inicial_sugerido',
        'impresion_silenciosa',
        'sonidos_caja',
        'tema_color',
    ];

    /** Temas predefinidos; sus colores están en frontend/src/theme.css. */
    public const TEMAS_COLOR = ['azul', 'verde', 'turquesa', 'morado', 'vino', 'terracota', 'cafe', 'grafito'];

    private const CLAVES_RUTA = [
        'ruta_respaldo_local',
        'ruta_respaldo_usb',
        'ruta_reportes_csv',
        'ruta_excel_diario',
    ];

    public function estadoPublico(): JsonResponse
    {
        $config = ConfiguracionSistema::whereIn('clave', [
            'nombre_negocio',
            'fondo_inicial_sugerido',
            'tema_color',
            'logo_archivo',
            'asistente_completado',
        ])->pluck('valor', 'clave');

        $turno = TurnoCaja::select('id', 'numero_dia', 'fecha_apertura', 'estado')
            ->where('estado', 'abierto')
            ->latest('fecha_apertura')
            ->first();

        $ultimoCierre = TurnoCaja::select('id', 'numero_dia', 'fecha_cierre')
            ->where('estado', 'cerrado')
            ->latest('fecha_cierre')
            ->first();

        return response()->json([
            // El lanzador de Windows abre la ventana solo si quien responde en el puerto es CajaPOS
            'app' => 'CajaPOS',
            'configuracion' => $config,
            'turno_activo' => $turno,
            'ultimo_cierre' => $ultimoCierre,
        ]);
    }

    public function login(Request $request): JsonResponse
    {
        $datos = $request->validate([
            'username' => 'required|string',
            'password' => 'required|string',
        ]);

        // Tolera espacios y mayúsculas en el usuario ("Admin " = "admin"); la contraseña es exacta
        $nombreUsuario = trim($datos['username']);
        $usuario = Usuario::where('username', $nombreUsuario)->first()
            ?? Usuario::whereRaw('LOWER(username) = ?', [mb_strtolower($nombreUsuario)])->first();

        if (! $usuario) {
            throw ValidationException::withMessages([
                'credenciales' => "No existe el usuario \"{$nombreUsuario}\". Revise cómo está escrito.",
            ]);
        }

        if (! Hash::check($datos['password'], $usuario->password)) {
            throw ValidationException::withMessages([
                'credenciales' => "La contraseña de \"{$usuario->username}\" no es correcta. Revise que Bloq Mayús esté apagado.",
            ]);
        }

        // Contraseñas guardadas con un costo mayor se actualizan al costo actual (ingreso más rápido)
        if (Hash::needsRehash($usuario->password)) {
            $usuario->forceFill(['password' => $datos['password']])->save();
        }

        if (! $usuario->activo) {
            throw ValidationException::withMessages([
                'credenciales' => 'Esta cuenta de usuario fue eliminada o desactivada.',
            ]);
        }

        // Revocar tokens previos del mismo operador y emitir uno nuevo
        $usuario->tokens()->delete();
        $token = $usuario->createToken('cajapos-terminal')->plainTextToken;

        return response()->json([
            'usuario' => $usuario,
            'token' => $token,
        ]);
    }

    // Respaldo automático una vez al día (la caja lo pide después de ingresar).
    // Corre como proceso aparte: el inicio de sesión nunca espera la copia de la BD.
    public function respaldoDiario(BackupService $backupService): JsonResponse
    {
        $lanzado = $backupService->respaldoDiarioPendiente();
        if ($lanzado) {
            $backupService->lanzarEnSegundoPlano('diario');
        }

        return response()->json(['respaldo_diario' => $lanzado]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json(['usuario' => $request->user()]);
    }

    /** Asistente de primer arranque (solo admin): nombre, tema, papel y contraseña nueva. */
    public function completarAsistente(Request $request, AsistenteService $asistente): JsonResponse
    {
        $admin = $request->user();
        $datos = $request->validate([
            'nombre_negocio' => 'required|string|max:100',
            'tema_color' => ['required', Rule::in(self::TEMAS_COLOR)],
            'ancho_papel_mm' => 'required|in:58,80',
            'password' => [
                'required', 'string', 'min:6', 'confirmed',
                // La temporal deja de servir: la nueva no puede ser igual
                function (string $atributo, mixed $valor, \Closure $falla) use ($admin) {
                    if (Hash::check((string) $valor, $admin->password)) {
                        $falla('La contraseña nueva debe ser distinta de la temporal.');
                    }
                },
            ],
        ], [], [
            'nombre_negocio' => 'nombre del negocio',
            'tema_color' => 'tema de color',
            'ancho_papel_mm' => 'ancho de papel',
            'password' => 'contraseña',
        ]);

        $asistente->completar($admin, $datos);

        return response()->json(ConfiguracionSistema::pluck('valor', 'clave'));
    }

    public function subirLogo(Request $request, LogoService $logoService): JsonResponse
    {
        $request->validate([
            // Sin SVG: puede llevar scripts. 1 MB alcanza para un logo de barra superior.
            'logo' => 'required|file|mimes:png,jpg,jpeg,webp|max:1024',
        ], [
            'logo.mimes' => 'El logo debe ser una imagen PNG, JPG o WEBP.',
            'logo.max' => 'El logo no puede pesar más de 1 MB.',
        ], [
            'logo' => 'logo',
        ]);

        return response()->json(['logo_archivo' => $logoService->guardar($request->file('logo'))], 201);
    }

    public function eliminarLogo(LogoService $logoService): JsonResponse
    {
        $logoService->eliminar();

        return response()->json(['logo_archivo' => null]);
    }

    /** Público: la pantalla de ingreso también muestra el logo. */
    public function verLogo(LogoService $logoService): BinaryFileResponse
    {
        $ruta = $logoService->rutaActual();
        abort_if($ruta === null, 404);

        // La URL lleva el nombre del archivo, que cambia en cada subida: se puede guardar en caché
        return response()->file($ruta, ['Cache-Control' => 'public, max-age=31536000, immutable']);
    }

    /** Preferencias propias de cada usuario (cualquier rol), como el modo claro u oscuro. */
    public function actualizarPreferencias(Request $request): JsonResponse
    {
        $datos = $request->validate([
            'tema_preferido' => 'required|in:light,dark',
        ], [], [
            'tema_preferido' => 'modo de color',
        ]);

        $usuario = $request->user();
        $usuario->update($datos);

        return response()->json(['usuario' => $usuario]);
    }

    public function logout(Request $request): JsonResponse
    {
        $request->user()?->currentAccessToken()?->delete();

        return response()->json(['mensaje' => 'Sesión cerrada correctamente.']);
    }

    public function listarUsuarios(): JsonResponse
    {
        return response()->json(Usuario::where('activo', true)->orderBy('nombre')->get());
    }

    public function crearUsuario(Request $request): JsonResponse
    {
        $request->merge([
            'nombre' => is_string($request->input('nombre')) ? trim($request->input('nombre')) : $request->input('nombre'),
            'username' => is_string($request->input('username')) ? trim($request->input('username')) : $request->input('username'),
        ]);

        $datos = $request->validate([
            'nombre' => 'required|string|max:100',
            'username' => [
                'required', 'string', 'max:50', 'unique:usuarios,username',
                function (string $atributo, mixed $valor, \Closure $falla) {
                    if (Usuario::whereRaw('LOWER(username) = ?', [mb_strtolower((string) $valor)])->exists()) {
                        $falla('Ya existe un registro con ese usuario.');
                    }
                },
            ],
            'password' => 'required|string|min:4',
            'rol' => 'required|in:admin,cajero',
        ]);

        $usuario = Usuario::create($datos);

        return response()->json($usuario, 201);
    }

    public function actualizarUsuario(Request $request, Usuario $usuario): JsonResponse
    {
        foreach (['nombre', 'username'] as $campo) {
            if ($request->has($campo) && is_string($request->input($campo))) {
                $request->merge([$campo => trim($request->input($campo))]);
            }
        }

        $datos = $request->validate([
            'nombre' => 'sometimes|required|string|max:100',
            'username' => [
                'sometimes', 'required', 'string', 'max:50', 'unique:usuarios,username,'.$usuario->id,
                function (string $atributo, mixed $valor, \Closure $falla) use ($usuario) {
                    if (Usuario::where('id', '!=', $usuario->id)->whereRaw('LOWER(username) = ?', [mb_strtolower((string) $valor)])->exists()) {
                        $falla('Ya existe un registro con ese usuario.');
                    }
                },
            ],
            'password' => 'nullable|string|min:4',
            'rol' => 'sometimes|in:admin,cajero',
            'activo' => 'sometimes|boolean',
            'tema_preferido' => 'sometimes|in:light,dark',
        ]);

        $quiereDesactivar = array_key_exists('activo', $datos) && ! $datos['activo'];

        if ($quiereDesactivar && $request->user()?->id === $usuario->id) {
            throw ValidationException::withMessages([
                'activo' => 'No puede desactivar su propio usuario mientras tiene la sesión abierta.',
            ]);
        }

        if ($quiereDesactivar && TurnoCaja::where('usuario_id', $usuario->id)->where('estado', 'abierto')->exists()) {
            throw ValidationException::withMessages([
                'activo' => "No se puede desactivar a {$usuario->nombre} porque tiene el turno de caja abierto actualmente.",
            ]);
        }

        $quiereDegradarAdmin = isset($datos['rol']) && $datos['rol'] === 'cajero' && $usuario->rol === 'admin';
        $quiereDesactivarAdmin = $quiereDesactivar && $usuario->rol === 'admin';

        if ($quiereDegradarAdmin || $quiereDesactivarAdmin) {
            $adminsActivos = Usuario::where('rol', 'admin')->where('activo', true)->count();
            if ($adminsActivos <= 1) {
                throw ValidationException::withMessages([
                    'rol' => 'No se puede degradar ni eliminar al único Administrador activo del sistema.',
                ]);
            }
        }

        if (empty($datos['password'])) {
            unset($datos['password']);
        }

        $usuario->update($datos);

        // Usuario desactivado: se cierran todas sus sesiones; cambio de contraseña:
        // se cierran las otras sesiones (menos la propia si se edita a sí mismo).
        if ($quiereDesactivar) {
            $usuario->tokens()->delete();
        } elseif (isset($datos['password'])) {
            $usuario->tokens()->where('id', '!=', $request->user()->currentAccessToken()?->id ?? 0)->delete();
        }

        return response()->json($usuario);
    }

    public function eliminarUsuario(Request $request, Usuario $usuario): JsonResponse
    {
        if ($request->user()?->id === $usuario->id) {
            throw ValidationException::withMessages([
                'usuario' => 'No puede eliminar su propio usuario mientras tiene la sesión abierta.',
            ]);
        }

        if ($usuario->rol === 'admin') {
            $adminsActivos = Usuario::where('rol', 'admin')->where('activo', true)->count();
            if ($adminsActivos <= 1) {
                throw ValidationException::withMessages([
                    'usuario' => 'No se puede eliminar al único Administrador activo del sistema.',
                ]);
            }
        }

        $tieneTurnoAbierto = TurnoCaja::where('usuario_id', $usuario->id)->where('estado', 'abierto')->exists();
        if ($tieneTurnoAbierto) {
            throw ValidationException::withMessages([
                'usuario' => "No se puede eliminar a {$usuario->nombre} porque tiene el turno de caja abierto actualmente.",
            ]);
        }

        $usuario->tokens()->delete();

        $tieneHistorial = DB::table('turnos_caja')->where('usuario_id', $usuario->id)->exists()
            || DB::table('ventas')->where('usuario_id', $usuario->id)->orWhere('anulada_por_usuario_id', $usuario->id)->exists()
            || DB::table('movimientos_caja')->where('usuario_id', $usuario->id)->exists()
            || DB::table('movimientos_inventario')->where('usuario_id', $usuario->id)->exists();

        if ($tieneHistorial) {
            $sufijo = '_del_'.$usuario->id.'_'.time();
            $baseUser = substr($usuario->username, 0, max(1, 50 - strlen($sufijo)));
            $usuario->update([
                'activo' => false,
                'username' => $baseUser.$sufijo,
            ]);
        } else {
            $usuario->delete();
        }

        return response()->json(['mensaje' => 'Usuario eliminado correctamente.']);
    }

    public function obtenerConfiguracion(): JsonResponse
    {
        $config = ConfiguracionSistema::pluck('valor', 'clave');

        return response()->json($config);
    }

    public function actualizarConfiguracion(Request $request): JsonResponse
    {
        $request->validate([
            'configuraciones' => 'required|array',
            // Cada valor es un texto simple: una lista haría fallar el guardado con un error 500
            'configuraciones.*' => ['nullable', function (string $atributo, mixed $valor, \Closure $falla) {
                if (is_array($valor)) {
                    $falla('Cada valor de la configuración debe ser un texto.');
                }
            }],
            'configuraciones.tema_color' => ['sometimes', Rule::in(self::TEMAS_COLOR)],
            // Montos: vacío = sin límite / fondo por defecto; negativos o texto rompían el aviso de
            // crédito y la apertura del turno
            'configuraciones.limite_credito_default' => ['nullable', 'numeric', 'min:0'],
            'configuraciones.fondo_inicial_sugerido' => ['nullable', 'numeric', 'min:0'],
        ], [], [
            'configuraciones.tema_color' => 'tema de color',
            'configuraciones.limite_credito_default' => 'límite de crédito',
            'configuraciones.fondo_inicial_sugerido' => 'fondo inicial de caja',
        ]);

        $publicPathReal = realpath(public_path()) ?: public_path();
        $publicNorm = rtrim(strtolower(str_replace('\\', '/', $publicPathReal)), '/');

        // validate() solo devolvería las claves con regla propia (tema_color): se valida todo
        // primero y luego se guarda en una sola transacción para no dejar cambios a medias.
        $aGuardar = [];
        foreach ($request->input('configuraciones') as $clave => $valor) {
            if (! in_array($clave, self::CLAVES_CONFIG_PERMITIDAS, true)) {
                continue;
            }

            $valorStr = trim((string) ($valor ?? ''));

            if (in_array($clave, self::CLAVES_RUTA, true) && $valorStr !== '') {
                $this->validarRutaSegura($clave, $valorStr, $publicNorm);
            }

            $aGuardar[$clave] = $valorStr;
        }

        DB::transaction(function () use ($aGuardar) {
            foreach ($aGuardar as $clave => $valorStr) {
                ConfiguracionSistema::updateOrCreate(
                    ['clave' => $clave],
                    ['valor' => $valorStr]
                );
            }
        });

        if (array_key_exists('impresion_silenciosa', $aGuardar)) {
            $this->sincronizarMarcaImpresionSilenciosa($aGuardar['impresion_silenciosa'] === '1');
        }

        return response()->json(ConfiguracionSistema::pluck('valor', 'clave'));
    }

    private function validarRutaSegura(string $clave, string $valorStr, string $publicNorm): void
    {
        $rutaNorm = rtrim(strtolower(str_replace('\\', '/', $valorStr)), '/');

        if (str_contains($rutaNorm, '..')) {
            throw ValidationException::withMessages([
                $clave => 'Por seguridad, las rutas de respaldo o reportes no pueden contener "..".',
            ]);
        }

        $esAbsoluta = str_starts_with($rutaNorm, '/') || (bool) preg_match('/^[a-z]:\//', $rutaNorm);
        if (! $esAbsoluta) {
            throw ValidationException::withMessages([
                $clave => 'Indique una ruta completa (por ejemplo C:\\Respaldos_CajaPOS) o déjela vacía.',
            ]);
        }

        if ($rutaNorm === $publicNorm || str_starts_with($rutaNorm, $publicNorm.'/')) {
            throw ValidationException::withMessages([
                $clave => 'Por seguridad, las rutas de respaldo o reportes no pueden apuntar dentro del directorio público.',
            ]);
        }

        // Resuelve el ancestro existente más cercano para detectar enlaces simbólicos hacia public/
        $probe = $valorStr;
        $resto = [];
        while ($probe !== '' && ! file_exists($probe)) {
            $padre = dirname($probe);
            if ($padre === $probe) {
                break;
            }
            $resto[] = basename($probe);
            $probe = $padre;
        }
        if ($probe !== '' && ($real = realpath($probe))) {
            $realNorm = rtrim(strtolower(str_replace('\\', '/', $real)), '/');
            if ($resto) {
                $realNorm .= '/'.strtolower(implode('/', array_reverse($resto)));
            }
            if ($realNorm === $publicNorm || str_starts_with($realNorm, $publicNorm.'/')) {
                throw ValidationException::withMessages([
                    $clave => 'Por seguridad, las rutas de respaldo o reportes no pueden apuntar dentro del directorio público.',
                ]);
            }
        }
    }

    /**
     * El lanzador de Windows (Iniciar_CajaPOS.vbs) abre el navegador con
     * --kiosk-printing cuando existe este archivo junto a la carpeta app/:
     * los tiquetes salen directo a la impresora predeterminada sin diálogo.
     */
    private function sincronizarMarcaImpresionSilenciosa(bool $activa): void
    {
        $marca = dirname(base_path()).DIRECTORY_SEPARATOR.'impresion_silenciosa.activar';
        try {
            if ($activa) {
                @file_put_contents($marca, "Creado desde Configuracion > Impresora de CajaPOS\n");
            } elseif (is_file($marca)) {
                @unlink($marca);
            }
        } catch (\Throwable $e) {
            // No crítico: solo afecta si el tiquete muestra o no el diálogo de impresión
        }
    }
}

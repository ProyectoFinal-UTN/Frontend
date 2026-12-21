import { createAuthClient } from "better-auth/react";
import { olvidarPermisos } from "./permisos";
import { desuscribirAlSalir } from "./pushNavegador";

/**
 * Autenticación: única puerta entre las páginas y Better Auth.
 *
 * Better Auth trae su propio cliente con su propio fetch, así que no pasa por
 * `api.js` como el resto de los services. Se lo envuelve acá para que la regla
 * que sí importa se mantenga: ninguna página habla con la API directamente,
 * todas pasan por un service. El cliente no se exporta.
 *
 * A cambio de la excepción nos llevamos la sesión reactiva de Better Auth, que
 * es lo que `useAuth` necesita para saber si hay usuario sin escribirlo a mano.
 */
const cliente = createAuthClient({
  // Ruta relativa a propósito: en desarrollo el proxy de Vite la manda a
  // localhost:4000, y en producción apunta al backend de Render. Nunca
  // hardcodear la URL del backend.
  basePath: "/api/auth",
});

/** Hook de sesión de Better Auth, para que `useAuth` no importe el cliente. */
export const useSesion = cliente.useSession;

/**
 * Espera a que el store de sesión refleje el cambio antes de devolver.
 *
 * Hace falta por cómo Better Auth propaga la sesión: cuando el login responde,
 * la actualización del store se dispara con un `setTimeout(..., 10)` interno
 * (lo hace para evitar carreras propias). En ese hueco de 10 ms el store sigue
 * diciendo que no hay sesión.
 *
 * Sin esta espera, la pantalla navegaba apenas respondía el login, y
 * `RutaProtegida` leía el store viejo y rebotaba de vuelta al formulario: había
 * que apretar "Entrar" dos veces para pasar. Lo mismo pasaba tras registrarse.
 *
 * `refetch` viene en el valor del propio atom y actualiza el store al resolver,
 * así que esperarlo garantiza que quien navegue después vea la sesión real.
 */
async function esperarSesionActualizada() {
  try {
    await cliente.$store.atoms.session.get().refetch();
  } catch {
    // Si el refresco falla, la sesión ya quedó creada igual: no tiene sentido
    // hacer fallar el login por esto. La pantalla siguiente la resolverá.
  }
}

/**
 * Vuelve a leer la sesión desde el backend y actualiza el store.
 *
 * Hace falta cuando la sesión deja de ser válida por algo que no pasó por este
 * cliente. Es el caso de la baja de cuenta (HU-31): el backend borra las
 * sesiones desde el service, así que la cookie ya no sirve, pero el store de
 * Better Auth sigue diciendo que hay usuario y `RutaProtegida` dejaría entrar a
 * una cuenta que ya no existe hasta el próximo refresh.
 */
export async function refrescarSesion() {
  await esperarSesionActualizada();
}

/**
 * Traduce los errores del backend a algo que se le pueda mostrar a un
 * comerciante. Sin esto la pantalla mostraría "User already exists. Use
 * another email." en inglés y con jerga.
 */
function traducirError(error) {
  if (!error) {
    return "No se pudo completar la operación. Probá de nuevo.";
  }

  if (error.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") {
    return "Ese correo ya está registrado. Probá iniciar sesión.";
  }

  // T-27: en producción solo se registra un correo habilitado o alguien con
  // una invitación vigente. Quien llega acá no hizo nada mal, así que el
  // mensaje le dice qué hacer y no le habla de "error".
  if (error.code === "REGISTRO_NO_HABILITADO") {
    return (
      "Por ahora sumamos comercios de a uno, y este correo todavía no está " +
      "habilitado. Pedinos el acceso y te avisamos cuando puedas registrarte."
    );
  }

  if (error.code === "INVALID_EMAIL_OR_PASSWORD") {
    return "El correo o la contraseña no son correctos.";
  }

  if (error.code === "PASSWORD_TOO_SHORT") {
    return "La contraseña debe tener al menos 8 caracteres.";
  }

  if (error.code === "PASSWORD_TOO_LONG") {
    return "La contraseña es demasiado larga. El máximo son 72 caracteres.";
  }

  if (
    error.code === "INVALID_TOKEN" ||
    error.code === "TOKEN_EXPIRED" ||
    error.code === "INVALID_OR_EXPIRED_TOKEN"
  ) {
    return (
      "Ese link ya no sirve: vence a la hora y se usa una sola vez. " +
      "Pedí uno nuevo."
    );
  }

  if (error.status === 0 || error.status === undefined) {
    return "No pudimos conectarnos con el servidor. Revisá tu conexión.";
  }

  return error.message || "No se pudo completar la operación. Probá de nuevo.";
}

/**
 * Registra un comerciante y lo deja con la sesión iniciada (HU-1).
 *
 * El backend, además de la cuenta, le crea el comercio y le asigna el rol
 * `propietario`. El nombre sale de la parte local del correo porque el
 * formulario solo pide correo y contraseña; el perfil real del negocio se
 * carga en HU-6.
 *
 * @returns {Promise<{ok: true, usuario: object} | {ok: false, error: string}>}
 */
export async function registrar({ correo, password, invitacionId }) {
  const { data, error } = await cliente.signUp.email({
    email: correo,
    password,
    name: correo.split("@")[0],
    // Cuando el alta viene de un link de invitación (HU-4), el backend suma a
    // la persona al comercio que la invitó en vez de crearle uno propio.
    ...(invitacionId ? { invitacionId } : {}),
  });

  if (error) {
    return { ok: false, error: traducirError(error) };
  }

  await esperarSesionActualizada();

  return { ok: true, usuario: data.user };
}

/** Inicia sesión con correo y contraseña (HU-2). */
export async function iniciarSesion({ correo, password }) {
  const { data, error } = await cliente.signIn.email({
    email: correo,
    password,
  });

  if (error) {
    return { ok: false, error: traducirError(error) };
  }

  await esperarSesionActualizada();

  return { ok: true, usuario: data.user };
}

/**
 * Pide el correo con el link para elegir una contraseña nueva (HU-3).
 *
 * **Devuelve `ok: true` aunque el correo no exista, y es a propósito.** El
 * backend responde igual en los dos casos para que no se pueda averiguar quién
 * tiene cuenta probando de a uno; si acá se mostrara un "ese correo no existe",
 * el frontend filtraría justo lo que el backend se cuida de no decir.
 *
 * Solo se informa un error cuando falla la comunicación, que no dice nada de si
 * la cuenta existe.
 */
export async function pedirRecuperacion({ correo }) {
  const { error } = await cliente.requestPasswordReset({ email: correo });

  if (error) {
    return { ok: false, error: traducirError(error) };
  }

  return { ok: true };
}

/**
 * Cambia la contraseña con el token que vino en el correo (HU-3).
 *
 * El backend cierra además todas las sesiones abiertas de esa cuenta, así que
 * después de esto hay que volver a entrar.
 */
export async function restablecerPassword({ token, password }) {
  const { error } = await cliente.resetPassword({
    token,
    newPassword: password,
  });

  if (error) {
    return { ok: false, error: traducirError(error) };
  }

  return { ok: true };
}

/** Cierra la sesión activa. */
export async function cerrarSesion() {
  // Antes del signOut, porque borrar la suscripción en el backend necesita la
  // sesión viva. Sin esto, quien entre después en este dispositivo recibiría
  // los avisos de reposición del anterior (HU-18). Nunca falla: si no sale,
  // el logout sigue igual.
  await desuscribirAlSalir();

  const { error } = await cliente.signOut();

  if (error) {
    return { ok: false, error: traducirError(error) };
  }

  // Los permisos del rol que se va no pueden sobrevivir al logout: quien entre
  // después en esta misma pestaña puede ser otra persona con otro rol, y la UI
  // le ofrecería lo que veía la anterior hasta el próximo refresh (HU-32).
  olvidarPermisos();

  await esperarSesionActualizada();

  return { ok: true };
}

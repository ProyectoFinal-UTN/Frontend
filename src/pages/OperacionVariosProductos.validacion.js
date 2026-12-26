import { RENGLONES_MAXIMOS, TIPOS_OPERACION } from "../services/movimientos";
import { validarCantidad } from "./RegistrarMovimiento.validacion";

/**
 * Valida una operación de varios productos antes de mandarla (HU-34).
 *
 * Vive aparte de la página por lo mismo que `RegistrarMovimiento.validacion.js`:
 * para probar las reglas sin renderizar, y porque Fast Refresh pide que un
 * archivo de componente exporte solo componentes.
 *
 * Las reglas espejan las del backend para que el problema aparezca en el
 * renglón que lo tiene antes de esperar la respuesta. No reemplazan al
 * backend, que valida igual: un producto dado de baja hace un minuto, o el
 * stock, solo los sabe él.
 *
 * La cantidad usa `validarCantidad` de HU-13, así un renglón y un movimiento
 * suelto aceptan lo mismo y dicen lo mismo.
 */

export const MENSAJES = {
  tipo: "Elegí si es una venta o una compra.",
  listaVacia: "Agregá al menos un producto.",
  listaLlena: `Una operación puede tener hasta ${RENGLONES_MAXIMOS} productos. Registrá el resto en otra.`,
  productoFaltante: "Elegí el producto.",
  productoInexistente:
    "Este producto ya no está en el catálogo. Quitalo para seguir.",
  ubicacionFaltante: "Elegí la ubicación.",
};

/**
 * Los problemas de un renglón, o de lo que se está por agregar.
 *
 * @param renglon `{ productoId, cantidad, ubicacionId }`, todos strings.
 * @param productos el catálogo activo, para saber si el producto sigue ahí.
 * @param pideUbicacion `true` solo con más de una ubicación; con una sola el
 *   campo no se muestra y el backend la resuelve.
 * @returns un mensaje por campo con problema; `{}` si está todo bien.
 */
export function validarRenglon(renglon, { productos, pideUbicacion = false }) {
  const errores = {};

  if (!renglon.productoId) {
    errores.productoId = MENSAJES.productoFaltante;
  } else if (!productos.some((producto) => producto.id === renglon.productoId)) {
    errores.productoId = MENSAJES.productoInexistente;
  }

  const cantidad = validarCantidad(renglon.cantidad);
  if (cantidad) {
    errores.cantidad = cantidad;
  }

  if (pideUbicacion && !renglon.ubicacionId) {
    errores.ubicacionId = MENSAJES.ubicacionFaltante;
  }

  return errores;
}

/**
 * Los problemas de cada renglón, por id. Solo figuran los que tienen alguno.
 */
export function validarRenglones(renglones, opciones) {
  const porRenglon = {};

  for (const renglon of renglones) {
    const errores = validarRenglon(renglon, opciones);
    if (Object.keys(errores).length > 0) {
      porRenglon[renglon.id] = errores;
    }
  }

  return porRenglon;
}

/**
 * Los problemas de la operación entera.
 *
 * @returns `{ tipo?, lista?, porRenglon }`. `tipo` y `lista` son de la
 *   operación; `porRenglon` tiene los errores de cada renglón por su id.
 */
export function validarOperacion({ tipo, renglones }, opciones) {
  const errores = { porRenglon: validarRenglones(renglones, opciones) };

  if (!TIPOS_OPERACION.some(({ valor }) => valor === tipo)) {
    errores.tipo = MENSAJES.tipo;
  }

  if (renglones.length === 0) {
    errores.lista = MENSAJES.listaVacia;
  } else if (renglones.length > RENGLONES_MAXIMOS) {
    errores.lista = MENSAJES.listaLlena;
  }

  return errores;
}

/** Si lo que devolvió `validarOperacion` impide enviar. */
export function tieneErrores(errores) {
  return Boolean(
    errores.tipo ||
      errores.lista ||
      Object.keys(errores.porRenglon ?? {}).length > 0,
  );
}

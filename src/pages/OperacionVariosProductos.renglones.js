import { RENGLONES_MAXIMOS, TIPOS_OPERACION } from "../services/movimientos";
import { validarCantidad } from "./RegistrarMovimiento.validacion";

/**
 * La lista de renglones de una operación de varios productos (HU-34).
 *
 * Son funciones puras —reciben datos y devuelven datos nuevos, sin tocar la
 * pantalla— para poder probarlas sin renderizar. Viven fuera del `.jsx`
 * porque Fast Refresh pide que un archivo de componente exporte solo
 * componentes.
 *
 * Un renglón es `{ id, productoId, cantidad, ubicacionId }`, con la cantidad
 * como texto (es lo que entrega un `<input>`) y `""` para lo que falta.
 */

let ultimoId = 0;

/**
 * Un renglón nuevo con un id propio.
 *
 * El id no es la posición en la lista a propósito: si se quita el renglón 2,
 * el que era el 3 pasa a ser el 2, y con la posición como identidad heredaría
 * la cantidad escrita y el error del que se fue. Un contador alcanza: solo
 * tiene que ser único mientras la pantalla está abierta.
 */
export function crearRenglon({ productoId = "", cantidad = "", ubicacionId = "" } = {}) {
  ultimoId += 1;
  return {
    id: `r${ultimoId}`,
    productoId,
    cantidad: String(cantidad),
    ubicacionId,
  };
}

/**
 * Agrega un producto a la lista, o suma la cantidad si ya estaba.
 *
 * "Ya estaba" es mismo producto **y** misma ubicación: el mismo producto en
 * otra ubicación es otro renglón, porque descuenta de otro stock. Solo se suma
 * si las dos cantidades son válidas; si la que estaba tiene un error (una
 * precarga con "abc"), sumarle algo no tiene sentido y el producto entra como
 * renglón aparte.
 *
 * @returns `{ renglones, sumadoA, lleno }`. `sumadoA` es el renglón que quedó
 *   con la suma (para avisar "ahora son 5"), o `null` si se agregó uno nuevo.
 *   `lleno` es `true` si no entró porque ya hay `RENGLONES_MAXIMOS`: en ese
 *   caso la lista vuelve sin cambios.
 */
export function agregarOSumar(renglones, nuevo) {
  const indice = renglones.findIndex(
    (renglon) =>
      renglon.productoId === nuevo.productoId &&
      renglon.ubicacionId === nuevo.ubicacionId &&
      validarCantidad(renglon.cantidad) === null &&
      validarCantidad(nuevo.cantidad) === null,
  );

  if (indice >= 0) {
    const existente = renglones[indice];
    const sumado = {
      ...existente,
      cantidad: String(Number(existente.cantidad) + Number(nuevo.cantidad)),
    };

    return {
      renglones: renglones.map((renglon, i) => (i === indice ? sumado : renglon)),
      sumadoA: sumado,
      lleno: false,
    };
  }

  if (renglones.length >= RENGLONES_MAXIMOS) {
    return { renglones, sumadoA: null, lleno: true };
  }

  return {
    renglones: [...renglones, crearRenglon(nuevo)],
    sumadoA: null,
    lleno: false,
  };
}

/**
 * El total de unidades de la operación, contando solo las cantidades válidas.
 *
 * Una cantidad a medio escribir o inválida no suma: el total tiene que ser lo
 * que se va a registrar, no la suma de lo que hay escrito.
 */
export function totalUnidades(renglones) {
  return renglones.reduce(
    (total, renglon) =>
      validarCantidad(renglon.cantidad) === null
        ? total + Number(renglon.cantidad)
        : total,
    0,
  );
}

function esObjeto(valor) {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function existe(lista, id) {
  return typeof id === "string" && lista.some((item) => item.id === id);
}

/**
 * Convierte lo que llega precargado desde otra pantalla (HU-35, HU-36) en el
 * estado inicial de esta.
 *
 * La forma esperada es la del `state` de React Router:
 *
 * ```
 * { tipo, proveedorId, renglones: [{ productoId, cantidad, ubicacionId }] }
 * ```
 *
 * Todo es opcional y nada se da por bueno, porque lo arma otra pantalla —a
 * partir de una foto—:
 *
 * - Si no es un objeto, la pantalla arranca vacía.
 * - Un `tipo` que no sea venta o compra se ignora: hay que elegirlo.
 * - El proveedor se toma solo en una compra y si existe en el comercio.
 * - Un renglón que no es un objeto o no trae `productoId` se descarta y se
 *   cuenta, para avisar que hubo algo que no se pudo leer.
 * - Un producto que no está en el catálogo **se conserva**: la validación lo
 *   marca y se puede quitar. Descartarlo en silencio haría que la operación
 *   registre menos de lo que mostraba la foto, sin que nadie lo note.
 * - Una cantidad inválida se conserva tal cual, para que se vea y se corrija.
 * - La ubicación se toma solo si el comercio tiene varias y existe; si no,
 *   queda vacía (con una sola la resuelve el backend).
 * - Los repetidos (mismo producto y ubicación) se suman, igual que al agregar.
 * - Lo que pase de `RENGLONES_MAXIMOS` queda afuera y se cuenta.
 *
 * Esto **no registra nada**: solo arma la lista. Registrar siempre pide
 * confirmar.
 *
 * @returns `{ tipo, proveedorId, renglones, hayPrecarga, descartados, recortados }`
 */
export function leerPrecarga(estado, { ubicaciones, proveedores }) {
  const vacia = {
    tipo: "",
    proveedorId: "",
    renglones: [],
    hayPrecarga: false,
    descartados: 0,
    recortados: 0,
  };

  if (!esObjeto(estado)) {
    return vacia;
  }

  const tipo = TIPOS_OPERACION.some(({ valor }) => valor === estado.tipo)
    ? estado.tipo
    : "";

  const proveedorId =
    tipo === "compra" && existe(proveedores, estado.proveedorId)
      ? estado.proveedorId
      : "";

  const crudos = Array.isArray(estado.renglones) ? estado.renglones : [];
  const variasUbicaciones = ubicaciones.length > 1;

  let renglones = [];
  let descartados = 0;
  let recortados = 0;

  for (const crudo of crudos) {
    if (
      !esObjeto(crudo) ||
      typeof crudo.productoId !== "string" ||
      !crudo.productoId
    ) {
      descartados += 1;
      continue;
    }

    const cantidad =
      typeof crudo.cantidad === "number" || typeof crudo.cantidad === "string"
        ? String(crudo.cantidad)
        : "";

    const resultado = agregarOSumar(renglones, {
      productoId: crudo.productoId,
      cantidad,
      ubicacionId:
        variasUbicaciones && existe(ubicaciones, crudo.ubicacionId)
          ? crudo.ubicacionId
          : "",
    });

    if (resultado.lleno) {
      recortados += 1;
    } else {
      renglones = resultado.renglones;
    }
  }

  return {
    tipo,
    proveedorId,
    renglones,
    hayPrecarga: crudos.length > 0,
    descartados,
    recortados,
  };
}

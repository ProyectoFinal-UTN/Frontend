import { apiFetch } from "./api";

/**
 * KPIs principales del dashboard (HU-22), filtrables por período (HU-23).
 *
 * Ninguna página llama a `fetch` directo; todo pasa por acá y de ahí a
 * `api.js`.
 */

/**
 * Las ventanas móviles que ofrecía el selector de HU-22, en días.
 *
 * Se conserva porque es la API pública del módulo y su test la usa. El catálogo
 * completo del selector —con los presets de calendario de HU-23— vive en
 * `services/periodos.js` (`PERIODOS`), que es de donde sale el `periodo` que
 * recibe `obtenerKpis`.
 */
export const VENTANAS = Object.freeze([7, 30, 90]);

/** La que trae el dashboard al abrir. Es también el default del backend. */
export const VENTANA_POR_DEFECTO = 30;

/**
 * Los KPIs del comercio: estado del stock, rotación y compras por proveedor.
 *
 * El período se pide de UNA de las dos formas, y son excluyentes (mandar las
 * dos es un 400). Lo resuelve `parametrosDePeriodo` en `services/periodos.js`,
 * que devuelve una o la otra y nunca ambas:
 *
 *   { dias }          la ventana móvil que termina hoy. Es el default.
 *                     Tope 90: si se pide más, el backend RECORTA EN SILENCIO,
 *                     así que el período efectivo se lee de `periodo.dias` de
 *                     la RESPUESTA y nunca del valor que se pidió.
 *   { desde, hasta }  un rango absoluto, los DOS extremos inclusive, en ISO
 *                     8601 con zona explícita. Tope 366 días calendario: si se
 *                     pasa, el backend RECHAZA con 400 y no recorta.
 *
 * @param {{dias?: number, desde?: string, hasta?: string}} [periodo]
 * @returns {Promise<{
 *   generadoEn: string,
 *   periodo: { dias: number, desde: string, hasta: string, zonaHoraria: string },
 *   stock: {
 *     alcance: "actual",
 *     productos: number, unidades: number, sinStock: number,
 *     bajoUmbral: number, normal: number, productosSinVentas: number,
 *     porUbicacion: Array<{ id: string, nombre: string, unidades: number,
 *                           productos: number }>,
 *   },
 *   rotacion: {
 *     ventas: number, unidadesVendidas: number, productosSinVentas: number,
 *     masVendidos: Array<{
 *       producto: { id: string, nombre: string, categoria: string,
 *                   unidadMedida: string, activo: boolean },
 *       ventas: number, unidadesVendidas: number, stockActual: number,
 *       diasDeCobertura: number|null,
 *     }>,
 *     porDia: Array<{ fecha: string, ventas: number, unidades: number }>,
 *     montos: null,
 *   },
 *   comprasPorProveedor: {
 *     compras: number, unidades: number, proveedoresConCompras: number,
 *     proveedores: Array<{
 *       proveedor: { id: string, nombre: string, activo: boolean },
 *       compras: number, unidades: number, ultimaCompra: string,
 *     }>,
 *     otros: { proveedores: number, compras: number, unidades: number }|null,
 *     sinProveedor: { compras: number, unidades: number }|null,
 *     montos: null,
 *   },
 * }>}
 *
 * Lo que hay que saber de la respuesta, verificado en
 * `Backend/src/services/kpis.service.js`:
 *
 * - **`stock` es el estado de AHORA** y no depende del período: viaja con
 *   `alcance: "actual"` justamente para que la pantalla lo rotule. Lo que sigue
 *   al período es `rotacion` y `comprasPorProveedor`. Lo mismo arrastran
 *   `masVendidos[].stockActual` y `diasDeCobertura`, que cruza el stock de hoy
 *   con el ritmo de venta del período: "al ritmo del período, lo que tengo HOY
 *   me dura N días", que NO es la cobertura que había en ese período.
 * - `sinStock`, `bajoUmbral` y `normal` son excluyentes y suman `productos`:
 *   se pueden graficar como partes de un todo sin restar nada.
 * - **No hay montos.** El modelo no guarda precios; `montos` viene en `null`
 *   a propósito. No se muestran pesos inventados.
 * - `porDia` trae un elemento por día de la ventana, con 0 en los días sin
 *   ventas, ya ordenado del más viejo a hoy. Las fechas son días de Argentina
 *   (`"2026-11-22"`), no instantes: no se pasan por `new Date()` sin zona.
 * - `diasDeCobertura` es `null` si el producto no se vendió en la ventana.
 * - Los totales de compras incluyen lo que no entra en `proveedores` (va en
 *   `otros`) y lo que no tiene proveedor (`sinProveedor`).
 *
 * Errores que puede producir, todos con el mensaje ya redactado para el
 * usuario final en `{ error }`: 400 si `dias` no es un entero positivo, si
 * llegan `dias` y el rango juntos, si falta uno de los dos extremos, si una
 * fecha no es ISO 8601 con zona, si `desde` es posterior a `hasta` o si el
 * rango abarca más de 366 días; 401 sin sesión; 403 si al rol le falta el
 * permiso de KPIs: el backend lo declara como `kpi: ["read"]` y el Frontend lo
 * consulta con `puede("kpi", "read")` —recurso y acción, no un string con
 * punto ni con dos puntos—. Lo tienen el propietario y el gerente; el empleado
 * no.
 *
 * El 403 se evalúa ANTES que el período: un empleado con fechas mal recibe 403
 * igual. Un 400 nunca es un problema de permisos ni al revés.
 */
export function obtenerKpis({ dias, desde, hasta } = {}) {
  const parametros = new URLSearchParams();

  // El default no viaja, como la página 1 de las alertas: la URL queda limpia
  // y el backend aplica el mismo valor. Un valor que no sea un entero positivo
  // tampoco, en vez de provocar un 400.
  if (Number.isInteger(dias) && dias > 0 && dias !== VENTANA_POR_DEFECTO) {
    parametros.set("dias", String(dias));
  } else if (desde && hasta) {
    // Los dos o ninguno: mandar uno solo es un 400 ("el período necesita un
    // rango de fechas"). Y nunca junto con `dias`, que es el otro 400: de ahí
    // el `else` y no un segundo `if`. Quien arma el período
    // (`parametrosDePeriodo`) ya devuelve una forma o la otra, así que no hay
    // modo de que lleguen las dos; el `else` es el cinturón.
    parametros.set("desde", desde);
    parametros.set("hasta", hasta);
  }

  const consulta = parametros.toString();

  return apiFetch(`/kpis${consulta ? `?${consulta}` : ""}`);
}

/* ---------------------------------------------------------------------------
 * Detalle de un indicador (HU-24, SCRUM-147)
 * ------------------------------------------------------------------------- */

/**
 * Los tres indicadores que se pueden ampliar.
 *
 * Son LITERALMENTE las claves de los bloques de `GET /api/kpis`, y el backend
 * las usa igual en la ruta. Que sean el mismo string es lo que deja mapear
 * bloque → drill-down sin una tabla de traducción en el medio, que es justo
 * donde los nombres se despegan.
 */
export const INDICADORES = Object.freeze([
  "stock",
  "rotacion",
  "comprasPorProveedor",
]);

/** Los tres cubos excluyentes de `stock`, con los nombres del panel. */
export const ESTADOS_DE_STOCK = Object.freeze([
  "sinStock",
  "bajoUmbral",
  "normal",
]);

/**
 * Las filas por página del detalle. Es también el default del backend, así que
 * no viaja en la URL.
 *
 * No hay control de "filas por página" en la pantalla, a propósito: el tope del
 * backend es 200 y recorta en silencio, así que un selector no podría llegar a
 * provocar el recorte y el aviso sería inalcanzable. La protección real es otra
 * y está en el componente: todo el conteo sale de `paginacion.limite` de la
 * RESPUESTA y nunca de este valor.
 */
export const LIMITE_DETALLE = 50;

/**
 * El desglose de un indicador: las filas que forman cada número del panel.
 *
 * Un solo endpoint para los tres, con el indicador en la ruta.
 *
 * El período se pide igual que en `obtenerKpis` —`{ dias }` o
 * `{ desde, hasta }`, nunca los dos— y lo resuelve el mismo
 * `parametrosDePeriodo`. Los dos endpoints comparten la validación en el
 * backend, así que los mensajes de error de período son EXACTAMENTE los mismos
 * y el manejo de HU-23 sirve tal cual.
 *
 * `estado`, `sinVentas` y `ubicacionId` SOLO aplican a `stock`: mandarlos a
 * otro indicador es un 400, porque aceptar un filtro y después ignorarlo es
 * peor que no aceptarlo.
 *
 * Cosas del contrato que conviene no redescubrir:
 *
 * - `alcance` es `"actual"` en `stock` y `"periodo"` en los otros dos. El
 *   detalle de stock NO sigue al período: los cubos y el eje de ubicación son
 *   el estado de hoy. El único filtro suyo que responde al período es
 *   `sinVentas`.
 * - `total` son los números del KPI completo y NO dependen de los filtros, así
 *   que reconcilian contra el bloque del panel. `paginacion.total` es el
 *   conjunto ya filtrado, y reconcilia contra el contador que se clickeó.
 * - `totalPaginas` es 0 con 0 filas, no 1.
 * - `total.ubicacion` tiene TRES estados: ausente sin filtro, el objeto con una
 *   ubicación propia, y `null` con una de otro comercio (que da 200 vacío y no
 *   403: un 403 confirmaría que esa ubicación existe).
 * - `total.montos` es `null` siempre. No hay precios ni costos en el modelo.
 * - `generadoEn` es el instante de ESTE cálculo y cambia en cada pedido: no
 *   sirve como clave de caché ni para saber si algo cambió, sólo para comparar
 *   contra el panel.
 * - `limite` y `dias` se RECORTAN en silencio (200); un rango de más de 366
 *   días se RECHAZA con 400.
 *
 * @param {"stock"|"rotacion"|"comprasPorProveedor"} indicador
 * @param {{
 *   dias?: number, desde?: string, hasta?: string,
 *   pagina?: number, estado?: string, sinVentas?: boolean, ubicacionId?: string
 * }} [filtros]
 */
export function obtenerDetalleDeKpi(
  indicador,
  { dias, desde, hasta, pagina, estado, sinVentas, ubicacionId } = {},
) {
  const parametros = new URLSearchParams();

  // Igual que en `obtenerKpis`: el default no viaja y las dos vías del período
  // son excluyentes. `else if` y no un segundo `if`, que es el otro 400.
  if (Number.isInteger(dias) && dias > 0 && dias !== VENTANA_POR_DEFECTO) {
    parametros.set("dias", String(dias));
  } else if (desde && hasta) {
    parametros.set("desde", desde);
    parametros.set("hasta", hasta);
  }

  // La página 1 no viaja, como en el historial de compras de HU-21: la URL
  // queda limpia y el backend aplica el mismo valor.
  if (Number.isInteger(pagina) && pagina > 1) {
    parametros.set("pagina", String(pagina));
  }

  if (estado) {
    parametros.set("estado", estado);
  }

  // El único valor que acepta es "true". `false` no viaja: mandar
  // `sinVentas=false` es un 400, no "sin filtro".
  if (sinVentas) {
    parametros.set("sinVentas", "true");
  }

  if (ubicacionId) {
    parametros.set("ubicacionId", ubicacionId);
  }

  const consulta = parametros.toString();

  return apiFetch(
    `/kpis/${indicador}/detalle${consulta ? `?${consulta}` : ""}`,
  );
}

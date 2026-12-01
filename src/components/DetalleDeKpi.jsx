import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import AvisoDeError from "./AvisoDeError";
import { TIPO, clasificar } from "../services/errores";
import { ESTADOS_DE_STOCK, obtenerDetalleDeKpi } from "../services/kpis";
import {
  claveDePeriodo,
  diaDeInstante,
  diasPedidos,
  esElRangoPedido,
  etiquetaDeRespuesta,
  opcionDe,
  parametrosDePeriodo,
  periodoListo,
} from "../services/periodos";

/**
 * Detalle (drill-down) de un KPI del dashboard (HU-24, SCRUM-147, RF7).
 *
 * "Ampliar un KPI para ver su detalle para entender qué lo compone": el panel
 * de HU-22 muestra números agregados —`bajoUmbral: 5`, `unidades: 600`— y esto
 * lista las filas que los forman, paginadas.
 *
 * ## Por qué es un panel hermano y no una pantalla
 *
 * Los KPIs son una SECCIÓN de "/" y no una ruta, y hoy el período no está en la
 * URL (`SeccionKpis` no usa `useSearchParams`). Una ruta propia obligaría a
 * meter el período en la URL, que es una decisión que HU-23 dejó anotada para
 * la Sprint Review, y además a duplicar el selector o a resetearlo al volver.
 *
 * Como panel, `SeccionKpis` queda MONTADA —conserva su período— y esto se abre
 * debajo. Es exactamente para lo que HU-23 dejó el gancho `alCambiarPeriodo`:
 * "así el drill-down puede pedir sus datos del mismo período sin levantar este
 * estado ni duplicar el selector".
 *
 * ## Cómo sabe si está cargando, sin un estado de "cargando"
 *
 * El mismo mecanismo que `SeccionKpis` y `HistorialComprasProveedor`: la
 * respuesta se guarda junto a la marca de lo que se pidió (`clave`), y
 * `cargando` se deriva en el render. `react-hooks/set-state-in-effect` es ERROR
 * en este repo, así que el único `setState` pasa dentro de un `.then`/`.catch`.
 *
 * Acá el riesgo es peor que en HU-23: hay CUATRO ejes que disparan pedidos
 * —indicador, período, página y filtros— así que hay más formas de cruzar
 * respuestas. Van tres capas, y la tercera es nueva:
 *
 *   1. la `clave` derivada, que cubre los cuatro ejes;
 *   2. el contador monótono de pedidos, que descarta por orden de llegada;
 *   3. un cinturón sobre el CUERPO: la respuesta trae `indicador`, `periodo` y
 *      `paginacion.pagina`, así que una respuesta ajena se reconoce por lo que
 *      dice y no sólo por cuándo llegó.
 *
 * `generadoEn` NO sirve para esto: cambia en cada pedido aunque no haya
 * cambiado nada. Sólo sirve para comparar contra el panel.
 *
 * ## El reseteo de página y el remontaje
 *
 * Abrir otro indicador u otro filtro desde el panel REMONTA el componente (el
 * consumidor le pone `key`), así que el estado arranca limpio sin sincronizar
 * props con estado. Un cambio de período, en cambio, no remonta —así se
 * conserva la tabla atenuada mientras llega la nueva—, y el reseteo de la
 * página se DERIVA comparando la clave del período guardada con la actual.
 */

const formatear = (valor) => Number(valor).toLocaleString("es-AR");

/** El título de cada indicador. El de stock no nombra el período a propósito. */
const TITULOS = {
  stock: "Detalle del stock",
  rotacion: "Detalle de rotación",
  comprasPorProveedor: "Detalle de compras por proveedor",
};

/** Cómo se lee cada cubo de stock en la columna «Estado». */
const NOMBRE_DE_ESTADO = {
  sinStock: "Sin stock",
  bajoUmbral: "En o bajo el mínimo",
  normal: "Bien",
};

const TONO_DE_ESTADO = {
  sinStock: "bg-(--color-peligro-suave) text-(--color-peligro)",
  bajoUmbral: "bg-(--color-atencion-suave) text-(--color-atencion)",
  normal: "bg-(--color-exito-suave) text-(--color-exito)",
};

/** Las etiquetas de los filtros de estado, con «Todos» adelante. */
const FILTROS_DE_ESTADO = [
  { valor: undefined, etiqueta: "Todos", testId: "kpi-detalle-estado-todos" },
  ...ESTADOS_DE_STOCK.map((estado) => ({
    valor: estado,
    etiqueta: NOMBRE_DE_ESTADO[estado],
    testId: `kpi-detalle-estado-${
      { sinStock: "sin-stock", bajoUmbral: "bajo-umbral", normal: "normal" }[estado]
    }`,
  })),
];

/** Los números de `total` que se muestran por indicador, en orden. */
const TOTALES = {
  stock: [
    { campo: "productos", titulo: "Productos activos" },
    { campo: "unidades", titulo: "Unidades en stock" },
    { campo: "sinStock", titulo: "Sin stock" },
    { campo: "bajoUmbral", titulo: "En o bajo el mínimo" },
    { campo: "normal", titulo: "Bien" },
    { campo: "productosSinVentas", titulo: "Sin ventas" },
  ],
  rotacion: [
    { campo: "ventas", titulo: "Ventas" },
    { campo: "unidadesVendidas", titulo: "Unidades vendidas" },
    { campo: "productos", titulo: "Productos vendidos" },
  ],
  comprasPorProveedor: [
    { campo: "compras", titulo: "Compras" },
    { campo: "unidades", titulo: "Unidades compradas" },
    { campo: "proveedoresConCompras", titulo: "Proveedores" },
  ],
};

/** El testid de cada total, derivado del campo: `productosSinVentas` → `-sin-ventas`. */
const TESTID_DE_TOTAL = {
  productos: "productos",
  unidades: "unidades",
  sinStock: "sin-stock",
  bajoUmbral: "bajo-umbral",
  normal: "normal",
  productosSinVentas: "sin-ventas",
  ventas: "ventas",
  unidadesVendidas: "unidades-vendidas",
  compras: "compras",
  proveedoresConCompras: "proveedores",
};

export default function DetalleDeKpi({
  indicador,
  periodo,
  estado: estadoInicial,
  sinVentas: sinVentasInicial = false,
  esperado,
  panel,
  alVolver,
  alRefrescarPanel,
}) {
  // Los filtros son del detalle, no del panel: el panel sólo los SIEMBRA. Un
  // disparador distinto remonta el componente (el consumidor pone `key`), así
  // que no hay que sincronizar props con estado en ningún efecto.
  const [filtros, setFiltros] = useState({
    estado: estadoInicial,
    sinVentas: sinVentasInicial,
    ubicacionId: undefined,
  });

  const [intento, setIntento] = useState(0);
  const [carga, setCarga] = useState({
    clave: null,
    pedido: null,
    resultado: null,
    error: null,
  });

  // Igual que en `SeccionKpis`: una vez que el backend dijo que el rol no
  // puede, queda solo el aviso. Sin latchear, el refresco de permisos que
  // dispara `AvisoDeError` lo desmonta y la explicación parpadea.
  const [sinPermiso, setSinPermiso] = useState(false);

  const ultimoPedido = useRef(0);
  const montado = useRef(true);
  const contenedor = useRef(null);

  const idTitulo = useId();

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  // Al abrirse, traerse a la vista: el panel puede quedar fuera de pantalla y
  // un clic que no mueve nada se lee como que no pasó nada.
  useEffect(() => {
    contenedor.current?.scrollIntoView({ block: "start" });
  }, []);

  const clavePeriodo = claveDePeriodo(periodo);

  // La página, con su reseteo DERIVADO en el render.
  //
  // Un cambio de período no remonta el componente, pero la página 4 del período
  // anterior puede no existir en el nuevo, y una página pasada del final es un
  // 200 con `items: []` que se ve igual que "no hay datos". Guardando la clave
  // del período junto a la página, la vuelta a 1 sale de una comparación y no
  // de un `setState` dentro de un efecto.
  const [paginaElegida, setPaginaElegida] = useState({
    pagina: 1,
    clave: clavePeriodo,
  });
  const pagina =
    paginaElegida.clave === clavePeriodo ? paginaElegida.pagina : 1;

  /**
   * Hasta cuándo sigue valiendo el `esperado` que mandó el panel.
   *
   * El número que mandó el panel vale para UN recorte y UN período: el que
   * estaba cuando el usuario tocó el contador. Si después se cambia un filtro
   * o el período, `total` y `paginacion.total` cambian legítimamente y el
   * `esperado` queda viejo.
   *
   * Sin esto pasaban dos cosas, las dos falsas:
   *
   * - abrir «Sin ventas» con 30 días y pasar a 7 días hacía aparecer el cartel
   *   de desfasaje, porque `productosSinVentas` SÍ sigue al período: decía "el
   *   panel dice 1 y acá son 3" cuando el panel, que se recargó solo, también
   *   decía 3;
   * - cambiar de cubo y dar por casualidad el mismo número hacía aparecer
   *   "coincide con el número que tocaste", que era otro número.
   *
   * La clave del período se captura en el primer render y no se vuelve a
   * tocar; los filtros se comparan contra los que sembró el panel, que no
   * cambian porque un disparador distinto remonta el componente.
   */
  const [clavePeriodoInicial] = useState(clavePeriodo);

  const esperadoVigente =
    clavePeriodo === clavePeriodoInicial &&
    filtros.estado === estadoInicial &&
    filtros.sinVentas === sinVentasInicial &&
    !filtros.ubicacionId
      ? esperado
      : undefined;

  const listo = periodoListo(periodo);

  const clave = [
    indicador,
    clavePeriodo,
    filtros.estado ?? "",
    filtros.sinVentas ? "sv" : "",
    filtros.ubicacionId ?? "",
    pagina,
    intento,
  ].join("|");

  // Con el período a medio escribir no se consulta —el aviso ya está al lado de
  // las fechas, en el panel—, así que no hay nada que esperar y el detalle no
  // se anuncia como ocupado.
  const cargando = listo && carga.clave !== clave;
  const { resultado, error, pedido } = carga;

  const cargar = useCallback(() => {
    if (!periodoListo(periodo)) {
      return Promise.resolve();
    }

    const parametros = parametrosDePeriodo(periodo);

    // La marca de QUÉ se pidió, que se guarda junto a la respuesta: decide la
    // redacción de los títulos, igual que en el panel.
    const marca = {
      clase: opcionDe(periodo.id)?.clase ?? "calendario",
      dias: diasPedidos(periodo),
    };

    ultimoPedido.current += 1;
    const numero = ultimoPedido.current;

    return obtenerDetalleDeKpi(indicador, {
      ...parametros,
      pagina,
      estado: filtros.estado,
      sinVentas: filtros.sinVentas,
      ubicacionId: filtros.ubicacionId,
    })
      .then((respuesta) => {
        if (!montado.current || numero !== ultimoPedido.current) return;

        // El render lee `total`, `items` y `paginacion` derecho. Un 2xx sin
        // cuerpo o con otra forma (un proxy mal configurado, un backend
        // desfasado) tiraría un TypeError y, sin error boundary, blanquearía
        // Inicio entero.
        if (!respuesta?.total || !respuesta.items || !respuesta.paginacion) {
          throw new Error(
            "No se pudo leer el detalle. Probá de nuevo en un momento.",
          );
        }

        // Cinturón sobre el contador, capa 3. Tira un error en vez de descartar
        // en silencio: una respuesta vieja ya la filtró el contador, así que si
        // se llega acá con otra cosa es que el backend contestó otra cosa.
        // Descartándola, el detalle se quedaba "cargando" para siempre sin
        // decir por qué —es el bug que HU-23 ya se comió—.
        if (respuesta.indicador !== indicador) {
          throw new Error(
            "El detalle que llegó no es del indicador que pediste. " +
              "Probá de nuevo en un momento.",
          );
        }

        if (respuesta.paginacion.pagina !== pagina) {
          throw new Error(
            "El detalle que llegó no es de la página que pediste. " +
              "Probá de nuevo en un momento.",
          );
        }

        // Sólo en la vía del rango. En la vía móvil `periodo.hasta` es el
        // instante del pedido y `periodo.dias` difiere legítimamente del
        // pedido cuando el backend recorta a 90.
        if (
          parametros.desde &&
          !esElRangoPedido(parametros, respuesta.periodo)
        ) {
          throw new Error(
            "El detalle que llegó no es del período que pediste. " +
              "Probá de nuevo en un momento.",
          );
        }

        setCarga({ clave, pedido: marca, resultado: respuesta, error: null });
      })
      .catch((fallo) => {
        if (!montado.current || numero !== ultimoPedido.current) return;

        // Lo que estaba en pantalla se conserva, con su propia marca: el aviso
        // va arriba y la tabla de abajo sigue siendo la que se pintó.
        setCarga((previa) => ({
          clave,
          pedido: previa.pedido,
          resultado: previa.resultado,
          error: fallo,
        }));

        if ((fallo?.tipo ?? clasificar(fallo)) === TIPO.PERMISO) {
          setSinPermiso(true);
        }
      });
  }, [clave, filtros, indicador, pagina, periodo, setCarga, setSinPermiso]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  function irAPagina(siguiente) {
    setPaginaElegida({ pagina: siguiente, clave: clavePeriodo });
    contenedor.current?.scrollIntoView({ block: "start" });
  }

  /** Cambiar cualquier filtro vuelve a la página 1: la actual deja de existir. */
  function cambiarFiltros(cambios) {
    setFiltros((previos) => ({ ...previos, ...cambios }));
    setPaginaElegida({ pagina: 1, clave: clavePeriodo });
  }

  // El eje de ubicación es EXCLUYENTE con `estado` y `sinVentas`. Combinados,
  // el conjunto es más angosto que cualquier número del panel y no reconcilia
  // con ninguno, que es justo lo que esta pantalla tiene que poder demostrar.
  const elegirEstado = (valor) =>
    cambiarFiltros({ estado: valor, ubicacionId: undefined });

  const alternarSinVentas = () =>
    cambiarFiltros({ sinVentas: !filtros.sinVentas, ubicacionId: undefined });

  const elegirUbicacion = (valor) =>
    cambiarFiltros({
      ubicacionId: valor || undefined,
      estado: undefined,
      sinVentas: false,
    });

  // Un 400 solo puede ser del período: es lo único que esta pantalla manda que
  // el backend pueda rechazar por formato. Se muestra con el texto del backend
  // tal cual y no por `AvisoDeError`: reintentar lo mismo da lo mismo, y lo
  // accionable es la fecha, que se cambia en el panel de arriba.
  const errorDePeriodo = error?.status === 400 ? error : null;
  const errorGeneral = error && !errorDePeriodo ? error : null;

  const muestraDatos = Boolean(resultado) && !sinPermiso;

  return (
    <section
      ref={contenedor}
      aria-labelledby={idTitulo}
      data-testid="kpi-detalle"
      data-indicador={indicador}
      aria-busy={cargando}
      className="mt-6 rounded-[2rem] border-2 border-(--color-primario-suave)
                 bg-(--color-tarjeta) p-5 shadow-sm sm:p-6"
    >
      <button
        type="button"
        data-testid="kpi-detalle-volver"
        onClick={alVolver}
        className="inline-flex items-center gap-1 text-sm font-bold
                   text-(--color-primario) underline
                   focus-visible:outline-2 focus-visible:outline-offset-2
                   focus-visible:outline-(--color-primario)"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Volver al dashboard
      </button>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <h3
          id={idTitulo}
          data-testid="kpi-detalle-titulo"
          className="text-lg font-extrabold text-(--color-texto)"
        >
          {TITULOS[indicador]}
          {resultado && resultado.alcance !== "actual"
            ? ` · ${tituloDePeriodo(pedido, resultado.periodo)}`
            : ""}
        </h3>
        {resultado && <BadgeDeAlcance alcance={resultado.alcance} />}
      </div>

      {resultado?.alcance === "actual" && (
        <p
          data-testid="kpi-detalle-alcance-nota"
          className="mt-2 text-sm text-(--color-texto-apagado)"
        >
          Los cubos de estado y el reparto por ubicación son el stock de ahora y
          no se mueven con el período.
          {filtros.sinVentas
            ? " «Sin ventas» sí mira el período elegido: es el único filtro del stock que lo hace."
            : ""}
        </p>
      )}

      {errorDePeriodo && (
        <p
          role="alert"
          data-testid="kpi-detalle-periodo-error"
          className="mt-4 rounded-(--radius) bg-(--color-peligro-suave) px-4 py-3
                     text-sm font-semibold text-(--color-peligro)"
        >
          {errorDePeriodo.message}
        </p>
      )}

      {errorGeneral && (
        <div data-testid="kpi-detalle-error" className="mt-4">
          <AvisoDeError
            fallo={errorGeneral}
            alReintentar={
              sinPermiso ? undefined : () => setIntento((previo) => previo + 1)
            }
          />
        </div>
      )}

      {cargando && !resultado && !error && (
        <p
          data-testid="kpi-detalle-cargando"
          className="mt-4 text-sm text-(--color-texto-apagado)"
        >
          Cargando el detalle…
        </p>
      )}

      {muestraDatos && (
        <div className={cargando ? "opacity-50 transition-opacity" : undefined}>
          {cargando && (
            <p
              aria-live="polite"
              data-testid="kpi-detalle-actualizando"
              className="mt-4 text-sm text-(--color-texto-apagado)"
            >
              Actualizando…
            </p>
          )}

          <Desfasaje
            resultado={resultado}
            esperado={esperadoVigente}
            panel={panel}
            alRefrescarPanel={alRefrescarPanel}
          />

          <Totales
            indicador={indicador}
            total={resultado.total}
            paginacion={resultado.paginacion}
            esperado={esperadoVigente}
          />

          {indicador === "stock" && (
            <FiltrosDeStock
              filtros={filtros}
              ubicaciones={panel?.porUbicacion ?? []}
              elegirEstado={elegirEstado}
              alternarSinVentas={alternarSinVentas}
              elegirUbicacion={elegirUbicacion}
            />
          )}

          <Cuerpo
            indicador={indicador}
            resultado={resultado}
            filtros={filtros}
            pagina={pagina}
            irAPagina={irAPagina}
          />

          {/*
            Explícito y no escondido, igual que en el panel: sin precios en el
            sistema, alguien va a buscar "cuánto compré en pesos" y tiene que
            saber por qué no está.
          */}
          <p
            data-testid="kpi-detalle-sin-montos"
            className="mt-5 text-sm text-(--color-texto-apagado)"
          >
            El desglose es de volumen: unidades y cantidad de operaciones. El
            sistema no guarda precios ni costos, así que no hay montos.
          </p>
        </div>
      )}
    </section>
  );
}

/** Igual que en el panel: la vía móvil se nombra por días, el rango por fechas. */
function tituloDePeriodo(pedido, periodo) {
  return pedido?.clase === "movil"
    ? `últimos ${periodo.dias} días`
    : etiquetaDeRespuesta(periodo);
}

/**
 * El cartel que dice si este indicador sigue al período.
 *
 * Un solo testid con `data-alcance`, para que el E2E pueda asertar cualquiera
 * de los dos valores sin adivinar qué testid le toca. El texto de `"actual"` es
 * el MISMO del panel (`kpis-stock-alcance`), a propósito: es el mismo concepto
 * y dos redacciones distintas se leerían como dos reglas distintas.
 */
function BadgeDeAlcance({ alcance }) {
  const actual = alcance === "actual";

  return (
    <span
      data-testid="kpi-detalle-alcance"
      data-alcance={alcance}
      className={`rounded-full px-2.5 py-1 text-xs font-bold ${
        actual
          ? "bg-(--color-atencion-suave) text-(--color-atencion)"
          : "bg-(--color-primario-suave) text-(--color-primario)"
      }`}
    >
      {actual ? "Siempre el stock de hoy" : "Del período elegido"}
    </span>
  );
}

/**
 * El aviso de que el panel y el detalle son dos fotos distintas.
 *
 * LA TRAMPA: `generadoEn` del detalle es SIEMPRE posterior al del panel, porque
 * es un pedido posterior. Compararlos solos dibujaría el cartel siempre y
 * nadie lo leería a la tercera vez.
 *
 * La condición real son las dos cosas juntas: que el número no coincida Y que
 * la foto sea posterior. Ahí sí cayó una escritura entre los dos pedidos, que
 * es el único caso en que el contrato dice que los totales pueden no cerrar.
 */
function Desfasaje({ resultado, esperado, panel, alRefrescarPanel }) {
  if (!esperado || !panel?.generadoEn) return null;

  const llego = resultado.total[esperado.campo];
  if (llego === undefined || llego === esperado.valor) return null;

  if (
    new Date(resultado.generadoEn).getTime() <=
    new Date(panel.generadoEn).getTime()
  ) {
    return null;
  }

  // Sin `role="alert"`: las dos respuestas fueron 200. No falló nada, hay un
  // dato nuevo.
  return (
    <div
      data-testid="kpi-detalle-desfasaje"
      className="mt-4 rounded-(--radius) bg-(--color-apagado) px-4 py-3 text-sm
                 text-(--color-texto)"
    >
      <p>
        El panel dice <strong>{formatear(esperado.valor)}</strong> y acá son{" "}
        <strong>{formatear(llego)}</strong>: alguien registró un movimiento
        después de que se dibujó el panel. El número de acá es el nuevo.
      </p>
      {alRefrescarPanel && (
        <button
          type="button"
          data-testid="kpi-detalle-refrescar-panel"
          onClick={alRefrescarPanel}
          className="mt-2 font-bold text-(--color-primario) underline
                     focus-visible:outline-2 focus-visible:outline-offset-2
                     focus-visible:outline-(--color-primario)"
        >
          Actualizar el panel
        </button>
      )}
    </div>
  );
}

/**
 * Un número con su etiqueta.
 *
 * Mismo patrón que `Indicador` de HU-22: el `textContent` del `-valor` es SOLO
 * el número, y la etiqueta va en `aria-label` como "<título>: <número>", porque
 * el `textContent` del conjunto sale pegado y no se puede leer.
 */
function Numero({ testId, titulo, valor, detalle }) {
  return (
    <div data-testid={testId} className="rounded-(--radius) bg-(--color-apagado) p-3">
      <p
        data-testid={`${testId}-valor`}
        aria-label={`${titulo}: ${formatear(valor)}`}
        className="text-xl font-extrabold tabular-nums text-(--color-texto)"
      >
        {formatear(valor)}
      </p>
      <p className="text-sm font-bold text-(--color-texto)">{titulo}</p>
      {detalle && (
        <p className="text-xs text-(--color-texto-apagado)">{detalle}</p>
      )}
    </div>
  );
}

/**
 * Los números del indicador y el del recorte.
 *
 * Son dos cosas distintas y conviene no mezclarlas:
 *
 * - `total.*` son los números del KPI COMPLETO y no dependen de los filtros:
 *   reconcilian contra el bloque del panel.
 * - `paginacion.total` es el conjunto YA FILTRADO: reconcilia contra el
 *   contador que el usuario clickeó.
 *
 * Por eso no se dibuja un "de N" tomado del panel al lado de las filas: con un
 * filtro coincide, con dos (estado + sinVentas, que son ortogonales) es más
 * angosto que cualquier número del panel y mentiría.
 */
function Totales({ indicador, total, paginacion, esperado }) {
  const ubicacionFiltrada = "ubicacion" in total;
  const coincide = esperado && paginacion.total === esperado.valor;

  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {TOTALES[indicador].map(({ campo, titulo }) => (
          <Numero
            key={campo}
            testId={`kpi-detalle-total-${TESTID_DE_TOTAL[campo]}`}
            titulo={titulo}
            valor={total[campo]}
          />
        ))}
      </div>

      {/*
        El grupo sin proveedor, cuando hay. Viaja aparte de `proveedores` en el
        panel y acá es además UNA FILA MÁS de la tabla, así que
        `paginacion.total` es `proveedoresConCompras + 1`: se dice, para que el
        +1 no se descubra contando filas.
      */}
      {indicador === "comprasPorProveedor" && total.sinProveedor && (
        <Numero
          testId="kpi-detalle-total-sin-proveedor"
          titulo="Compras sin proveedor cargado"
          valor={total.sinProveedor.compras}
          detalle={`${formatear(total.sinProveedor.unidades)} unidades · suma una fila más a la tabla`}
        />
      )}

      {/*
        Los TRES estados de `total.ubicacion`, que no son dos: sin filtro el
        campo NO VIENE; con una ubicación propia viene el objeto; con una de
        OTRO comercio viene en `null`, con 200 y sin filas. Un chequeo de
        truthiness aplastaría los tres a dos y se perdería el último, que es el
        que hay que explicar.
      */}
      {ubicacionFiltrada && total.ubicacion && (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Numero
            testId="kpi-detalle-total-ubicacion-unidades"
            titulo={`Unidades en ${total.ubicacion.nombre}`}
            valor={total.ubicacion.unidades}
          />
          <Numero
            testId="kpi-detalle-total-ubicacion-productos"
            titulo={`Productos en ${total.ubicacion.nombre}`}
            valor={total.ubicacion.productos}
            detalle="sólo los que tienen saldo positivo"
          />
        </div>
      )}

      <p
        aria-live="polite"
        className="mt-3 text-sm text-(--color-texto-apagado)"
      >
        <span data-testid="kpi-detalle-filas">
          <span
            data-testid="kpi-detalle-filas-valor"
            aria-label={`Filas en este recorte: ${formatear(paginacion.total)}`}
            className="font-bold tabular-nums text-(--color-texto)"
          >
            {formatear(paginacion.total)}
          </span>
        </span>{" "}
        {paginacion.total === 1 ? "fila" : "filas"} en este recorte
        {coincide && (
          <span data-testid="kpi-detalle-coincide">
            {" "}
            — coincide con el número que tocaste en el panel
          </span>
        )}
        .
      </p>
    </>
  );
}

/** Los filtros del indicador `stock`. Son los únicos que el endpoint acepta. */
function FiltrosDeStock({
  filtros,
  ubicaciones,
  elegirEstado,
  alternarSinVentas,
  elegirUbicacion,
}) {
  // Con una ubicación elegida, los otros dos quedan deshabilitados en vez de
  // desaparecer: desaparecer se lee como que la pantalla perdió controles.
  const porUbicacion = Boolean(filtros.ubicacionId);

  return (
    <div
      role="group"
      aria-label="Filtros del stock"
      data-testid="kpi-detalle-filtros"
      className="mt-4 flex flex-wrap items-center gap-2"
    >
      {FILTROS_DE_ESTADO.map(({ valor, etiqueta, testId }) => (
        <button
          key={testId}
          type="button"
          data-testid={testId}
          aria-pressed={!porUbicacion && filtros.estado === valor}
          disabled={porUbicacion}
          onClick={() => elegirEstado(valor)}
          className={`rounded-full px-3 py-1.5 text-sm font-bold transition-colors
                      disabled:cursor-not-allowed disabled:opacity-40
                      focus-visible:outline-2 focus-visible:outline-offset-2
                      focus-visible:outline-(--color-primario) ${
                        !porUbicacion && filtros.estado === valor
                          ? "bg-(--color-primario) text-white"
                          : "bg-(--color-apagado) text-(--color-texto)"
                      }`}
        >
          {etiqueta}
        </button>
      ))}

      {/*
        `sinVentas` y `estado` son ORTOGONALES, no cuatro cubos: un producto
        puede ser `normal` y además no haber vendido nada en el período. Por eso
        es un toggle aparte y no un cuarto valor de `estado`.
      */}
      <button
        type="button"
        data-testid="kpi-detalle-sin-ventas"
        aria-pressed={!porUbicacion && filtros.sinVentas}
        disabled={porUbicacion}
        onClick={alternarSinVentas}
        className={`rounded-full px-3 py-1.5 text-sm font-bold transition-colors
                    disabled:cursor-not-allowed disabled:opacity-40
                    focus-visible:outline-2 focus-visible:outline-offset-2
                    focus-visible:outline-(--color-primario) ${
                      !porUbicacion && filtros.sinVentas
                        ? "bg-(--color-primario) text-white"
                        : "bg-(--color-apagado) text-(--color-texto)"
                    }`}
      >
        Sin ventas en el período
      </button>

      {ubicaciones.length > 0 && (
        <label className="flex items-center gap-2 text-sm font-bold text-(--color-texto)">
          Ubicación:
          <select
            data-testid="kpi-detalle-ubicacion"
            value={filtros.ubicacionId ?? ""}
            onChange={(evento) => elegirUbicacion(evento.target.value)}
            className="rounded-(--radius) border-2 border-(--color-borde)
                       bg-(--color-tarjeta) px-2 py-1.5 font-normal"
          >
            <option value="">Todas</option>
            {ubicaciones.map((ubicacion) => (
              <option key={ubicacion.id} value={ubicacion.id}>
                {ubicacion.nombre}
              </option>
            ))}
          </select>
        </label>
      )}

      {porUbicacion && (
        <p
          data-testid="kpi-detalle-umbral-global"
          className="w-full text-sm text-(--color-texto-apagado)"
        >
          Las cantidades son las de esta ubicación, pero el mínimo y el estado
          son del producto completo, así que la columna «Mínimo» no se muestra
          acá. Y ojo: las unidades suman todas las filas de la ubicación,
          incluidas las que quedaron en 0, mientras que los productos cuentan
          sólo las de saldo positivo — por eso puede haber más filas que
          productos.
        </p>
      )}
    </div>
  );
}

/**
 * La tabla, o el vacío que corresponda.
 *
 * Son TRES vacíos distintos y cada uno tiene su propio testid, porque significan
 * cosas distintas y el E2E tiene que poder distinguirlos:
 *
 *   - ubicación ajena: 200 con `total.ubicacion` en `null`. No es un 403 a
 *     propósito: un 403 confirmaría que esa ubicación existe.
 *   - página pasada del final: 200 con `items: []` y `paginacion.total > 0`.
 *   - sin datos: `paginacion.total === 0`.
 *
 * Ninguno lleva `role="alert"`: los tres son respuestas 200 y no fallos.
 */
function Cuerpo({ indicador, resultado, filtros, pagina, irAPagina }) {
  const { items, paginacion, total } = resultado;

  // Por qué este vacío SÍ se construye, siendo igual de inalcanzable que el
  // cartel de "estado + sinVentas" que el docblock de `Totales` decide NO
  // construir.
  //
  // Inalcanzable lo es: el `<select>` se llena sólo con `panel.porUbicacion`,
  // o sea las ubicaciones del propio comercio, así que desde la pantalla no
  // hay forma de elegir una ajena. Y tampoco lo alcanza el E2E inyectando
  // `ubicacionId` con `page.route`, porque el filtro sale del estado de este
  // componente y no de la URL: la inyección cae en el vacío común. Hoy sólo lo
  // cubren los unitarios, que pueden fabricar la respuesta.
  //
  // La diferencia con el otro caso no es de grado. Acá el backend tiene una
  // conducta PROPIA y semánticamente distinta: para una ubicación de otro
  // comercio devuelve 200 con `items: []` y `total.ubicacion: null`,
  // deliberadamente NO un 403, porque un 403 confirmaría que esa ubicación
  // existe. Fundirlo con el vacío común le diría al usuario "no hay nada acá"
  // cuando la verdad es "esa ubicación no es tuya", que es otra cosa y tiene
  // otra salida.
  //
  // En el caso de los filtros combinados el backend no tiene ninguna conducta
  // propia: es sólo un conjunto más angosto, y ahí la resolución correcta era
  // no mostrar un "de N" que mentiría. Por eso uno se construye y el otro no.
  //
  // Los TRES estados, no dos: `ubicacion` AUSENTE es "no se filtró" (o una
  // respuesta anterior todavía en pantalla), `null` es "de otro comercio" y el
  // objeto es la ubicación propia. `!total.ubicacion` aplastaría los dos
  // primeros y acusaría de ajena a una ubicación propia mientras carga.
  if (filtros.ubicacionId && total.ubicacion === null) {
    return (
      <Vacio testId="kpi-detalle-ubicacion-ajena">
        Esa ubicación no es de tu comercio, así que no hay nada que mostrar.
        Elegí una de la lista.
      </Vacio>
    );
  }

  if (paginacion.total === 0) {
    return (
      <Vacio testId="kpi-detalle-vacio">
        No hay filas para este recorte. Probá con otro filtro o con otro
        período.
      </Vacio>
    );
  }

  if (items.length === 0) {
    return (
      <Vacio testId="kpi-detalle-pagina-vacia">
        Esta página quedó vacía: hay {formatear(paginacion.total)}{" "}
        {paginacion.total === 1 ? "fila" : "filas"} en total, pero ninguna acá.
        <button
          type="button"
          data-testid="kpi-detalle-volver-primera"
          onClick={() => irAPagina(1)}
          className="ml-1 font-bold text-(--color-primario) underline
                     focus-visible:outline-2 focus-visible:outline-offset-2
                     focus-visible:outline-(--color-primario)"
        >
          Volver a la primera
        </button>
      </Vacio>
    );
  }

  return (
    <>
      <Tabla indicador={indicador} items={items} filtros={filtros} />
      <Paginacion
        pagina={pagina}
        paginacion={paginacion}
        filas={items.length}
        irAPagina={irAPagina}
      />
    </>
  );
}

/** Un vacío informativo. SIN `role="alert"`: fue un 200, no un error. */
function Vacio({ testId, children }) {
  return (
    <p
      data-testid={testId}
      className="mt-4 rounded-(--radius) bg-(--color-apagado) px-4 py-3 text-sm
                 text-(--color-texto-apagado)"
    >
      {children}
    </p>
  );
}

const CLASES_TH =
  "px-3 py-2 text-left text-xs font-bold uppercase tracking-wide text-(--color-texto-apagado)";
const CLASES_TD = "px-3 py-2 text-sm text-(--color-texto)";
const CLASES_NUM = `${CLASES_TD} tabular-nums`;

/**
 * La tabla del detalle.
 *
 * `<table>` de verdad y no la lista con `<dl>` de HU-21: acá las filas son
 * homogéneas y lo que se hace con ellas es comparar columna a columna
 * —cantidad contra mínimo, unidades contra cobertura—, que es para lo que sirve
 * una tabla. Es además lo que pide la subtarea.
 *
 * NO se reordena nada en el cliente: el orden ya viene resuelto del backend, y
 * en `rotacion` y `comprasPorProveedor` es EL MISMO del panel a propósito, para
 * poder comparar lado a lado. En `stock` es por cantidad ascendente: lo que
 * está por faltar, primero.
 */
function Tabla({ indicador, items, filtros }) {
  const porUbicacion = Boolean(filtros.ubicacionId);

  return (
    <div className="mt-4 overflow-x-auto">
      <table
        data-testid="kpi-detalle-tabla"
        className="w-full border-collapse"
      >
        <caption className="sr-only">
          {TITULOS[indicador]}: las filas que componen el indicador
        </caption>
        <thead>
          <tr className="border-b-2 border-(--color-borde)">
            {indicador === "stock" && (
              <>
                <th scope="col" className={CLASES_TH}>Producto</th>
                <th scope="col" className={CLASES_TH}>Cantidad</th>
                {/* El umbral es del PRODUCTO, no del estante: en la vista por
                    ubicación se esconde para no mostrar "40 de un mínimo de
                    50" al lado de la etiqueta "Bien", que parece una
                    contradicción y no lo es. */}
                {!porUbicacion && (
                  <th scope="col" className={CLASES_TH}>Mínimo</th>
                )}
                <th scope="col" className={CLASES_TH}>Estado</th>
              </>
            )}
            {indicador === "rotacion" && (
              <>
                <th scope="col" className={CLASES_TH}>Producto</th>
                <th scope="col" className={CLASES_TH}>Ventas</th>
                <th scope="col" className={CLASES_TH}>Unidades</th>
                <th scope="col" className={CLASES_TH}>Stock actual</th>
                <th scope="col" className={CLASES_TH}>Cobertura</th>
              </>
            )}
            {indicador === "comprasPorProveedor" && (
              <>
                <th scope="col" className={CLASES_TH}>Proveedor</th>
                <th scope="col" className={CLASES_TH}>Compras</th>
                <th scope="col" className={CLASES_TH}>Unidades</th>
                <th scope="col" className={CLASES_TH}>Última compra</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((item) =>
            indicador === "comprasPorProveedor" ? (
              <FilaDeCompras key={item.proveedor?.id ?? "sin-proveedor"} item={item} />
            ) : indicador === "rotacion" ? (
              <FilaDeRotacion key={item.producto.id} item={item} />
            ) : (
              <FilaDeStock
                key={item.producto.id}
                item={item}
                porUbicacion={porUbicacion}
              />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Una fila de stock.
 *
 * NO lleva marca de "dado de baja": el backend filtra `p.activo` en el CTE
 * `saldos`, igual que el bloque del panel, así que `producto.activo` acá es
 * SIEMPRE `true`. Dibujar la marca sería código que no se puede alcanzar.
 * En `rotacion` y `comprasPorProveedor` sí puede venir en `false`, y ahí sí va.
 */
function FilaDeStock({ item, porUbicacion }) {
  return (
    <tr
      data-testid="kpi-detalle-fila"
      data-kpi-producto-id={item.producto.id}
      className="border-b border-(--color-borde)"
    >
      <td className={CLASES_TD}>
        <span className="font-bold">{item.producto.nombre}</span>
        <span className="block text-xs text-(--color-texto-apagado)">
          {item.producto.categoria}
        </span>
      </td>
      <td className={CLASES_NUM}>
        {formatear(item.cantidad)} {item.producto.unidadMedida}
      </td>
      {!porUbicacion && (
        <td className={CLASES_NUM}>
          {item.umbral > 0 ? formatear(item.umbral) : "sin mínimo"}
        </td>
      )}
      <td className={CLASES_TD}>
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-bold ${
            TONO_DE_ESTADO[item.estado]
          }`}
        >
          {NOMBRE_DE_ESTADO[item.estado]}
        </span>
      </td>
    </tr>
  );
}

function FilaDeRotacion({ item }) {
  return (
    <tr
      data-testid="kpi-detalle-fila"
      data-kpi-producto-id={item.producto.id}
      className="border-b border-(--color-borde)"
    >
      <td className={CLASES_TD}>
        <span className="font-bold">
          {item.producto.nombre}
          <DadoDeBaja activo={item.producto.activo} testId="kpi-detalle-producto-dado-de-baja" />
        </span>
        <span className="block text-xs text-(--color-texto-apagado)">
          {item.producto.categoria}
        </span>
      </td>
      <td className={CLASES_NUM}>{formatear(item.ventas)}</td>
      <td className={CLASES_NUM}>
        {formatear(item.unidadesVendidas)} {item.producto.unidadMedida}
      </td>
      <td className={CLASES_NUM}>{formatear(item.stockActual)}</td>
      <td className={CLASES_TD}>
        {/*
          `null` NO es cero: significa que no se vendió nada en el período, así
          que no hay ritmo con el que proyectar. Un "0 días" diría lo contrario
          —que se agota hoy— y es justo al revés.
        */}
        {item.diasDeCobertura === null ? (
          <span
            data-testid="kpi-detalle-cobertura-sin-ritmo"
            className="text-xs text-(--color-texto-apagado)"
          >
            sin ventas, no hay ritmo
          </span>
        ) : (
          <span
            data-testid="kpi-detalle-cobertura-valor"
            aria-label={`Días de cobertura: ${formatear(item.diasDeCobertura)}`}
            className="tabular-nums"
          >
            {formatear(item.diasDeCobertura)} días
          </span>
        )}
      </td>
    </tr>
  );
}

/**
 * Una fila de compras por proveedor.
 *
 * `proveedor` puede venir en `null`, y es el grupo de compras SIN PROVEEDOR
 * CARGADO: viene como UNA FILA MÁS para que la suma cierre contra `total`, así
 * que no se puede tocar `item.proveedor.nombre` sin chequear. Lleva el mismo
 * `kpi-detalle-fila` que las demás —para que contar filas siga funcionando— y
 * se distingue por `data-sin-proveedor` y por el testid de su celda.
 */
function FilaDeCompras({ item }) {
  const sinProveedor = item.proveedor === null;

  return (
    <tr
      data-testid="kpi-detalle-fila"
      data-sin-proveedor={sinProveedor ? "true" : undefined}
      data-kpi-proveedor-id={item.proveedor?.id}
      className="border-b border-(--color-borde)"
    >
      <td className={CLASES_TD}>
        {sinProveedor ? (
          <span
            data-testid="kpi-detalle-sin-proveedor"
            className="font-bold text-(--color-texto-apagado)"
          >
            Compras sin proveedor cargado
          </span>
        ) : (
          <span className="font-bold">
            {item.proveedor.nombre}
            <DadoDeBaja
              activo={item.proveedor.activo}
              testId="kpi-detalle-proveedor-dado-de-baja"
            />
          </span>
        )}
      </td>
      <td className={CLASES_NUM}>{formatear(item.compras)}</td>
      <td className={CLASES_NUM}>{formatear(item.unidades)}</td>
      <td className={CLASES_NUM}>{diaDeInstante(item.ultimaCompra)}</td>
    </tr>
  );
}

/**
 * La marca de dado de baja.
 *
 * La fila NUNCA se esconde: se le compró o se le vendió en su momento, así que
 * es parte del desglose, y esconderla haría que la suma de `items` no cerrara
 * contra `total`. Misma redacción y mismas clases que el panel de HU-22 y que
 * el historial de HU-21, en vez de una convención nueva.
 */
function DadoDeBaja({ activo, testId }) {
  if (activo !== false) return null;

  return (
    <span
      data-testid={testId}
      className="font-normal text-(--color-texto-apagado)"
    >
      {" "}
      (dado de baja)
    </span>
  );
}

const CLASES_BOTON_SECUNDARIO =
  "rounded-full border-2 border-(--color-borde) px-3 py-1.5 text-sm font-bold " +
  "text-(--color-texto) transition-colors disabled:cursor-not-allowed " +
  "disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 " +
  "focus-visible:outline-(--color-primario)";

/**
 * Los controles de paginación.
 *
 * Dos cosas que no son cosméticas:
 *
 * 1. Los botones se mueven con `pagina` —lo que se PIDIÓ— y no con
 *    `paginacion.pagina` —lo que volvió—. Mientras un cambio de página está en
 *    vuelo las dos difieren, y con la segunda los botones mienten: "Siguiente"
 *    vuelve a pedir la página que ya se está pidiendo. Es la corrección que ya
 *    tiene `SeccionAlertas` y que al historial de HU-21 todavía le falta.
 * 2. `limite` sale SIEMPRE de la respuesta y nunca del valor que se pidió: el
 *    backend recorta en silencio cualquier límite por encima de 200, y un
 *    contador armado con lo pedido mentiría.
 *
 * Con 0 filas `totalPaginas` es 0 y no 1, así que el `> 1` evita el absurdo de
 * un "Página 1 de 0".
 */
function Paginacion({ pagina, paginacion, filas, irAPagina }) {
  if (paginacion.totalPaginas <= 1) return null;

  const primeraFila = (paginacion.pagina - 1) * paginacion.limite + 1;

  return (
    <nav
      aria-label="Paginación"
      data-testid="kpi-detalle-paginacion"
      className="mt-5 flex flex-col items-center gap-3"
    >
      <div className="flex w-full items-center justify-between gap-3">
        <button
          type="button"
          data-testid="kpi-detalle-pagina-anterior"
          onClick={() => irAPagina(pagina - 1)}
          disabled={pagina <= 1}
          className={CLASES_BOTON_SECUNDARIO}
        >
          ← Anterior
        </button>
        <span
          data-testid="kpi-detalle-pagina-actual"
          className="text-sm tabular-nums text-(--color-texto-apagado)"
        >
          Página {pagina} de {paginacion.totalPaginas}
        </span>
        <button
          type="button"
          data-testid="kpi-detalle-pagina-siguiente"
          onClick={() => irAPagina(pagina + 1)}
          disabled={pagina >= paginacion.totalPaginas}
          className={CLASES_BOTON_SECUNDARIO}
        >
          Siguiente →
        </button>
      </div>
      <p
        data-testid="kpi-detalle-mostrando"
        aria-live="polite"
        className="text-sm tabular-nums text-(--color-texto-apagado)"
      >
        Mostrando {formatear(primeraFila)}–{formatear(primeraFila + filas - 1)}{" "}
        de {formatear(paginacion.total)}
      </p>
    </nav>
  );
}

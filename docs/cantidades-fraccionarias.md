# Diseño: cantidades fraccionarias

## En pocas palabras

Hasta ahora Surtivox solo sabía vender cosas enteras: 1 arroz, 2 aceites. Pero en una ferretería se vende 1,5 metros de cable o 2,25 kilos de clavos, y en cualquier tienda hay cosas que se pesan. Este documento cuenta cómo le enseñamos a la app a manejar fracciones sin que el inventario deje de cuadrar, qué decidimos y por qué, y qué falta para que llegue a las tiendas.

La idea central cabe en una línea: **cada cantidad se guarda como un número entero de milésimas**. 1,5 metros es 1500. Así las sumas son exactas, igual que ya lo son con el dinero.


Estado: las decisiones están cerradas y ya están hechos los pasos 1, 2 y 3 (núcleo, migración y operaciones) y la parte a del paso 4 (leer y mostrar). Falta la parte b del 4 (teclear fracciones) y los pasos 5 a 7. Fecha: 8 de diciembre de 2026.

## Para qué

Hoy Surtivox solo vende cantidades enteras. Una ferretería vende cable por metro, tornillos por unidad y cemento por kilo; una tienda de barrio vende queso por peso. Se verificó con una prueba que `computeLine` rechaza 1,5 y 0,5 con `quantity must be a non-negative integer`, y que el stock también se guarda como entero. `0000_init.ts` ya lo anotaba: "las cantidades son enteras; las unidades pesadas o fraccionarias son una migración posterior".

## Decisión propuesta

**La cantidad pasa a ser un entero en milésimas** (1,5 m se guarda como 1500). Es la misma regla que ya sigue el dinero: enteros exactos, sin decimales de punto flotante.

Por qué no decimales (`REAL`): 0,1 + 0,2 no es 0,3 en punto flotante. Con sumas de movimientos de stock, el error se acumula y el inventario deja de cuadrar. Con enteros, `SUM(quantity_delta)` es exacto.

Por qué tres decimales: cubre gramos (1 kg = 1000 g) y milímetros (1 m = 1000 mm). OSPOS usa la misma precisión (`decimal(15,3)`).

## Qué cambia

### Núcleo (`packages/pos-core`, `packages/types`)

- Un tipo de marca `Qty` (entero en milésimas), igual que `Minor`, con funciones para convertir desde y hacia texto con coma decimal (`"1,5"` ⇄ `1500`).
- `computeLine`: acepta `Qty` entero no negativo. El bruto de la línea es `redondeo_mitad_lejos_de_cero(precioUnitario × qty / 1000)`. Para cantidades enteras (múltiplos de 1000) el resultado es exacto, idéntico al de hoy. Para fracciones hay un único punto de redondeo, el de `money.ts`.
- `multiplyByQuantity` se reemplaza por una versión que recibe `Qty`. Hay que revisar `profit.ts`, `suggest.ts` y `suggestReorder.ts`, que también usan cantidades.

### Base de datos (migración nueva `0014`, sin tocar las existentes)

- Se multiplican por 1000 las columnas de cantidad: `sale_items.quantity`, `stock_movements.quantity_delta`, `return_items.quantity`, `purchase_items.quantity`, `stock_count_lines.expected_qty` y `counted_qty`, y `products.low_stock_threshold`.
- Nueva columna `products.allow_fraction` (0 o 1). Si es 0, el producto solo acepta múltiplos de 1000, así que un error de teclado no vende 0,001 de un producto por unidad.
- `products.unit` ya existe como texto libre (`unit` por defecto). Se mantiene; pasa a usarse para mostrar "m", "kg", "caja".

### Aplicación (`apps/mobile`)

- Todas las consultas que suman cantidades (hoy 14 con `SUM(quantity_delta)` o similares) siguen funcionando, pero muestran milésimas: hay que dividir al presentar.
- Pantallas que muestran o editan cantidades (14 archivos, entre ellos `CartBar`, `CheckoutSheet`, `ProductCard`, `ReceiptModal`, `QuickSaleModal`, `reports`, `new-purchase`, `stock-count`, `reorder`).
- Entrada de cantidades con coma decimal (es-CO) y paso configurable por producto.
- Recibos, reportes, CSV, respaldo y restauración.

### Sincronización con la nube

- Sube `SYNC_SCHEMA_VERSION` de 2 a 3. Los dispositivos con una versión anterior no deben subir filas con el significado viejo, o el stock de la nube mezclaría enteros y milésimas.
- Hay que revisar el Worker y su esquema (`schema.sql`, `migrations/`): si guarda cantidades, las existentes se convierten al desplegar.
- Los respaldos JSON antiguos no llevan la escala nueva. La restauración debe reconocer la versión del respaldo y multiplicar por 1000.

## Orden de trabajo (método rojo/verde en cada paso)

Paso 1 hecho: `computeLine` acepta `qty` (milésimas) además de `quantity` (unidades enteras), y el camino viejo no cambia. Es una convivencia transitoria para migrar los llamadores de a uno sin romper nada; al final del paso 4 se retira `quantity`.

1. Tipo `Qty`, conversiones y `computeLine` con pruebas: enteros idénticos a hoy, fracciones, redondeo, límites, entradas inválidas.
2. Migración `0014` con una prueba que parte de la base de `0013` con datos reales de prueba, y comprueba que el stock y los totales de ventas siguen iguales antes y después.
3. Operaciones de escritura (`checkoutOps`, `returnOps`, compras, conteo) con pruebas con `node:sqlite`.
4. Interfaz: entrada y presentación, con pruebas de cableado.
5. Respaldo y restauración, incluida la de respaldos antiguos.
6. Sincronización y Worker: versión de esquema 3.
7. Un solo cambio que toque la base de datos, publicado primero por `preview`.

## Estado del paso 3 (capa de operaciones)

Hecho y probado: venta, devoluciones, anulación, informes de ventas, conteo de inventario, compras, stock inicial de un producto nuevo, actualización del umbral de stock bajo y catálogo de arranque. Todo lo que escribe cantidades en la base lo hace en milésimas, con la guarda de fracciones sobre la tabla `units`: un producto por unidad rechaza 1,5 y la venta rápida solo admite enteros. La guarda no se fía de lo que mande la pantalla.

Hallazgos del paso, que el diseño no había previsto:

- **El dinero por cantidad estaba repartido por todo el código**, no solo en el cálculo del carrito: `reportOps` (costo de lo vendido y de lo devuelto), `countReport` (valor de las diferencias), `countDiff` y las compras multiplicaban cantidad por costo. Con milésimas cada una habría dado un valor mil veces mayor. Mi búsqueda por patrones de texto encontró cuatro y se dejó dos sin ver; las pruebas fueron lo que los encontró. Para una lista fiable hay que revisar a mano, no confiar en una expresión regular.
- **El vocabulario de unidades de la app ya existía** y mi primer catálogo lo ignoraba. Se corrigió la migración 0014, que no se había publicado.
- `createPurchase`, `createProduct` y `updateProductFields` vivían en `repos.ts` y no se podían probar; se extrajeron a `purchaseOps.ts` y `productOps.ts`.
- Al editar un producto, el umbral se habría multiplicado otra vez por mil al guardar; ya es simétrico.

Todavía **no sirve para publicar**. Hecho en las pantallas solo lo mínimo para que compile y no se corrompan datos: los puntos de contacto convierten con `qtyFromUnits` y siguen trabajando con enteros.

## Paso 4, parte a: leer y mostrar (hecho)

Con los datos ya en milésimas, la app vuelve a leer y mostrar todo como antes para los productos enteros. Es lo que hace seguro el cambio de la migración.

- Las consultas de lectura salieron de `repos.ts` a `readOps.ts` y se prueban con una base real: resumen del día, lista de ventas, más vendidos, stock bajo, reposición, compras y exportación de ventas.
- La consulta de productos (`productSelect.ts`) trae el stock en milésimas y la bandera de fracción de su unidad. El umbral de stock bajo por defecto son 5 unidades, o sea 5000.
- **La reposición se calcula en unidades**, no en milésimas. `suggestReorder` limita a 500 y redondea hacia arriba, así que con milésimas habría sugerido cantidades absurdas. Una prueba la compara contra una llamada directa en unidades.
- Todas las pantallas que muestran una cantidad leída de la base pasan por `showQty` o `unitsPhrase`: coma decimal, y solo exactamente uno va en singular. Una prueba de cableado deja por escrito las 14 pantallas y falla si alguna vuelve al texto anterior.
- El recibo que sale por el diálogo de impresión ya no calcula el precio unitario dividiendo; usa el de la venta.
- El CSV de productos escribe el stock con punto decimal y suma la columna `unit`, que la importación lee. Así 12,5 m de cable no se pierden en el viaje de ida y vuelta.

## Paso 4, parte b: teclear fracciones (pendiente)

Hoy todo se muestra bien, pero **la app todavía solo deja teclear enteros**. Falta:

- **El carrito.** Guarda la cantidad en unidades enteras (`cart.ts`). Debe guardarla en milésimas y aceptar una cantidad escrita (1,5) en los productos cuya unidad admite fracciones. Afecta a `ProductCard`, `CartBar`, `CheckoutSheet`, `scan`, `FrequentProductCard`, `QuickSaleModal` y `UnknownBarcodeSheet`. Los botones de más y menos siguen sumando uno.
- **Los campos de cantidad.** Stock inicial y umbral en `add-product`, la cantidad contada en `stock-count` (con `parseCountedQty` y la bandera del producto), y la cantidad de `new-purchase`.
- **La devolución** en `sale/[id]`: hoy el tope se redondea a unidades enteras.
- **La lista de unidades** de `add-product`: ofrecer `m`, `cm` y `gal`.
- **Los textos de unidad** de otras pantallas que pidan una cantidad.

El "modo pistola" (lector USB como teclado) se diseñará con el equipo que pase las pruebas de `pruebas-hardware.md`, no antes.

## Estado del paso 2 y advertencias

La migración `0014_fractional_quantities` ya existe en la rama. Multiplica por 1000 las siete columnas de cantidad y crea la tabla `units` con quince unidades: las doce que la aplicación ya ofrecía (`unit`, `pcs`, `pack`, `box`, `dozen`, `bulto`, `bottle`, `kg`, `g`, `L`, `ml`, `lb`) más `m`, `cm` y `gal`. Admiten fracciones las que se miden: `kg`, `g`, `L`, `ml`, `lb`, `m`, `cm` y `gal`.

- **No debe llegar a `main` ni publicarse sola.** El código de la aplicación todavía lee las cantidades como unidades: con esta migración, el stock de todas las tiendas se vería multiplicado por mil. Solo se publica junto con los pasos 3 a 5.
- **La sincronización con la nube lo rompería** si se deja para después. Las tablas de líneas son de solo añadir (`append`): las filas ya subidas a la nube conservan la escala vieja y no se vuelven a subir, así que otro teléfono que las descargue vería cantidades mil veces menores. El paso 6 tiene que resolverlo: subir `SYNC_SCHEMA_VERSION` a 3, que el Worker convierta lo guardado o que los teléfonos vuelvan a subirlo todo, y que un teléfono con versión vieja no mezcle escalas.
- La columna del código estándar de la unidad (el de la facturación electrónica) no se incluyó: no está verificada. Se añade en otra migración cuando se confirme.
- El `units` no se sincroniza: es un catálogo fijo cargado por la migración.
- Rendimiento medido: 300.000 movimientos y 20.000 productos se migran en 0,2 s en un portátil. En un teléfono será más lento, pero una tienda real tiene muchísimos menos.

## Riesgos

- **Es una migración de datos existentes** (ventas y stock reales de las tiendas). `RELEASING.md` lo advierte: volver al APK no deshace una migración ya aplicada. Hay que probarla en `preview` y en el Redmi, con un respaldo hecho antes.
- **Dispositivos mezclados.** Si una tienda sigue en una versión vieja mientras otra se actualiza, la sincronización debe frenar a la vieja, no mezclar escalas.
- **Superficie grande.** Tocar 14 pantallas y 14 consultas aumenta la probabilidad de un descuadre en el stock. Mitiga: una función única de presentación y pruebas de cableado que impidan mostrar milésimas crudas.
- **Redondeo.** Un nuevo punto de redondeo exige una decisión del propietario: redondear por línea o al total.

## Evidencia: cómo lo resuelven otros proyectos

Se leyó el código fuente de cuatro proyectos de punto de venta de código abierto (8 de diciembre de 2026). Solo se tomaron ideas de diseño y comportamiento. No se copió código: dos de ellos son GPL y OSPOS exige conservar su pie de página.

| Tema | OSPOS (MIT con cláusula) | ERPNext y POS Awesome (GPL) | InfoShop y qpos (MIT) |
|---|---|---|---|
| Almacenamiento de la cantidad | `decimal(15,3)`. Los decimales que se muestran son una opción (`quantity_decimals`, por defecto 0). El código de barras con peso divide por 1000 | Precisión de decimales configurable de 2 a 9. El factor de conversión entre unidades se guarda con 9 decimales | InfoShop: `decimal(10,2)`. qpos: entero, no puede vender fracciones |
| Importe de una línea | `cantidad × precio` con precisión arbitraria (`bcmul`), sin redondear la línea. Solo se redondea el descuento (mitad hacia arriba) | `importe = redondear(precio × cantidad, precisión)` en cada línea; después suma | qpos redondea totales con `round(float, 2)`: dinero en coma flotante |
| Ajuste final | Modo de redondeo de efectivo con siete variantes (incluidas redondear hacia arriba o abajo y a cinco centavos). Guarda `cash_adjustment_amount` | `rounded_total` según la fracción monetaria más pequeña, y la diferencia queda registrada como `rounding_adjustment` | No tienen |
| Cantidad entera obligatoria | No existe. Solo valida un decimal con signo | Bandera `must_be_whole_number` en la unidad ("marcar para no permitir fracciones") y validación en cada transacción | No tienen |
| Paso de entrada | No hay | No hay. La cantidad es un campo de texto numérico; solo se puede ocultar los decimales | No tienen |
| Catálogo de unidades | No existe. Solo `receiving_quantity` (unidades por paquete de compra) | Unidad con nombre, símbolo, código común CEFACT, categoría y la bandera anterior; por producto una tabla de conversiones | InfoShop: texto libre `unit_type` |

Reglas de rondeo de ERPNext: su método por defecto es el redondeo bancario "heredado", pero ofrece el redondeo comercial. Surtivox ya usa redondeo comercial (mitad lejos de cero).

## Decisiones, según la evidencia

1. **Decimales: tres.** OSPOS guarda tres y mide el peso en gramos. ERPNext permite hasta nueve. Los proyectos de dos decimales o enteros son los menos maduros y no cubren gramos ni milímetros.
2. **Redondeo: por línea**, a pesos enteros, como ERPNext. Razón: lo que se imprime en el recibo y, más adelante, en la factura electrónica son líneas, y su suma debe ser el total. [Inferencia] OSPOS lo evita no redondeando la línea y ajustando el efectivo al final. Ambos convergen en un **ajuste de efectivo explícito y aparte**, que Surtivox puede añadir más adelante sin cambiar este diseño.
3. **Paso: no hay paso por producto.** Ninguno de los proyectos lo tiene. La cantidad se escribe como número y los botones más y menos suman uno. La protección es la bandera por unidad (`allow_fraction`): los productos "por unidad" no aceptan fracciones.
4. **Unidad de medida: sí, con catálogo propio**, no solo texto libre. Una tabla pequeña (nombre, símbolo, `allow_fraction` y código estándar) sustituye al texto del producto, como en ERPNext. Semilla inicial: unidad, metro, centímetro, kilogramo, gramo, litro, galón, caja, paquete, par, docena. Las conversiones entre unidades (una caja de 100 tornillos) quedan para una segunda fase y usarían una precisión alta, como el factor de nueve decimales de ERPNext. El código estándar de la unidad es [Inferencia] el que la DIAN espera en la factura electrónica; hay que confirmarlo.

### Ideas nuevas que surgieron

- **Vender por monto:** OSPOS calcula la cantidad a partir de un total escrito ("véndeme $5.000 de esto") con `cantidad = total / precio`. Útil para granel y ferretería.
- **Redondeo de efectivo:** en Colombia no circulan monedas pequeñas. Un ajuste de efectivo explícito resuelve ese redondeo sin tocar las líneas.
- **El dinero de Surtivox ya es más estricto:** enteros exactos frente a la coma flotante con redondeo a precisión que usan ERPNext, qpos y otros.

## Fuera de alcance

- Precios por escala o por cliente, cotizaciones, varias sucursales y facturación electrónica. Son trabajos aparte.
- Impresión térmica y cajón monedero.

## Más adelante: herramientas de pruebas y calidad

- Playwright prueba interfaces web en un navegador real. Servirá cuando exista una versión web o de escritorio; la app actual es de React Native y no se prueba con él.
- SonarQube analiza calidad y seguridad del código. [Inferencia] El servidor autohospedado necesita bastante memoria, así que habría que medirlo antes de instalarlo en este equipo; existe una versión en la nube gratuita para repositorios públicos que conviene evaluar primero.
- Ninguna de las dos se instala sin aprobación, según `AGENTS.md`.

# Pruebas de hardware

Estado al 8 de diciembre de 2026. Es una guía para el propietario: qué equipos probar, cómo y qué cuenta como éxito. Nada de lo marcado "sin probar" se ha ejecutado.

## La verdad primero

**"Compatible con todo el hardware" no se puede prometer.** Hay cientos de modelos de lectores, impresoras y balanzas, y cada uno se comporta distinto. Lo que sí se puede ofrecer es una **lista de equipos probados**: se compra y se vende solo lo que está en esa lista. Este documento es la forma de construirla.

## Qué soporta hoy la aplicación (verificado en el código)

| Equipo | Estado |
|---|---|
| Cámara del celular como lector | Soportado. Lee EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, Code 93, ITF-14 y QR |
| Impresión de recibos | Soportado **por el diálogo de impresión de Android** o como PDF. El recibo se arma para papel de 58 mm, 80 mm o A4. No hay conexión directa a impresoras |
| Lector USB u OTG (pistola) | **Sin probar.** Funciona como un teclado: escribe el código y pulsa Enter. La aplicación no tiene un "modo pistola" que lo trate distinto de alguien tecleando |
| Lector Bluetooth en modo teclado (HID) | **Sin probar.** Mismo caso que el USB |
| Lector Bluetooth en modo SPP (puerto serie) | **No soportado.** No hay permisos ni librería de Bluetooth |
| Impresora térmica por comandos ESC/POS | **No soportado.** Hace falta desarrollo y una dependencia nueva |
| Cajón monedero | **No soportado.** Se abre con un pulso desde la impresora y necesita ESC/POS |
| Balanza con etiqueta de código de barras con peso | **No soportado.** Falta interpretar el peso dentro del código |
| Balanza conectada por serie o USB | **No soportado** |
| Datáfono | **No soportado** |

## Reglas para todas las pruebas

1. Usa un teléfono o tablet con la versión de la aplicación que se va a entregar, y datos de prueba, nunca los reales.
2. Anota el modelo exacto del equipo, la versión de Android y la versión de la app.
3. Haz cada prueba **tres veces**. Un fallo ocasional también cuenta como fallo.
4. Si algo falla, no lo "arregles" cambiando la configuración sin anotarla: pega aquí qué cambió.
5. Una prueba solo se considera pasada cuando cumple **todos** los criterios de la fila.

## Lector de códigos con cámara (soportado)

| # | Prueba | Cómo | Pasa si |
|---|---|---|---|
| C1 | Productos normales | Escanea 20 productos distintos, con la luz del local | Lee 19 o más a la primera, en menos de 2 segundos |
| C2 | Poca luz | Repite con la luz apagada a medias | Anota cuántos de 10 lee; sin criterio fijo, es información |
| C3 | Códigos dañados | Escanea 5 etiquetas arrugadas o con brillo | Anota cuántos lee |
| C4 | Duplicados | Mantén el código frente a la cámara 3 segundos | Suma el producto una sola vez, no varias |
| C5 | Cada formato | Un código de cada tipo: EAN-13, EAN-8, UPC-A, Code 128, QR | Todos los que tengas se leen |

## Lector USB u OTG y lector Bluetooth en modo teclado (sin probar)

Antes de comprarlo, confirma que el lector tenga modo "teclado" (HID o "USB keyboard"). Muchos traen un código de configuración en el manual para activarlo.

| # | Prueba | Cómo | Pasa si |
|---|---|---|---|
| L1 | Conexión | Conecta el lector al celular (con adaptador OTG si es USB) | El celular no pide ninguna aplicación; al escanear, aparecen dígitos en un campo de texto |
| L2 | Códigos completos | Abre un campo de texto y escanea 20 productos | Los 20 aparecen **completos**, sin dígitos perdidos ni repetidos |
| L3 | Final de línea | Escanea uno y mira si el cursor baja o se envía | Agrega el producto o ejecuta la búsqueda solo; si no, anota que el lector no manda Enter |
| L4 | Letras y símbolos | Escanea un Code 128 con letras y guiones | Los caracteres salen iguales; anota si cambian por el teclado del idioma |
| L5 | Teclado en pantalla | Mira si el teclado de Android se oculta al conectar el lector | Anota el comportamiento; si el teclado tapa la pantalla, es una molestia |
| L6 | Velocidad | Escanea 10 productos seguidos, uno tras otro | Todos entran; anota si alguno se pierde |
| L7 | Foco | Escanea sin tocar antes ningún campo | Anota si el código se pierde cuando no hay un campo seleccionado |

Si L3, L6 o L7 fallan, el problema suele tener arreglo en la aplicación (un "modo pistola" siempre enfocado). Ese desarrollo está pendiente y se hará con el equipo real que funcione en L1 y L2.

## Impresora térmica (por el diálogo de impresión de Android)

| # | Prueba | Cómo | Pasa si |
|---|---|---|---|
| I1 | Conexión | Instala la aplicación o el servicio de impresión del fabricante | La impresora aparece en la lista del diálogo de impresión de Android |
| I2 | Recibo de 58 mm | Elige 58 mm en los ajustes de la app e imprime una venta con 10 líneas | El texto no se corta por los lados ni queda diminuto |
| I3 | Recibo de 80 mm | Igual con 80 mm | Igual |
| I4 | Caracteres especiales | Un producto con tilde, ñ y símbolos | Se imprimen bien |
| I5 | Recibo largo | Una venta de 40 líneas | Sale completo y el papel no se desperdicia |
| I6 | Logo | Con el logo de la tienda activado | Se imprime nítido en blanco y negro |
| I7 | Fracciones | Una venta con 1,5 m y 0,25 kg | La cantidad sale con coma ("1,5") y el total cuadra con la pantalla |
| I8 | Corte de papel | Mira si corta solo o deja el papel sin cortar | Anota el comportamiento |
| I9 | Velocidad | Imprime 5 recibos seguidos | Los 5 salen, sin atascos |

Una impresora que **no aparezca** en el diálogo de Android (muchas térmicas baratas hablan solo ESC/POS) no sirve hoy. Eso no significa que sea mala: significa que hay que desarrollar el soporte directo, que es una decisión aparte.

## Cajón monedero

Hoy no hay soporte. Para decidir si desarrollarlo, anota:

- Marca y modelo del cajón y de la impresora a la que se conecta (cable RJ11 o RJ12).
- Si el cajón se abre desde la impresora al imprimir. Si es así, lo más probable es que necesite ESC/POS.

## Balanzas

Hoy no hay soporte. Para decidir, anota:

- ¿Imprime etiquetas con código de barras? Escanea una y copia el número: si empieza con 2 y tiene 13 dígitos, probablemente incluye el peso o el precio.
- ¿Se conecta a un computador por cable? ¿Con qué conexión?

## Teléfonos y tablets

Prueba la aplicación completa (vender, devolver, contar, imprimir) en al menos:

- El Redmi Note 9 con Android 12, que ya es el equipo de pruebas.
- Una tablet de 8 a 10 pulgadas.
- Un teléfono económico de menos de 3 GB de memoria.
- Un teléfono con Android 8 o 9, si tus clientes todavía los usan.

## Ficha de resultados (copiar una por equipo)

```
Equipo:
Marca y modelo exacto:
Versión de Android / de la app:
Fecha:
Quién probó:

Pruebas:   C1 [ ]  C2 [ ]  C3 [ ]  C4 [ ]  C5 [ ]       (lector con cámara)
           L1 [ ]  L2 [ ]  L3 [ ]  L4 [ ]  L5 [ ]  L6 [ ]  L7 [ ]   (lector teclado)
           I1 [ ]  I2 [ ]  I3 [ ]  I4 [ ]  I5 [ ]  I6 [ ]  I7 [ ]  I8 [ ]  I9 [ ]   (impresora)
Resultado: APROBADO / APROBADO CON LÍMITES / NO APTO
Notas (qué falló y cuándo):
```

## Cómo se arma la lista de equipos aprobados

1. Compra **un** equipo de cada modelo que quieras ofrecer, antes de vendérselo a nadie.
2. Pásale la ficha. Solo los que den APROBADO entran a la lista.
3. Guarda la lista en este documento, con modelo, precio y dónde se compra.
4. A un cliente solo se le vende o recomienda un equipo de la lista.
5. Cada vez que cambie la versión de la aplicación o de Android, repite al menos L1, L2, I1 e I7 con un equipo de la lista.

## Lista de equipos aprobados

Vacía. Nada se ha probado todavía.

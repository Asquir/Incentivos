# Mis Incentivos

Aplicación web para apuntar ventas y calcular el incentivo mensual según la
fórmula de incentivos de la empresa: la **fórmula piloto comerciales** (PDF de
septiembre de 2026) desde octubre de 2026, y la del email "Resumen nueva
fórmula de incentivos" para los meses anteriores.

Es un único fichero (`index.html`) sin dependencias: funciona abriéndolo en
cualquier navegador, en el móvil o en el ordenador. Los datos se guardan en el
propio dispositivo (localStorage), no salen a ningún servidor.

## Cómo funciona el cálculo

El incentivo se calcula en 4 partes encadenadas (la 4ª, pendiente de la
empresa, vale × 1 de momento):

**Parte 1 · Cuantitativa (facturación)** — la facturación del mes × un
porcentaje según tramo. El PDF habla de "Gross margin", pero sus ejemplos usan
la facturación y la empresa ha **confirmado** que es sobre la facturación:

| Nivel | Facturación | % |
|---|---|---|
| 1 | 0 – 20.000 € | 0,00 % |
| 2 | 20.001 – 40.000 € | 0,10 % |
| 3 | 40.001 – 55.000 € | 0,15 % |
| 4 | 55.001 – 65.000 € | 0,175 % |
| 5 | 65.001 – 80.000 € | 0,20 % |
| 6 | 80.001 – 100.000 € | 0,22 % |
| 7 | 100.001 € o más | 0,25 % |

**Parte 2 · Cualitativa (score)** — el resultado anterior × un multiplicador
según el score acumulado:

| Nivel | Score | Multiplicador |
|---|---|---|
| 1 | 0 – 100 | × 1,00 |
| 2 | 101 – 200 | × 1,50 |
| 3 | 201 – 350 | × 2,00 |
| 4 | 351 – 500 | × 2,25 |
| 5 | 501 – 650 | × 2,50 |
| 6 | 651 – 800 | × 2,75 |
| 7 | 801 o más | × 3,00 |

**Parte 3 · Attach CARE y SEGUROS** — dos multiplicadores más, uno por el % de
attach de CARE y otro por el de SEGUROS. Cada uno tiene sus propios cortes:

| Tramo | CARE | Seguros | Multiplicador |
|---|---|---|---|
| 1 | menos del 35 % | menos del 30 % | × 0,25 |
| 2 | 35 % – 40 % | 30 % – 32 % | × 0,75 |
| 3 | 40 % – 45 % | 32 % – 38 % | × 1 |
| 4 | 45 % o más | 38 % o más | × 1,25 |

> Nota: cada tramo empieza en su porcentaje (el 45 % exacto de CARE ya es
> × 1,25, el 35 % ya no es "<35"), igual que hacía el ejemplo del email.

**Parte 4 · Multiplicadores colectivos** — cuatro multiplicadores más sobre
el resultado de las tres primeras partes. Los datos se ponen **mes a mes** en
la ficha *Objetivos y tienda* (o tocando *Pon tu objetivo del mes* bajo el
incentivo), y se pueden actualizar cuando llegue el dato definitivo. Lo que no
se pone cuenta × 1.

| Multiplicador | × 0,95 (× 0,9) | × 1 | × 1,05 (× 1,1) |
|---|---|---|---|
| Objetivos (tuyo de facturación y de tienda) | ninguno: × 0,9 | solo uno | los dos: × 1,1 |
| Reseñas, delegación grande | hasta 30 | 31 – 40 | más de 40 |
| Reseñas, delegación mediana | hasta 20 | 21 – 30 | más de 30 |
| Reseñas, delegación pequeña | hasta 10 | 11 – 20 | más de 20 |
| Telefonía | < 65 % atendidas o nota < 7 | 65 – 80 %, nota ≥ 7 | ≥ 80 %, nota ≥ 7 |
| Reparaciones servicio técnico (SVT) | < 90 % | 90 – 100 % | ≥ 100 % |

> Notas: el PDF pone "menos de 30" y "entre 31 y 40", así que 30 justas
> quedaban sin tramo. **Confirmado por la empresa**: 30 reseñas es × 0,95, y la
> app aplica lo mismo a 20 en las medianas y a 10 en las pequeñas.
> El objetivo individual es una cifra de facturación en euros (**confirmado**):
> se cumple en cuanto la facturación del mes lo alcanza, y a mitad de mes el
> incentivo se calcula como si el mes acabara hoy, igual que los tramos.
> El objetivo de la tienda sin marcar cuenta como no cumplido, para no prometer
> de más.

El tamaño de la delegación (grande, mediana o pequeña) se elige una vez y vale
para todos los meses. "Borrar mes" quita las ventas pero no el objetivo ni los
datos de la tienda.

- **El objetivo del mes anterior, en un toque**: al abrir un mes nuevo, el
  diálogo ofrece "Como en octubre: 60.000 €" y la ficha recuerda cuánto era.
  Solo el objetivo: lo de la tienda es de cada mes.
- **Datos de la tienda compartidos**: reseñas, telefonía, reparaciones, el
  objetivo de la tienda y el tamaño de la delegación son iguales para todo el
  equipo. "Compartir datos de la tienda" manda un mensaje por WhatsApp con una
  línea de código (`INC-T1 2026-11 d=g t=1 r=42 l=82 c=8.1 s=95`); los demás
  tocan "Pegar de un compañero" y se rellenan solos. El objetivo de cada uno no
  viaja. Si el código es de otro mes, la app lleva a ese mes. Va con código y
  no con enlace porque en el iPhone un enlace abre Safari, que no comparte los
  datos con la app instalada.
- En los meses cerrados se habla en pasado ("te quedaste a 4.000 €"), y el
  resumen que se comparte lleva el objetivo y los multiplicadores de la tienda.

Cada paso se trunca al céntimo, como en el PDF. Ejemplos verificados contra él:

- 48.000 € → 72 € → × 2 (346 score) = 144 € → × 1,25 × 1,25 = **225,00 €**
- 71.000 € → 142 € → × 2,5 (510 score) = 355 € → × 1,25 × 1,25 = **554,68 €**

### Cada mes con su fórmula

Los meses anteriores a octubre de 2026 se siguen calculando con la fórmula del
email (5 tramos, attach 25 % / 45 % → × 0,25 / 0,75 / 1,35), que es la que se
cobró: el historial, la gráfica y el total del año no se reescriben. Al abrir
la app por primera vez tras el cambio, lo que cada uno tuviera en Ajustes pasa
a esos meses tal cual, con sus retoques, y las tablas nuevas entran desde
octubre. El mes de arranque se cambia en Ajustes → Fórmula piloto. Las copias
de seguridad de antes se migran igual al importarlas.

El % de attach se calcula automáticamente como *ventas con CARE (o SEGURO) ÷
ventas totales del mes*. Si el número no cuadra con el del sistema, el ✎ de
esas dos fichas pide **cuántos CARE o seguros llevas** y **cuántas unidades
centrales** — números, no un porcentaje: el % lo calcula la app y lo enseña
mientras se escribe. Las unidades centrales son el divisor de las dos fichas,
así que se escriben una vez y valen para CARE y para seguros. Lo mismo vale
para la facturación y el score: con el ✎ de su ficha se escribe la cifra del
sistema.
Esa cifra no se queda congelada, es el **punto de partida**: lo que se apunte
después se le sigue sumando (y lo que se borre, restando). Al volver a abrir
el ✎ aparece la cifra de ese momento, para corregir sobre ella. Dejando el
campo vacío se vuelve a la suma limpia de los apuntes.

## Funciones

- Alta de venta en segundos: importe, score y botones CARE / SEGURO.
- **IVA**: el buscador y el ticket enseñan el precio real (el que paga el
  cliente) y a facturación va el importe **sin IVA**, que es como lo cuenta la
  empresa. Debajo del importe se ve siempre lo que se va a registrar. Los
  seguros (AppleCare, Insurama) están exentos y cuentan enteros. El porcentaje
  se cambia en Ajustes y con 0 se desactiva. Cada venta guarda también el
  bruto, así que al editarla vuelve el precio con IVA y no se descuenta dos
  veces.
- Buscador con el catálogo de la empresa (2.149 servicios y accesorios con su
  precio y su score): al elegir un producto rellena importe, score y nota.
  Entiende las abreviaturas de tienda (buscar "funda" encuentra "FUN IPH16…")
  y coloca arriba lo que más apuntas.
- Búsqueda por SKU: están los 2.197 SKU del Excel, incluidos los de la tarifa
  Retail POS y los de las referencias que comparten nombre. Al buscar por
  referencia el resultado enseña cuál ha encontrado.
- Los productos propios (móviles, Macs… que no vienen en el Excel) pueden
  llevar también su SKU. Si lo que se escribe en el buscador parece una
  referencia, al crear el producto ya va puesta en su sitio. Se editan con el
  **✎ de su fila en el buscador** (precio, score o SKU) o desde
  Ajustes → Mis productos.
- **Varias unidades en un mismo apunte**: dos iPhone, o un iPhone y un iPad, en
  la misma factura cuentan como **dos unidades centrales** en los porcentajes,
  sin tener que partirla en dos ventas. Igual con los servicios: dos phoneCare
  cuentan como dos CARE. Sale a la vista al montar el ticket ("Venta ×2",
  "✓ CARE ×2") y en la lista de ventas. Las ventas apuntadas antes de esto
  siguen contando como una.
- Apunte de **accesorios**: suman a facturación y score, pero quedan fuera del
  cálculo de los porcentajes de attach (no los diluyen) y no admiten
  CARE ni seguro.
- Incentivo estimado siempre visible, con el desglose del cálculo.
- **Plus por responsabilidad**, **mes a mes** (un mes 150 €, otro 100 €): se
  pone en Ajustes, que enseña el del mes en vista y ofrece de un toque el del
  último mes que lo tenga. Se suma al incentivo de ese mes (no multiplica) y
  sale en el desglose con un `+` delante. Va aparte de lo que te deja cada
  venta y no altera lo que se ganaría subiendo de tramo.
  El plus que antes era uno para todos los meses pasó a cada mes con datos,
  hasta el actual, para que el historial no cambiara.
- Media diaria de facturación bajo el incentivo, en cualquier mes (también en
  los cerrados). Con un objetivo puesto, al lado aparece el ritmo que haría
  falta, así se ve de un vistazo lo que se lleva y lo que falta.
- **Objetivo del mes**: el de facturación que pone la empresa, uno por mes.
  Bajo el incentivo se ve cuánto falta con una barra, el ritmo diario que hace
  falta para llegar, y la línea de movimientos dice cuánto ganas al cumplirlo
  (cuenta en la Parte 4). Lo celebra al cruzarlo.
- Proyección a fin de mes: "a este ritmo acabarás el mes con ~X €". Cuenta
  **días de trabajo, no de calendario**: en Ajustes se indica cuántos días se
  libran a la semana (2 por defecto) y tanto la proyección como el "€ al día"
  del objetivo descuentan los que no se trabaja. Debajo, un campo por mes para
  **festivos y vacaciones**: se guardan con el mes (los de agosto no son los de
  septiembre) y se reparten a lo largo de él, así que ajustan la media que se
  lleva y los días que quedan. Con tope, para que nunca quede un mes sin
  ningún día de trabajo.
- **Lo que te deja cada venta**: el incentivo del mes (sin el plus) repartido
  entre las ventas, de modo que la suma da el incentivo. Primero se reparte
  entre lo que lo forma —lo facturado, el score y lo que suben CARE y seguros
  sobre su mínimo— con el valor de Shapley, porque se multiplican; luego cada
  pieza entre las ventas que la ponen (por importe, por puntos y entre las que
  llevan CARE o seguro). Antes era "cuánto bajaría el total sin esa venta" y,
  por los tramos, salían cifras sin sentido (entre todas sumaban diez veces el
  incentivo). Ejemplo: 40 ventas de 1.400 €, 18 con CARE y 13 de ellas con
  seguro → sin nada 3,53 €, con CARE 7,42 €, con los dos 12,37 €.
- Lo que falta para **subir de tramo**: una línea que va turnando los
  movimientos posibles (facturación, score, CARE o seguros) con lo que
  **ganarías de más** en cada uno, ordenados por esfuerzo y no por lo que dan.
  Cambian solos cada pocos segundos y tocándola pasa a la siguiente. Cada uno
  supone que lo demás no cambia; como la fórmula multiplica, hacer dos a la vez
  da más que sumar lo de cada uno, así que se añade una línea ⚡ con las dos
  más cercanas combinadas. Para comparar euros con puntos y
  con servicios, cada uno se mide en ventas medias propias.
- **Tu nómina**: una ficha con lo que vas a cobrar el mes en vista, para
  cualquier nómina. Se pone:
  - el sueldo fijo bruto (lo que suma la nómina sin la comisión ni el seguro)
    y el IRPF de la nómina;
  - el contrato (indefinido o temporal) y, si la nómina pone otros, los
    porcentajes de Seguridad Social. Sin escribirlos van los de la ley de cada
    año: contingencias comunes 4,70 % + MEI (0,15 en 2026, 0,17 en 2027, 0,18
    en 2028, 0,20 desde 2029; RDL 2/2023) y desempleo y formación 1,65 %
    (1,70 % temporal). Así en enero se ponen al día solos;
  - las pagas extra, prorrateadas o aparte en los meses que se marquen (de una
    a doce), con su importe;
  - un seguro que la nómina suma y vuelve a restar;
  - qué incentivo va en la nómina: el del mes o el del anterior;
  - y, solo para ese mes, otros conceptos (horas complementarias, festivos,
    atrasos: cotizan y llevan IRPF) y otros descuentos (anticipos, embargos:
    solo bajan el líquido).
  El desglose sigue el orden de la nómina, de los devengos al líquido a
  percibir, y la ficha enseña el total devengado y el total a deducir, como
  el pie. Como la nómina:
  - con las pagas aparte, la base de cotización lleva cada mes su prorrata
    (las pagas del año entre doce) y en el mes de la paga no sube: la paga
    solo lleva IRPF;
  - el seguro cotiza pero no lleva IRPF;
  - cada línea se redondea al céntimo por su cuenta.
  Comprobada contra una nómina real a tiempo parcial (sale al céntimo) y, en
  los tests, contra una calculadora aparte en céntimos enteros con 120 nóminas
  al azar de 2021 a 2030. El incentivo es lo cobrado si está apuntado y, si
  no, lo que calcula la app, con el plus; en el mes en curso dice también a
  cuánto llegaría a este ritmo. Los datos fijos se guardan desde el mes en que
  se ponen (los siguientes los heredan y cambiarlos después no toca los
  anteriores); lo de un solo mes va con ese mes. Viajan en la copia de
  seguridad y nunca se comparten. No entran las horas extra (cotizan aparte),
  las bajas ni los meses que no se trabajan enteros.
- **Meta de nómina**: se pone cuánto se quiere cobrar al mes, neto. En el mes
  en curso la ficha dice cuánto falta facturar y cuántos días es a tu ritmo
  ("te faltan 6.400 € de facturación, unos 3 días a tu ritmo"; si no da, el
  ritmo diario que haría falta). Es la cuenta al revés: el incentivo mínimo
  para que la nómina que lo lleva llegue a la meta (búsqueda al céntimo) y la
  facturación mínima que lo da vendiendo como hasta ahora, con el mismo score
  por euro y los mismos porcentajes de CARE y seguros (con menos de 5 ventas,
  los del mes pasado). Si el incentivo se cobra al mes siguiente, habla de la
  nómina del mes siguiente. Sin las pagas extra, que en su mes la cumplirían
  solas. En un mes cerrado dice si se cumplió o por cuánto no.
- **¿Ya tienes la nómina?**: del último día del mes al 15 del siguiente, el mes
  en curso pregunta lo cobrado de incentivo en la última nómina (la del mes
  anterior, o la de dos meses atrás si se cobra al mes siguiente) y se apunta
  sin cambiar de mes. ✕ deja de preguntar por ese mes.
- **Que no se pierdan los datos**: la app pide al navegador almacenamiento
  persistente (`navigator.storage.persist`) en cuanto hay ventas, y avisa de
  guardar copia con una barra arriba solo cuando hay algo que perder: un mes
  cerrado con ventas que no están en ninguna copia, 30 ventas sin copia, nunca
  una copia con 5 ventas (o la primera de hace una semana), o la última de hace
  más de dos semanas con ventas nuevas. ✕ la deja hasta mañana. Bajo los
  botones de abajo se ve cuándo fue la última copia y cuántas ventas hay desde
  entonces. La copia guarda la hora (`lastExportTs`), no solo el día.
- **Ventas que te bajan el incentivo**: solo puede pasar con una unidad sin
  CARE o sin seguro justo encima de un tramo. Cuenta en el porcentaje sin sumar
  arriba, y si lo deja por debajo del tramo baja el multiplicador de todo el
  mes (la facturación y el score solo suben). Con el mes del ejemplo (275,62 €,
  CARE en el 45 % justo y seguros en el 32,5 %), una venta más de 1.400 € sin
  nada lo deja en 169,50 €; con CARE y seguro, en 282,51 €. Mientras se apunta,
  el formulario lo dice: "Esta venta te baja 106,12 €", qué multiplicador baja
  y cuánto sumaría con el servicio que le falta. Se calcula con la venta ya
  metida en el mes, así que es justo lo que bajará el total. No sale al editar
  (corregir un importe también "baja"). Al guardarla, el aviso de tramo lleva
  los euros: "(−106,12 €)". En la lista no sale en negativo: baja el
  incentivo, y con él lo que deja cada venta.
- Aviso de riesgo: cuando quedan una o ninguna venta de margen antes de
  caer de tramo de attach, avisa y cifra lo que se perdería con la próxima
  unidad sin servicio, una como las tuyas de media. Si CARE y seguros están los
  dos al límite, lo dice junto ("sin CARE ni seguro te baja a × 1 y × 0,75:
  pierdes 106,12 €"); antes se quedaba en lo que bajaba uno solo. Las fichas
  de CARE y seguros muestran siempre el margen disponible
  ("aguantas 3 ventas sin CARE") y, debajo, cuántos servicios faltan para el
  siguiente tramo ("con 2 seguros más, × 1,25"): con los tramos de seguros tan
  pegados de la fórmula piloto, uno o dos cambian el multiplicador.
- Progreso hacia el siguiente tramo de facturación, score y attach.
- Historial por meses (navegación ‹ ›), lista de ventas por día y total
  estimado del año.
- **Ventas olvidadas, en su mes**: estando en un mes pasado, el formulario ya
  trae fecha de ese mes (su último día), así que lo que se apunte cae ahí y no
  en el mes de hoy.
- **Meses cerrados**: en un mes ya terminado no salen el aviso de riesgo ni la
  línea de lo que falta para subir, y las fichas hablan en pasado ("te
  quedaste a 1 seguro del × 1,25", "acabó en el tramo alto").
- **Lo que cobraste**: en un mes cerrado se apunta lo que puso la nómina y la
  app dice si acertó y por cuánto ("Cobraste 512,40 €, 116,58 € más de lo que
  calculó la app"). No cambia ningún cálculo; la gráfica (con ✓) y el total
  del año usan lo cobrado donde está apuntado.
- Mes de ejemplo para ver la app funcionando sin apuntar nada, con objetivo y
  datos de tienda incluidos. Se borra entero, sin tocar lo que ya tuvieras.
- Editar ventas, y borrar con botón Deshacer.
- Compartir el resumen del mes (hoja de compartir de iOS / WhatsApp).
- **Guardar copia** abre la hoja de compartir del móvil con el archivo de la
  copia (JSON): se manda uno mismo por WhatsApp o correo, o se guarda en
  iCloud. En el ordenador se descarga. Importar la recupera.
- **Novedades**: tras una actualización con cambios que contar, quien ya usaba
  la app ve una vez lo que no había visto. A quien la estrena no se le
  enseñan. Cada novedad lleva la versión en que salió (`data-v`) y la constante
  `NOVEDADES` dice cuál es la última.
- **Al volver a la app**: la app instalada se queda abierta en segundo plano
  días enteros. Al volver, si ha cambiado el día se pone al día (y si ha
  cambiado el mes, pasa al nuevo), sin perder lo que se estuviera apuntando.
- **Versión nueva**: al volver a la app, como mucho cada media hora, compara
  su código con el de la web publicada; si es otro, avisa arriba con un botón
  "Actualizar".
- **Ayuda con índice**: "Cómo se calcula" abre con un índice de la fórmula
  (las cuatro partes y los ejemplos) y del uso de la app.
- Funciona sin conexión una vez instalada (service worker), con icono
  propio en la pantalla de inicio.
- Gráfica de evolución de los últimos 6 meses (tocar una barra abre ese mes).
  El mes en curso enseña lo hecho relleno y, en contorno discontinuo, adónde
  llegaría a este ritmo ("~410 €"), para no compararlo a medias con meses
  enteros.
- Lista de ventas compacta: una tarjeta por día y una fila por venta, con el
  importe y el producto arriba, las etiquetas debajo y lo que aporta a la
  derecha. En móviles estrechos el producto baja a su propia línea.
- El desglose del incentivo va en dos líneas: las tres partes de siempre, y
  debajo, en piezas pequeñas, los multiplicadores de la tienda y el plus.
- Un mes sin ventas no se desglosa ni se pinta en rojo: sale "Apunta tu
  primera venta del mes" y CARE y seguros quedan en "—" hasta que hay ventas.
- Ajustes enseña primero lo de uso diario; las tablas de la fórmula van al
  final, plegadas tras "Ver tablas de la fórmula".
- **Modo claro u oscuro** a elección en Ajustes: Automático (sigue al sistema),
  Claro u Oscuro. Se aplica antes del primer pintado, así que la app no abre
  un instante con el tema equivocado, y la barra de estado del móvil también
  lo respeta.
- Ajustes con las tablas de la fórmula editables, por si la empresa las
  cambia (los tramos de attach de CARE y de seguros, cada uno por su lado),
  y el mes desde el que cuentan. Las tablas de la Parte 4 van en la fórmula y
  se ven en "Cómo se calcula"; los datos de cada mes, en la ficha *Objetivos y
  tienda*.
  "Valores del PDF" rellena las tablas originales y no cuenta hasta Guardar.

## Aviso importante sobre los datos

Safari borra el almacenamiento de una web tras varios días sin visitarla.
**Instalada en la pantalla de inicio esto no ocurre**, así que la app muestra
un aviso recordándolo mientras no esté instalada, y recuerda guardar una copia
si hace más de dos semanas de la última.

Safari y la app instalada **no comparten datos**: la app recién instalada
empieza vacía. Por eso el aviso de instalar, a quien ya tiene ventas en Safari,
le dice que guarde antes una copia; y la app instalada y vacía ofrece
"¿Tenías ventas en Safari? Importa tu copia".

## Publicar gratis para todo el equipo (GitHub Pages)

1. En GitHub: **Settings → Pages → Deploy from a branch**, elegir la rama y
   carpeta `/ (root)` y guardar.
2. La app queda en `https://<usuario>.github.io/Incentivos/`.
3. Cada persona la abre en su móvil y usa **Compartir → Añadir a pantalla de
   inicio**. Los datos de cada uno se guardan solo en su dispositivo.

## Uso en el móvil

Abrir la página y usar "Añadir a pantalla de inicio" (Compartir → Añadir a
pantalla de inicio en iPhone) para tenerla como una app más, con icono
propio y a pantalla completa.

## Tests

Prueban la app entera en un Chromium real (Playwright): los ejemplos del PDF,
cada corte de cada tramo, los meses con la fórmula del email, la migración de
lo guardado y de las copias, y los Ajustes.

```
node --test
```

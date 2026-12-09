# App Sol-EMP · guía para Claude (y para cualquier programador)

App web (PWA) de precierres de IVA e ISR del despacho Sol-EMP Soluciones Empresariales (Xalapa) y sus clientes.
En producción: https://app.solemp.com.mx · Hecha por Supernova.

## Cómo está armada
- Página estática en GitHub Pages (este repo, rama `main`). Sin frameworks ni compilación.
- `index.html`: estructura, CSS, splash, carga de supabase-js, PostHog y `app.js?v=N`.
- `app.js`: toda la lógica, por secciones marcadas con `/* ===== ... ===== */`
  (Supabase, tablas fiscales, estado `S`, `API`, cálculo `calcISR`/`calcIVA`, leer Excel, importaciones, arrastre, vistas, Excel/PDF, eventos).
- Botones: cada uno tiene `data-act="nombre"` y ejecuta `act.nombre()`; un solo manejador de clics.
- `sw.js`: service worker (caché). `supabase.sql`: esquema inicial.
- Base de datos: Supabase (Postgres + Auth). Tablas: clientes, movimientos, periodos (con `ajustes` jsonb), admins, accesos, perfiles, config, respaldos (copia semanal, solo admin).
  RLS en todas. Funciones: es_admin, es_mi_cliente, captura_abierta, lista_cuentas, poner_acceso, eliminar_cuenta, renombrar_grupo, cerrar_meses_terminados (pg_cron 12:05 am CDMX), hacer_respaldo (pg_cron domingo 2:10 am CDMX, guarda 12 semanas), aviso_cuenta_nueva (trigger + pg_net).

## Reglas al hacer cambios
1. Todo lo que ve el usuario va en **español de México**, claro y sin tecnicismos.
2. Diseño: espaciado y fino; debe verse bien en celular, tablet y computadora.
3. En cada publicación sube la versión en los tres lugares:
   `app.js` → `const APP_VER="1.xx"` · `index.html` → `app.js?v=xx` · `sw.js` → `CACHE="sol-emp-vxx"` y `app.js?v=xx`.
4. No cambies el cálculo fiscal sin comparar contra un Excel de precierre real del despacho.
   Regla vigente: los pagos provisionales que pasan al mes siguiente = el mayor entre ISR determinado y pagos anteriores.
5. El cliente nunca ve ni modifica el cálculo de impuestos; solo consulta meses anteriores. Respeta las reglas RLS.
6. Si el despacho escribe una cifra a mano (`ajustes._auto[reg][campo]="m"`), el arrastre automático no la toca.
7. Nunca pongas la llave secreta (service_role) ni contraseñas en el código, commits o mensajes. La llave pública en `app.js` es normal.
8. Toda tabla nueva lleva RLS y reglas antes de usarse. Cambios de base de datos con `create or replace` / migraciones.
9. Antes de cambios grandes, descarga el respaldo (Mi perfil → Descargar respaldo completo).
10. Prueba antes de publicar: entrar como admin y como cliente, capturar/editar/borrar una factura, descargar Excel y PDF, revisar la consola sin errores, ver en celular y computadora.

## Publicar
`git add -A && git commit -m "v1.xx: qué cambió" && git push origin main` → GitHub Pages publica en 1–2 minutos.

Más detalle: Manual técnico (PDF) que acompaña la entrega.

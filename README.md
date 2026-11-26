# Kaptura

Aplicación de escritorio en **TypeScript** para captura de pantalla multimonitor, anotaciones visuales, extracción de texto (OCR offline) y generación de guías paso a paso en HTML, PDF y Word.

## Funcionalidades principales

- **Captura multimonitor con lupa 5×:** congela todas las pantallas conectadas al mismo tiempo (incluso con resoluciones o escalados DPI distintos) y muestra una lupa de precisión con mira central y coordenadas en vivo.
- **Captura de pantalla completa:** captura inmediata del monitor activo y copiado automático al portapapeles.
- **Bandeja del sistema (Tray):** vive en segundo plano en Windows con menú rápido y atajos globales desde cualquier aplicación.
- **Workspaces e historial local:** organiza tus capturas por proyecto/workspace con persistencia local en disco.
- **Editor visual en Canvas:**
  - Flechas, recuadros, **pasos numerados (`1, 2, 3...`)**, texto y **pixelado** para ocultar datos sensibles.
  - Paleta de colores, grosor ajustable, deshacer, limpiar, copiar al portapapeles y guardar cambios.
- **OCR offline (`tesseract.js`):** extrae texto editable en español e inglés directamente desde cualquier captura.
- **Generador de guías paso a paso:** selecciona múltiples capturas y expórtalas en un clic a **HTML**, **PDF** o **Word (`.docx`)**.

## Arquitectura del monorepo

```text
kaptura/
├── apps/
│   ├── backend/   # NestJS API REST (http://127.0.0.1:3456/api)
│   ├── web/       # Vue 3 + Vite + TypeScript (Workspaces y Editor Canvas)
│   └── desktop/   # Electron + TypeScript (Tray, atajos globales y overlay multimonitor)
└── package.json   # npm workspaces
```

### Endpoints principales (NestJS)

| Método | Ruta | Descripción |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Estado de la API |
| `GET` / `POST` | `/api/workspaces` | Listar y crear workspaces |
| `GET` / `POST` | `/api/captures` | Listar y guardar capturas |
| `GET` / `PUT` / `DELETE` | `/api/captures/:id` | Consultar, actualizar o eliminar una captura |
| `GET` | `/api/captures/:id/image` | Obtener el archivo PNG de la captura |
| `POST` | `/api/captures/:id/ocr` | Extraer texto de la captura con OCR offline |
| `POST` | `/api/guides/export` | Exportar guía paso a paso en HTML |
| `POST` | `/api/guides/export/pdf` | Exportar guía paso a paso en PDF |
| `POST` | `/api/guides/export/docx` | Exportar guía paso a paso en Word (`.docx`) |

## Atajos de teclado

### Globales (desde cualquier ventana en Windows)
- `Ctrl + Shift + S` — Capturar región de pantalla (multimonitor con lupa 5×).
- `Ctrl + Shift + F` — Capturar pantalla completa.
- `Esc` — Cancelar selección en el overlay.

### Dentro del editor de anotaciones
- `Ctrl + Z` — Deshacer última anotación.
- `Ctrl + C` — Copiar imagen editada al portapapeles.
- `Ctrl + S` — Guardar cambios en el workspace.
- `Esc` — Volver a la galería.

## Requisitos

- **Node.js** 22 o superior
- **npm** 10 o superior
- **Windows** (probado en configuraciones de uno y múltiples monitores)

## Instalación y ejecución

```powershell
# 1. Instalar dependencias de todos los workspaces
npm install

# 2. Iniciar en modo desarrollo (API NestJS + Vue 3 + Electron)
npm run dev
```

### Compilar todo el proyecto

```powershell
npm run build
```

### Scripts individuales

- `npm run dev:backend` — Solo API NestJS (`http://127.0.0.1:3456/api`)
- `npm run dev:web` — Solo interfaz Vue 3 (`http://localhost:5173`)
- `npm run dev:desktop` — Solo cliente Electron

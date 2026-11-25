# Kaptura

Aplicación de escritorio para captura de pantalla, anotaciones visuales, gestión por workspaces y generación de guías paso a paso.

## Stack

- `apps/backend` — **NestJS** API REST (`http://127.0.0.1:3456/api`): workspaces, historial de capturas, almacenamiento de imágenes PNG y exportación de guías paso a paso en HTML imprimible a PDF.
- `apps/web` — **Vue 3 + Vite + TypeScript**: galería de capturas por workspace y editor visual en Canvas (flechas, recuadros, texto, pasos numerados y pixelado de datos sensibles).
- `apps/desktop` — **Electron + TypeScript**: icono en la bandeja del sistema, atajos globales, overlay congelado de selección de región con dimensiones en vivo, captura nativa y portapapeles.

## Atajos de teclado

- `Ctrl + Shift + S`: Capturar región de pantalla.
- `Ctrl + Shift + F`: Capturar pantalla completa.
- `Esc`: Cancelar selección en el overlay.

## Cómo ejecutar

```bash
npm install
npm run dev
```

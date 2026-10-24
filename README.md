# NovaCraft Launcher

> **Launcher de Minecraft Java Edition para Windows moderno, seguro y de alto rendimiento.**  
> Construido con **Electron + React 19 + TypeScript + Vite + Tailwind CSS**.

---

## 📌 Descripción del Proyecto

**NovaCraft Launcher** es una aplicación de escritorio diseñada para proporcionar una experiencia moderna, rápida e intuitiva a los jugadores de Minecraft Java Edition en Windows. El launcher combina una interfaz gráfica fluida construida en React y Tailwind CSS con un núcleo robusto en Electron y Node.js que maneja la autenticación segura, la detección automática de entornos Java, la gestión de múltiples instancias independientes, descargas concurrentes verificadas por SHA1 y soporte completo para modding y servidores.

---

## ✨ Características

### 🔐 Autenticación Flexible y Segura
- **Autenticación Oficial de Microsoft (OAuth2 con PKCE)**:
  - Flujo de autorización seguro mediante navegador del sistema y servidor de retorno local (`http://localhost:25565/auth/callback`).
  - Intercambio de tokens por Xbox Live (XBL), Xbox Live Security Token Service (XSTS) y tokens de acceso de Minecraft Services.
  - Almacenamiento seguro de tokens y credenciales utilizando la API nativa de cifrado de Electron (`safeStorage` / DPAPI de Windows).
  - Renovación automática y silenciosa de tokens (`refresh token`) antes de expirar.
  - Obtención automática del perfil del jugador, UUID y skin desde la API oficial de Mojang.
- **Perfiles Offline / Sin Conexión**:
  - Creación de perfiles locales independientes para partidas sin conexión a internet.
  - Generación estándar de UUID v3 determinista mediante hashing MD5 (`OfflinePlayer:<username>`), idéntico al comportamiento del servidor oficial de Minecraft.
  - Validación de nombres de usuario de Minecraft (1-16 caracteres alfanuméricos y guiones bajos).
  - Aislamiento estricto de perfiles offline mediante etiquetas de tipo explícitas (`type: 'offline'`).

### 🎮 Gestión Completa de Versiones de Minecraft
- **Manifiesto Oficial de Mojang (Piston Meta)**:
  - Consulta y análisis automático del manifiesto v2 oficial (`version_manifest_v2.json`).
  - Filtrado y soporte para versiones oficiales (**Releases**), versiones de prueba (**Snapshots**), y versiones históricas (**Beta y Alpha**).
  - Caché inteligente local con expiración automática (TTL) y modo de refresco forzado (`forceRefresh`).
  - Detección y listado de versiones ya instaladas localmente en el directorio de la aplicación.

### 🧩 Soporte Integral de Modloaders y Modding
- **Múltiples Modloaders Compatibles**:
  - Soporte de instalación y configuración para **Vanilla**, **Fabric**, **Forge**, **NeoForge** y **Quilt**.
- **Gestor de Mods y Modpacks**:
  - Integración preparada con la API de **Modrinth** para búsqueda, descarga y actualización de mods y modpacks.
  - Habilitación y deshabilitación selectiva de archivos `.jar` de mods con un solo clic.
  - Detección de dependencias y advertencia sobre incompatibilidades de versión.

### 📦 Gestión de Instancias Aisladas
- **Múltiples Perfiles e Instancias Independientes**:
  - Creación, clonación y eliminación de perfiles de juego completamente independientes.
  - Carpetas de datos aisladas para mundos, opciones, capturas de pantalla, resourcepacks, shaderpacks y mods.
  - Asignación personalizada de memoria RAM (mínima y máxima) y argumentos JVM por instancia.
  - Selección de versión de Java específica por instancia.

### ☕ Detección Inteligente de Java
- **Escaner Automático de Runtimes**:
  - Búsqueda en rutas estándar del sistema de Windows (`Program Files\Java`, `Adoptium`, `Microsoft OpenJDK`, `Corretto`, `Zulu`, `LOCALAPPDATA`, etc.).
  - Inspección de variables de entorno `JAVA_HOME` y `PATH`.
  - Detección precisa de versión mayor, arquitectura (x64 / ARM64), versión de compilación y fabricante (Vendor).
- **Asignación Automática Recomendada**:
  - **Minecraft 1.20.5+ y 1.21+** ➔ Requiere **Java 21**.
  - **Minecraft 1.17 hasta 1.20.4** ➔ Requiere **Java 17**.
  - **Minecraft 1.12 hasta 1.16.5 y anteriores** ➔ Requiere **Java 8**.
- **Validador de Ejecutables**:
  - Verificación en tiempo real de binarios `java.exe` personalizados seleccionados por el usuario.

### ⚡ Gestor de Descargas Optimizado
- **Cola de Descargas Concurrente**:
  - Límite configurable de descargas simultáneas para maximizar el uso del ancho de banda sin saturar la red.
  - Estados reactivos: en espera (`pending`), descargando (`downloading`), pausado (`paused`), completado (`completed`) y fallido (`failed`).
- **Verificación de Integridad**:
  - Descarga escalonada mediante archivos temporales `.tmp`.
  - Comprobación estricta de hash criptográfico **SHA1** antes de renombrar el archivo definitivo.
  - Limpieza automática de archivos temporales incompletos o corruptos.
- **Tolerancia a Fallos**:
  - Hasta 3 reintentos automáticos con retroceso exponencial (`exponential backoff`) ante interrupciones de red.
  - Soporte para reanudación de descargas interrumpidas mediante cabeceras HTTP `Range`.

### 🌐 Servidores y Mundos
- **Explorador de Servidores**:
  - Consulta y guardado de servidores multijugador favoritos.
  - Monitoreo de estado (Ping, MOTD, jugadores conectados y versión).
- **Gestión de Mundos**:
  - Exploración y respaldo rápido de partidas individuales guardadas (`saves`).

### 🎨 Experiencia de Usuario y Accesibilidad
- **Diseño Moderno y Fluido**:
  - Tema oscuro/claro con paleta refinada y efectos de desenfoque (`glassmorphism`).
  - Barra de título personalizada (`TitleBar`) adaptada al estilo de Windows 11.
  - Barra de progreso global y monitor de velocidad de transferencia en tiempo real.
- **Internacionalización (i18n)**:
  - Soporte completo en **Español** (idioma principal) e **Inglés**.

---

## 💻 Requisitos del Sistema

- **Sistema Operativo**: Windows 10 o Windows 11 (64-bit).
- **Node.js**: Versión 20.0.0 o superior (recomendado LTS Node 20 o 22).
- **Gestor de Paquetes**: `npm` (v10+) o `pnpm` (v9+).
- **Java Runtime Environment**: Java 8, 17 y 21 instalados para compatibilidad con todas las versiones de Minecraft.
- **Git**: (Opcional, para clonación y control de versiones).

---

## 🚀 Instalación y Desarrollo

Sigue estos pasos para clonar el repositorio, instalar dependencias y ejecutar el proyecto en tu entorno local:

```bash
# 1. Clonar el repositorio
git clone https://github.com/tu-usuario/novacraft-launcher.git
cd novacraft-launcher

# 2. Instalar las dependencias del proyecto
npm install

# 3. Configurar variables de entorno (ver sección de Autenticación)
cp .env.example .env

# 4. Iniciar en modo desarrollo con recarga en caliente (HMR)
npm run dev

# 5. Ejecutar la suite completa de pruebas unitarias
npm test

# 6. Ejecutar pruebas en modo observador (watch mode)
npm run test:watch

# 7. Compilar TypeScript y empaquetar la aplicación web
npm run build

# 8. Generar instalador y binarios portables para Windows (x64)
npm run package
```

---

## 🔑 Configuración de Autenticación Microsoft

Para habilitar el inicio de sesión oficial con cuentas de Microsoft/Xbox, es necesario registrar una aplicación pública en Microsoft Azure:

### Guía Paso a Paso:

1. **Acceder a Azure Portal**:
   Inicia sesión con tu cuenta de Microsoft en [https://portal.azure.com](https://portal.azure.com).

2. **Registrar una nueva aplicación**:
   - En la barra de búsqueda superior, escribe **Azure Active Directory** (o **Microsoft Entra ID**) y entra en la sección.
   - En el menú lateral, selecciona **Registros de aplicaciones** (*App registrations*) y haz clic en **Nuevo registro** (*New registration*).
   - Asigna un nombre a la aplicación (por ejemplo: `NovaCraft Launcher`).
   - En **Tipos de cuenta admitidos**, selecciona:
     *«Cuentas en cualquier directorio organizativo y cuentas de Microsoft personales (por ejemplo, Skype, Xbox)»* (*Multitenant and personal Microsoft accounts*).

3. **Configurar como Aplicación Pública de Escritorio**:
   - En la sección **URI de redirección (opcional)**, selecciona la plataforma **Aplicación pública/móvil y de escritorio (móvil y escritorio)**.
   - En la casilla del URI, añade:
     ```text
     http://localhost:25565/auth/callback
     ```
   - Haz clic en **Registrar** (*Register*).

4. **Obtener el Application (Client) ID**:
   - En la pantalla principal de tu nueva aplicación (pestaña **Información general** / *Overview*), busca el valor **Id. de aplicación (cliente)** (*Application (client) ID*).
   - Copia dicho identificador alfanumérico (formato UUID).

5. **Configurar el archivo local `.env`**:
   - En la raíz del proyecto `novacraft-launcher`, crea o edita tu archivo `.env`:
     ```env
     AZURE_CLIENT_ID=tu_id_de_aplicacion_aqui
     ```

6. **Seguridad y Client Secret**:
   > [!NOTE]
   > **NO es necesario generar ni configurar un Client Secret**. NovaCraft Launcher utiliza el protocolo de autorización **OAuth 2.0 con PKCE (Proof Key for Code Exchange)** diseñado específicamente para aplicaciones de escritorio y clientes públicos nativos.

---

## 📂 Estructura del Proyecto

A continuación se detalla la estructura modular de directorios del proyecto:

```text
novacraft-launcher/
├── .env.example                 # Plantilla de variables de entorno (AZURE_CLIENT_ID)
├── .gitignore                   # Exclusiones de Git (node_modules, out, dist, .env)
├── electron-builder.yml         # Configuración del empaquetador para Windows (NSIS, iconos)
├── electron.vite.config.ts      # Configuración de compilación unificada con electron-vite
├── package.json                 # Dependencias, scripts de ciclo de vida y metadatos
├── tsconfig.json                # Configuración principal de referencias TypeScript
├── tsconfig.node.json           # Configuración TS para Main process y Preload
├── tsconfig.web.json            # Configuración TS para Renderer (React)
├── vitest.config.ts             # Configuración del ejecutor de pruebas Vitest (v8, node)
│
├── src/
│   ├── main/                    # Proceso principal de Electron (Node.js nativo)
│   │   ├── main.ts              # Ventana principal, ciclo de vida y orquestador de IPCs
│   │   ├── auth/                # Módulo de autenticación
│   │   │   ├── microsoft.ts     # Flujo OAuth2 + PKCE con Microsoft, Xbox Live y Mojang
│   │   │   └── offline.ts       # Gestor de perfiles locales offline (UUID v3)
│   │   ├── downloads/           # Módulo de transferencias y red
│   │   │   └── manager.ts       # Gestor de descargas con cola concurrente y SHA1
│   │   ├── instances/           # Módulo de perfiles e instancias
│   │   │   └── manager.ts       # Gestión CRUD de instancias, configuración y aislamiento
│   │   ├── java/                # Módulo de entorno Java
│   │   │   └── detector.ts      # Detección en disco/PATH, versionado y validación de Java
│   │   ├── minecraft/           # Módulo central del motor de Minecraft
│   │   │   ├── assets.ts        # Descarga y verificación de assets, indexes y librerías
│   │   │   ├── index.ts         # Exportaciones centralizadas de Minecraft
│   │   │   ├── launcher.ts      # Construcción del classpath y proceso de ejecución del juego
│   │   │   ├── manifest.ts      # Descarga y caché del manifiesto de versiones de Mojang
│   │   │   ├── paths.ts         # Resolución de rutas canónicas (.minecraft, userData)
│   │   │   └── types.ts         # Interfaces de datos y paquetes de Minecraft
│   │   ├── security/            # Medidas de endurecimiento y seguridad
│   │   │   └── validator.ts     # Saneamiento de rutas (traversal) y URLs permitidas
│   │   └── storage/             # Almacenamiento local persistente
│   │       ├── credentials.ts   # Cifrado seguro de tokens mediante safeStorage
│   │       └── store.ts         # Almacén de configuraciones en JSON con escritura atómica
│   │
│   ├── preload/                 # Capa de aislamiento de Electron (Context Bridge)
│   │   └── preload.ts           # Exposición tipada de APIs hacia el renderizador
│   │
│   ├── renderer/                # Proceso de renderizado (React 19 + Tailwind CSS)
│   │   ├── index.html           # Plantilla HTML base
│   │   ├── components/          # Componentes visuales reutilizables
│   │   │   ├── Button.tsx       # Botones estilizados con soporte de variantes y spinners
│   │   │   ├── Input.tsx        # Entradas de texto accesibles con etiquetas de error
│   │   │   ├── Modal.tsx        # Cuadros de diálogo modales con transiciones
│   │   │   ├── ProgressBar.tsx  # Barras de progreso con indicadores de porcentaje y bytes
│   │   │   ├── Select.tsx       # Menús desplegables estilizados
│   │   │   ├── Sidebar.tsx      # Barra de navegación lateral fija
│   │   │   └── TitleBar.tsx     # Barra de título personalizada estilo Windows
│   │   ├── hooks/               # Custom hooks de React para lógica de estado
│   │   │   ├── useAuth.ts       # Gestión reactiva de sesión Microsoft y perfiles offline
│   │   │   ├── useDownloads.ts  # Suscripción a eventos de progreso de descarga
│   │   │   └── useSettings.ts   # Lectura y guardado de configuraciones del usuario
│   │   ├── locales/             # Textos y traducción (i18next)
│   │   │   ├── en.json          # Archivo de localización en inglés
│   │   │   ├── es.json          # Archivo de localización en español
│   │   │   └── i18n.ts          # Inicializador del motor i18n
│   │   ├── pages/               # Páginas de la interfaz de usuario
│   │   │   ├── AccountsPage.tsx # Gestión de cuentas Microsoft y perfiles offline
│   │   │   ├── HomePage.tsx     # Lanzamiento rápido, noticias e inicio de juego
│   │   │   ├── InstancesPage.tsx# Administración y configuración de instancias de juego
│   │   │   ├── ModpacksPage.tsx # Explorador e instalador de modpacks
│   │   │   ├── ModsPage.tsx     # Gestión de mods instalados (activar/desactivar)
│   │   │   ├── ServersPage.tsx  # Lista y estado de servidores multijugador
│   │   │   └── VersionsPage.tsx # Explorador y descarga de versiones de Minecraft
│   │   ├── styles/
│   │   │   └── globals.css      # Directivas de Tailwind CSS y estilos base
│   │   └── types/
│   │       └── api.d.ts         # Definición global de `window.api` para TypeScript
│   │
│   └── shared/                  # Código y contratos compartidos entre Main y Renderer
│       └── types.ts             # Tipos compartidos (Settings, Auth, Instancias, etc.)
│
└── tests/                       # Suite de pruebas automatizadas (Vitest)
    ├── downloads.test.ts        # Pruebas de cola, reintentos, SHA1 y límites concurrentes
    ├── java-detector.test.ts    # Pruebas de detección, recomendación y validación de Java
    ├── manifest.test.ts         # Pruebas del manifiesto de versiones y caché local
    ├── offline.test.ts          # Pruebas de UUID v3, validación y perfiles offline
    ├── settings.test.ts         # Pruebas de SettingsStore, concurrencia y persistencia
    ├── setup.ts                 # Configuración de Vitest, mocks de Electron y jsdom
    └── validator.test.ts        # Pruebas de seguridad contra path traversal y URLs
```

---

## 🛠️ Diagnóstico de Problemas Comunes

### 1. Java no detectado o versión incompatible
- **Causa**: Minecraft no encuentra un runtime de Java compatible con la versión elegida.
- **Solución**:
  - Verifica que la variable de entorno `JAVA_HOME` apunte a una instalación válida.
  - Para versiones modernas (Minecraft 1.20.5+ y 1.21), instala **Eclipse Adoptium Temurin 21** o **Microsoft OpenJDK 21**.
  - Para versiones intermedias (1.17 a 1.20.4), instala **Java 17**.
  - Para versiones clásicas (1.12.2 o anteriores), instala **Java 8**.
  - Desde los ajustes de la instancia o ajustes generales del launcher, puedes especificar manualmente la ruta exacta a `java.exe`.

### 2. Error de autenticación con Microsoft
- **Causa**: El `AZURE_CLIENT_ID` no está configurado, o no coincide la URI de redirección.
- **Solución**:
  - Asegúrate de haber copiado el archivo `.env.example` como `.env` e introducido un Client ID válido.
  - Confirma en el portal de Azure que tu aplicación tiene habilitada la plataforma de *aplicación móvil y de escritorio* con el URI de redirección: `http://localhost:25565/auth/callback`.
  - Asegúrate de que el puerto local `25565` no esté siendo utilizado por otro servidor de Minecraft o proceso en segundo plano durante el inicio de sesión.
  - Verifica que tu cortafuegos (*Windows Firewall*) no esté bloqueando conexiones entrantes locales en dicho puerto.

### 3. Descargas fallidas o archivos corruptos
- **Causa**: Conexión inestable a internet, problemas con el CDN de Mojang o falta de espacio en disco.
- **Solución**:
  - Comprueba que dispones de suficiente espacio libre en el disco principal donde se encuentra la carpeta `%APPDATA%\novacraft-launcher`.
  - El gestor de descargas reintentará automáticamente hasta 3 veces. Si una descarga falla por verificación SHA1, el launcher eliminará automáticamente el archivo temporal `.tmp` para evitar corrupciones.
  - Pulsa el botón de reintento en la vista de descargas.

### 4. Incompatibilidad de Mods y cierres inesperados (Crashes)
- **Causa**: Intentar cargar mods diseñados para un modloader distinto (ej: mods de Forge en una instancia de Fabric) o para otra versión de Minecraft.
- **Solución**:
  - Verifica en la página de **Mods** que todos los archivos correspondan exactamente a la versión de Minecraft y al loader configurado en la instancia.
  - Revisa que las librerías base (ej: *Fabric API* para Fabric, o *Cloth Config*) estén presentes si los mods lo requieren.

---

## 📋 Funcionalidades Pendientes y Roadmap

Algunas funciones del ecosistema requieren credenciales externas o servicios de terceros para estar 100% operativas en entornos de producción:

- **Autenticación en la Nube**: Requiere que el administrador registre su propio `AZURE_CLIENT_ID` en Microsoft Entra ID.
- **Búsqueda Avanzada en Modrinth / CurseForge**: Requiere cuotas de API de terceros y claves de aplicación para sincronización masiva de catálogos.
- **Sincronización en la Nube**: Funcionalidad futura para sincronizar configuraciones e instancias entre diferentes dispositivos mediante almacenamiento web.
- **Descargador Automático de Java (Adoptium API)**: Implementación de descarga desatendida de paquetes JDK portables para usuarios que no deseen instalar Java manualmente.

---

## 🛡️ Medidas de Seguridad Implementadas

NovaCraft Launcher ha sido diseñado siguiendo las directrices de seguridad recomendadas por la documentación oficial de Electron:

1. **Aislamiento de Contexto (`contextIsolation: true`)**:
   El entorno de ejecución de la ventana de renderizado está completamente separado del entorno de Node.js.
2. **Deshabilitación de Integración Node (`nodeIntegration: false`)**:
   Los scripts del renderizador no tienen acceso directo a `fs`, `child_process`, `net` ni APIs del sistema operativo.
3. **Preload Seguro con ContextBridge**:
   Todas las comunicaciones entre el frontend y el backend se realizan a través de un puente tipado y validado en `preload.ts`.
4. **Cifrado de Credenciales Locales**:
   Los tokens de acceso y actualización de Microsoft se cifran en el disco utilizando la API nativa de Windows `safeStorage` (Data Protection API - DPAPI). Ningún token o secreto se expone de forma directa al renderizador.
5. **Prevención de Travesía de Directorios (`Path Traversal`)**:
   La función `sanitizePath` bloquea ataques basados en `../` o rutas absolutas fuera del directorio base asignado a cada instancia.
6. **Validación de URLs y Dominios Permitidos**:
   Todas las solicitudes remotas de red están estrictamente restringidas al protocolo seguro `HTTPS` y a una lista blanca de dominios oficiales (`mojang.com`, `minecraft.net`, `microsoft.com`, `adoptium.net`, `modrinth.com`, etc.).
7. **Saneamiento de Entradas de Usuario**:
   Se eliminan caracteres de control y se imponen límites de longitud para prevenir inyecciones y errores de desbordamiento.

---

## 📄 Licencia

Este proyecto se distribuye bajo los términos de la **Licencia MIT**. Consulta el archivo `LICENSE` para más detalles.

---

## ⚖️ Aviso Legal

Este proyecto es un software independiente desarrollado por la comunidad y **NO** está afiliado, asociado, autorizado, patrocinado ni respaldado de ninguna manera por **Mojang Studios**, **Microsoft Corporation** ni ninguna de sus filiales o subsidiarias.

*Minecraft* es una marca registrada de **Mojang Studios**. Todos los logotipos, marcas comerciales, nombres de producto y recursos relacionados son propiedad de sus respectivos dueños.

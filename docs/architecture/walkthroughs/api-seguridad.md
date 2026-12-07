# Lectura de Codigo: API y Seguridad

Revisado el 2026-09-29, aplicacion 1.6.6. Esta guia explica el codigo existente,
no propone otra arquitectura. Complementa el [SDD](../sdd.md), los
[contratos HTTP](../../integration/api-contracts.md), [ADR-029](../adr/029-explicit-ciunac-bff-policy.md)
y [ADR-030](../adr/030-pragmatic-security-boundaries.md).

## 1. Para que existe esta API

Next.js funciona aqui como Backend for Frontend (BFF): las rutas API se ejecutan
en Node.js, aunque pertenezcan al repositorio frontend. Protegen credenciales,
verifican CAPTCHA y sesiones, validan entradas y llaman al backend externo.
No sustituyen la persistencia de CIUNAC ni envian SMTP directamente.

Hay seis Route Handlers y dos auxiliares en app/api. No son ocho servicios
desplegados por separado. modules/security contiene capacidades de seguridad,
no los precios ni las reglas academicas de cada feature.

| Pieza | Responsabilidad | No hace |
| --- | --- | --- |
| Cliente de seguridad | Envia datos a rutas same-origin y devuelve resultados a la UI | Generar/verificar OTP o conocer secretos privados |
| Route Handler | Coordina entrada, permisos, efectos y respuesta HTTP | Renderizar pantallas o resolver por si solo todas las reglas de negocio |
| Politica BFF | Decide que operacion corresponde a una ruta y que sesion requiere | Validar el contenido completo de cada DTO |
| Validador BFF | Valida transporte y selecciona el validador publico del feature | Ejecutar todos los flujos importados |
| Seguridad comun | OTP, CAPTCHA, cookies, origen, errores y entorno | Demostrar por si sola la propiedad de cada recurso |
| Feature/server | Valida su contrato, precio, perfil o catalogo segun corresponda | Exponer su infraestructura interna a otros features |
| ciunacRequest | Transporte privado a CIUNAC, no-store y normalizacion basica | Autorizar al usuario ni validar schemas de todas las respuestas |

Las lecturas de catalogos, resultados y QR hechas por Server Components pueden
usar funciones server-only directamente: no deben confundirse con llamadas del
navegador a /api/ciunac. Para la consulta publica QR, ver
[consulta-certificado](consulta-certificado.md); para la descarga privada, ver
[consulta-solicitud](consulta-solicitud.md).

## 2. Endpoints y efectos

Todos los endpoints de seguridad son POST. El proxy CIUNAC admite GET, POST y
PATCH dentro de su allowlist. Las escrituras exigen Origin coincidente con
APP_BASE_URL; el GET del proxy no ejecuta esa comprobacion, pero exige sesion.

| Endpoint | Entrada | Permiso y respuesta exitosa | Efecto |
| --- | --- | --- | --- |
| /api/security/otp/request | email, purpose, captchaToken | CAPTCHA valido; 202 { ok: true, expiresInSeconds, resendInSeconds } | Llama a mailer e instala desafio cifrado solo tras aceptacion HTTP |
| /api/security/otp/verify | email, purpose, code | Desafio coincidente y codigo valido; 200 { ok: true } | Limpia desafio y crea sesion de correo; en errores puede reducir intentos o borrar desafio |
| /api/security/consulta | documento, type, captchaToken | CAPTCHA valido; 200 { ok: true, found } | Consulta solicitudes y solo con found=true escribe cookie de consulta |
| /api/security/notifications | type, reference | Sesion OTP compatible; 202 { ok: true, receiptId } | Notifica al email de la sesion y guarda comprobante |
| /api/security/ubicacion/profile | isCiunacStudent | Sesion UBICACION; 200 { ok: true } | Guarda la declaracion de perfil en cookie cifrada |
| /api/ciunac/[...path] | Path permitido y body segun operacion | Sesion/proposito requerido; 200 con datos o 204 sin cuerpo | Reenvia la operacion validada a CIUNAC |

Estos contratos no significan que todos los 2xx del backend se copien literalmente:
el proxy devuelve JSON con 200, o 204 cuando ciunacRequest entrega null. Los errores
de las rutas usan `{ ok: false, error: { code, message }, correlationId }` y su status.

## 3. Archivos y funciones de app/api

| Archivo | Funciones | Responsabilidad y conexiones |
| --- | --- | --- |
| [ciunac/route.ts](../../../app/api/ciunac/[...path]/route.ts) | GET, POST, PATCH; handle | Los exports fijan el metodo; handle valida path, resuelve operacion, lee sesiones, autoriza, valida y reenvia |
| [proxy-policy.ts](../../../app/api/ciunac/proxy-policy.ts) | resolveCiunacProxyOperation | Traduce metodo/path a operacion; null implica rechazo |
| Mismo archivo | getCiunacProxySessionKind, isCiunacProxyOperationAuthorized, assertCiunacProxyAccess | Distingue cookie OTP/consulta, evalua permisos y convierte ausencia/incompatibilidad en 401/403 |
| Mismo archivo | isRequestTypeAllowedForPurpose | Relaciona tipos 1-4 con CERTIFICADO, 5-6 con CONSTANCIA y 7 con UBICACION |
| [proxy-validation.ts](../../../app/api/ciunac/proxy-validation.ts) | validateCiunacProxyBody | GET no tiene body; uploads y JSON siguen ramas distintas. Devuelve el payload que se enviara |
| Mismo archivo | validateCiunacProxyResponse | Solo verifica que el cargo devuelto pertenezca al tipo del flujo; otras operaciones no se validan aqui |
| Mismo archivo | validateRequest, readRequestTypeId | Autoriza el tipo y llama a un solo feature; ubicacion recibe un envoltorio request/documentNumber |
| Mismo archivo | validateStudentRequest, assertVerifiedEmail | Schema comun de estudiante de certificados/constancias y correo igual al verificado |
| Mismo archivo | readUpload | Comprueba multipart, tamano declarado y archivo; delega extension/firma a politica elegida |
| Mismo archivo | requireVerifiedSession, parseOrReject | Guardas internas de sesion y parse Zod con error seguro |
| [otp/request/route.ts](../../../app/api/security/otp/request/route.ts) | POST | Origen -> schema -> Google -> crear desafio -> mailer -> Set-Cookie y tiempos |
| [otp/verify/route.ts](../../../app/api/security/otp/verify/route.ts) | POST | Compara email/proposito, evalua codigo y escribe/limpia las cookies segun resultado |
| [consulta/route.ts](../../../app/api/security/consulta/route.ts) | POST | Google -> consultas/server -> found; no carga textos auxiliares |
| [notifications/route.ts](../../../app/api/security/notifications/route.ts) | POST | Valida tipo/proposito, obtiene destinatario de sesion y genera receiptId tras mailer |
| [ubicacion/profile/route.ts](../../../app/api/security/ubicacion/profile/route.ts) | POST | Usa schema y escritor publico de solicitud-ubicacion/server |

### Recorrido del proxy

```mermaid
flowchart TD
    Browser[Cliente del feature] --> Route[GET / POST / PATCH del proxy]
    Route --> Path[Validar segmentos y resolver operacion]
    Path --> Known{Ruta permitida?}
    Known -->|No| Deny[Error normalizado sin llamada al proveedor]
    Known -->|Si| Session[Leer sesiones y autorizar operacion]
    Session --> Allowed{Sesion compatible?}
    Allowed -->|No| Deny
    Allowed -->|Si| Body[Validar origen en escritura y entrada]
    Body --> Feature[Validador aplicable del feature o transporte]
    Feature --> HTTP[ciunacRequest con API key privada]
    HTTP --> CI[API CIUNAC]
    CI --> Check[Control del tipo de cargo cuando aplica]
    Check --> Result[JSON / 204 / error normalizado]
    Result --> Browser
```

Un error lanzado en cualquiera de las etapas se captura por handleSecurityRoute.
Si ocurre antes del forwarding, no se realiza la escritura al proveedor; algunas
validaciones de negocio si consultan catalogos o duplicidad antes de decidir.

proxy-validation importa APIs publicas de los cinco registros. Es composicion,
no una dependencia del dominio de beca respecto al dominio de ubicacion. Un
POST de beca no ejecuta los validadores de certificados o ubicacion. Los imports
estaticos si deben resolverse al compilar: un archivo roto de ubicacion puede
impedir construir el proxy aunque se este probando beca.

Compartir /upload/becas responde al contrato externo: BECA elige su politica
de documentos y UBICACION su politica de certificado academico. No es razon
para trasladar sus reglas de negocio a un shared generico.

## 4. Archivos y funciones de modules/security

### Cliente, contratos y OTP

| Archivo | Funciones o contratos | Responsabilidad y consumidores |
| --- | --- | --- |
| [client/security-client.ts](../../../modules/security/client/security-client.ts) | postSecurity | POST con requestJson compartido; rechaza payload falsy. El generico TypeScript no valida respuestas en runtime |
| Mismo archivo | requestOtp, verifyOtp | Usadas por email-verification-form y la verificacion propia de alumno nuevo |
| Mismo archivo | consultByDocument, isConsultationCheckResponse | Usadas por ConsultaForm; comprueban ok=true y found boolean |
| Mismo archivo | sendSecureNotification | Consumida por mailApiRepository para notificar una referencia sin repetir persistencia |
| [client/use-otp-timers.ts](../../../modules/security/client/use-otp-timers.ts) | useOtpTimers; start, reset | Calcula plazos visuales desde la respuesta del servidor; start los reinicia, reset limpia UI sin revocar cookies |
| Mismo archivo | formatOtpTime, remainingSeconds | Formato mm:ss y redondeo de segundos restantes; no validan un codigo |
| [domain/security.types.ts](../../../modules/security/domain/security.types.ts) | OtpPurpose, ConsultationType, NotificationType | Vocabularios distintos para registro, consulta y correo; REGISTER corresponde a NUEVO |
| [server/schemas.ts](../../../modules/security/server/schemas.ts) | otpRequestSchema, otpVerifySchema | Entradas estrictas; normalizan email, validan proposito y forma de token/codigo, no su autenticidad |
| Mismo archivo | consultationSchema, notificationSchema | Documento/tipo/CAPTCHA o tipo/referencia; no aceptan email destinatario de notificacion |
| [server/otp.ts](../../../modules/security/server/otp.ts) | generateOtpCode | randomInt genera seis digitos sin cero inicial; mailer recibe number |
| Mismo archivo | hashOtp, hashesMatch | HMAC vinculado a challengeId y comparacion timingSafeEqual de buffers |
| Mismo archivo | createOtpChallenge | Comprueba historial recibido, crea ID, HMAC, vencimiento e intentos; devuelve desafio y codigo para enviar |
| Mismo archivo | verifyOtpCode | Devuelve exito o rechazo con desafio actualizado; no modifica cookies por si sola |
| [server/captcha.ts](../../../modules/security/server/captcha.ts) | verifyCaptchaToken | Llama a Google siteverify con secreto privado y timeout de 10 s; exige success=true |

Los hooks limpian su intervalo al desmontar/reiniciar y dejan de actualizar al
vencer el plazo visual. Como start usa el reloj local al recibir la respuesta,
el contador no prueba la vigencia server-side. Tampoco el token CAPTCHA presente
en el formulario demuestra que Google lo haya validado.

### Sesiones y cifrado

Todas las siguientes funciones de sesion viven en
[server/session.ts](../../../modules/security/server/session.ts).

| Funciones | Responsabilidad | Consumidores |
| --- | --- | --- |
| readOtpChallenge, writeOtpChallenge, clearOtpChallenge | Leer desafio, guardar nuevo/reducido o expirar cookie | OTP request/verify |
| readVerifiedSessionFromRequest, readVerifiedSession | Lectura vigente desde NextRequest o cookies(); proposito opcional | BFF, notificaciones, perfil y paginas de proceso |
| writeVerifiedSession | Normaliza email y emite permiso temporal para un flujo | OTP verify exitoso |
| writeConsultationSession | Emite permiso temporal documento/tipo | Consulta encontrada despues de CAPTCHA |
| readConsultationSessionFromRequest | Lee cookie vigente; no compara documento ni tipo por si sola | BFF, que comprueba tipo para documentos digitales |
| readConsultationSession | Compara tipo/documento si se proporcionan | Paginas de resultados de solicitudes y ubicacion |
| writeNotificationReceipt | Vincula receiptId, tipo y referencia en cookie | Notificaciones despues de mailer |
| readNotificationReceipt | Comprueba vigencia, ID, tipo y referencia opcional | Paginas de finalizacion |
| defineCookie, readRequestCookie, readServerCookie | Definiciones y adaptacion de las dos APIs de lectura de cookies | Funciones publicas anteriores |
| decodeCookie | Descifra, valida estructura y aplica expiracion configurada | Ambos lectores internos |
| writeCookie, clearCookie, cookieOptions | Cifrado y Set-Cookie con atributos uniformes; limpieza con maxAge=0 | Escritores publicos |
| isOtpChallenge, isVerifiedSession, isConsultationSession, isNotificationReceipt | Guardas de forma del payload; no son comprobaciones de propiedad del recurso | Definiciones de cookie |
| isPurpose, isRecord | Ayudas para validar vocabulario y objeto no nulo | Guardas anteriores |

| Cookie | Datos principales | Duracion implementada |
| --- | --- | --- |
| ciunac_otp_challenge | ID, email, proposito, HMAC, intentos, envios, vencimiento | Cookie 15 min; codigo 5 min |
| ciunac_verified_session | Email verificado, proposito y vencimiento | 15 min |
| ciunac_consultation_session | Documento, tipo y vencimiento | 10 min |
| ciunac_notification_receipt | ReceiptId, tipo, referencia y vencimiento | 15 min |

Las cuatro usan HttpOnly, SameSite=Strict, path=/ y Secure en produccion. El
desafio se puede descifrar aunque su codigo haya vencido: verifyOtpCode informa
OTP_EXPIRED y createOtpChallenge utiliza el historial para limitar reenvios. Las
otras lecturas rechazan payloads vencidos. No hay Redis ni base de sesiones.

La quinta cookie, ciunac_location_profile, pertenece al feature ubicacion y se
documenta aqui solo como dependencia. Guarda perfil declarado y vencimiento de
15 min con atributos equivalentes. No contiene email ni ID de sesion; el codigo
exige sesion UBICACION y coherencia del perfil, no una vinculacion criptografica
entre ambos payloads.

[server/token-crypto.ts](../../../modules/security/server/token-crypto.ts) contiene
deriveKey (SHA-256 del secreto para AES-256), encryptToken (JSON con AES-GCM,
IV aleatorio y version autenticada) y decryptToken (null ante ausencia/fallo).
El token tiene formato version.iv.tag.ciphertext. Descifrar no prueba esquema,
expiracion ni uso unico; esas responsabilidades son de sesiones/OTP.

### Transporte, entorno y errores

| Archivo | Funciones | Responsabilidad |
| --- | --- | --- |
| [server/request-security.ts](../../../modules/security/server/request-security.ts) | assertTrustedOrigin | Coincidencia exacta de Origin con getAppOrigin; no es autenticacion |
| Mismo archivo | readJsonBody, parseJsonBody | Content-Type, limite declarado de 1 MiB, JSON y schema Zod; retorna datos transformados |
| [server/ciunac-client.ts](../../../modules/security/server/ciunac-client.ts) | ciunacRequest | Agrega x-api-key privada, no-store y timeout 15 s; preserva status 4xx, normaliza fallos y parsea JSON |
| [server/environment.ts](../../../modules/security/server/environment.ts) | requireValue, requireUrl | Exigen presencia y normalizan URLs; fallan con 503 sin exponer valores |
| Mismo archivo | getCiunacConfig, getCaptchaSecret, getOtpSessionSecret | Configuracion privada CIUNAC, CAPTCHA y secreto de al menos 32 bytes UTF-8 |
| Mismo archivo | getAppOrigin, getQ10ApiKey | Origin autorizado y credencial del catalogo Q10 consultado directamente desde servidor |
| [server/responses.ts](../../../modules/security/server/responses.ts) | handleSecurityRoute | Crea correlationId y captura errores; la accion interna debe autorizar |
| Mismo archivo | securityErrorResponse | Mensajes de allowlist, error desconocido como 503 y logging de 5xx |
| [server/security-error.ts](../../../modules/security/server/security-error.ts) | SecurityError y constructor | Conserva code/status y mensaje tecnico; no decide la respuesta por si solo |
| [server/logger.ts](../../../modules/security/server/logger.ts) | logServerError | Registra evento, correlationId, status y code, sin stack/payload/secretos |
| [server/voucher-upload-validation.ts](../../../modules/security/server/voucher-upload-validation.ts) | validateVoucherUpload | Aplica politica de voucher al validador tecnico compartido; no sube archivos |

ciunacRequest no expone el cuerpo de errores del proveedor. Un fetch fallido es
503; un 4xx externo conserva ese status con UPSTREAM_ERROR; JSON exitoso mal
formado es 502. Cuerpo vacio o JSON null devuelven null. El tipo generico no valida
el DTO y una falla al leer response.text queda para el tratamiento del consumidor.
No hay reintento automatico de lecturas ni escrituras en este cliente.

El navegador utiliza el transporte compartido browser-http y su AppError;
SecurityError es el contrato server-side. No son intercambiables: el normalizador
de rutas solo reconoce SecurityError y trata los demas fallos como 503. El cliente
clasifica por status y conserva mensaje publico/correlacion, no todos los codigos
especificos del servidor.

## 5. Recorridos completos

### Solicitar y verificar correo

```mermaid
sequenceDiagram
    participant UI as Formulario
    participant Route as Rutas OTP
    participant Google as Google siteverify
    participant OTP as otp.ts
    participant Mail as API CIUNAC mailer
    participant Cookie as session.ts
    UI->>Route: request(email, purpose, captchaToken)
    Route->>Route: Origen y schema
    Route->>Google: Verificar token con secreto privado
    Google-->>Route: success
    Route->>Cookie: Leer desafio anterior si existe
    Route->>OTP: createOtpChallenge(historial)
    OTP-->>Route: Desafio con HMAC y codigo para enviar
    Route->>Mail: type RANDOM, email, number
    Mail-->>Route: Aceptacion HTTP
    Route->>Cookie: Escribir desafio cifrado
    Route-->>UI: 202, tiempos y Set-Cookie HttpOnly
    UI->>Route: verify(email, purpose, code)
    Route->>Cookie: Leer desafio
    Route->>OTP: Verificar coincidencia y codigo
    alt Codigo correcto
        Route->>Cookie: Limpiar desafio y escribir sesion verificada
        Route-->>UI: 200, ok true
    else Codigo incorrecto con intentos disponibles
        Route->>Cookie: Guardar intentos reducidos
        Route-->>UI: 400, VERIFICATION_FAILED
    else Vencido, consumido o sin intentos
        Route->>Cookie: Limpiar desafio
        Route-->>UI: 400 o 429, error normalizado
    end
```

Los valores actuales son: codigo de 6 digitos, 5 minutos de vigencia, 5 intentos,
espera de 3 minutos para reenvio y hasta 5 envios en una ventana de 15 minutos.
Cada reenvio requiere CAPTCHA y reemplaza el desafio del navegador. El historial
se obtiene de la cookie anterior, no de un contador global por IP/email.
Al faltar el desafio o no coincidir email/proposito, la ruta rechaza antes de
comparar el codigo. Si mailer falla al solicitarlo, no se instala el nuevo desafio.

### Consultar por documento

```mermaid
sequenceDiagram
    participant UI as ConsultaForm
    participant Route as POST security/consulta
    participant Google as Google
    participant Context as consultas/server
    participant CI as API CIUNAC
    participant Page as Pagina de resultados
    UI->>Route: documento, type, captchaToken
    Route->>Google: Verificar CAPTCHA
    Route->>Context: findConsultationRequests
    Context->>CI: GET solicitudes/documento
    CI-->>Context: Lista
    Context-->>Route: Lista validada y filtrada
    alt Hay coincidencias
        Route-->>UI: ok true, found true y cookie de consulta
        UI->>Page: Navegar a resultados por documento
        Page->>Page: Comprobar sesion, tipo y documento
        Page->>Context: Cargar resultados y textos
    else Sin coincidencias
        Route-->>UI: ok true, found false sin nueva cookie
    end
```

Este flujo no verifica correo. CERTIFICADO es el contexto que excluye solicitudes
de ubicacion e incluye constancias; EXAMEN selecciona ubicacion. El schema HTTP
admite 8-12 caracteres, pero la normalizacion de consultas exige 8-9 antes de ir
a CIUNAC. La lectura inicial se repite al cargar resultados; el token de sesion
no almacena la lista. found=false no borra una cookie de consulta previa.

### Notificar una referencia guardada

```mermaid
sequenceDiagram
    participant Feature as Feature de registro
    participant Route as POST security/notifications
    participant Session as session.ts
    participant Mail as CIUNAC mailer
    participant Final as Pagina final
    Feature->>Route: type, reference ya persistida
    Route->>Session: Leer correo y proposito verificados
    Route->>Route: Exigir compatibilidad type/proposito
    Route->>Mail: type adaptado, email de sesion, user igual a reference
    alt Proveedor acepta por HTTP
        Mail-->>Route: Respuesta exitosa
        Route->>Session: Guardar comprobante cifrado
        Route-->>Feature: 202, ok true y receiptId
        Feature->>Final: Navegar con comprobante
        Final->>Session: Validar comprobante para mostrar confirmacion
    else Falla el proveedor
        Mail-->>Route: Error
        Route-->>Feature: Error normalizado, sin nuevo comprobante
        Feature->>Feature: Conservar ID y permitir reintento solo de correo
    end
```

La ruta no crea estudiante, solicitud ni voucher. El reintento exclusivo lo
coordina el feature, no la ruta de correo. CONSTANCIA exige sesion CONSTANCIA,
pero usa la plantilla CERTIFICADO al llamar a mailer. REGISTER exige NUEVO.
El comprobante confirma aceptacion HTTP, no entrega SMTP. Una respuesta perdida
puede hacer que un reintento manual envie otro correo; no hay idempotencia confirmada.

## 6. Dependencias enlazadas, sin modificarlas

| Entrada o archivo | Relacion con API/seguridad |
| --- | --- |
| [lib/api.service.ts](../../../lib/api.service.ts) | Prefijo /api/ciunac y semantica de lectura opcional/comando |
| [browser-http.ts](../../../modules/shared/infrastructure/http/browser-http.ts) | Transporte browser, same-origin, timeout y AppResult/AppError |
| [mail-api.repository.ts](../../../modules/shared/infrastructure/api/mail-api.repository.ts) | Comprueba receiptId y expone notificacion a los features |
| [email-verification-form.tsx](../../../modules/shared/components/email-verification-form.tsx) | UI comun de CAPTCHA/correo/codigo |
| [verification.tsx de alumno nuevo](../../../modules/solicitud-nuevo/components/verification.tsx) | UI propia que reutiliza cliente OTP y temporizadores |
| [consultas/server.ts](../../../modules/consultas/server.ts) | Lookup inicial y contexto de resultados; sin acceso a internals desde seguridad |
| [file-upload-validation.ts](../../../modules/shared/infrastructure/server/file-upload-validation.ts) | Presencia, metadata y firma binaria; lo consumen las politicas de archivos |
| [solicitud-certificado/server.ts](../../../modules/solicitud-certificado/server.ts) | Validador publico de solicitud y precio vigente |
| [solicitud-constancia/server.ts](../../../modules/solicitud-constancia/server.ts) | Validador publico de constancia y precio vigente |
| [solicitud-beca/server.ts](../../../modules/solicitud-beca/server.ts) | DTO, catalogos academicos/correo y politica de cinco PDF |
| [solicitud-ubicacion/server.ts](../../../modules/solicitud-ubicacion/server.ts) | Perfil, estudiante, tarifa S/ 30, duplicidad y documentos |
| [solicitud-nuevo/server.ts](../../../modules/solicitud-nuevo/server.ts) | Registro Q10: sesion NUEVO, correo y programa disponibles |

En entorno se consultan API_URL, API_KEY, API_KEY_Q10, APP_BASE_URL,
RECAPTCHA_SECRET_KEY y OTP_SESSION_SECRET. API_URL conserva fallback server-side
a NEXT_PUBLIC_API_URL. NEXT_PUBLIC_RECAPTCHA_SITE_KEY es publica y pertenece al
widget del navegador, no reemplaza a RECAPTCHA_SECRET_KEY. Los valores reales no
forman parte de esta guia ni de los comentarios.

## 7. Orden de lectura y mantenimiento

1. Elegir el endpoint en la tabla de la seccion 2 y abrir su route.ts.
2. Seguir las guardas de origen/schema y la lectura de sesion. Identificar que
   errores ocurren antes de cualquier llamada externa.
3. Para /api/ciunac, leer proxy-policy antes de proxy-validation: permiso y
   contenido son preguntas distintas.
4. Seguir solo el validador del feature seleccionado y volver a ciunacRequest.
5. Revisar el retorno: datos, ausencia, Set-Cookie o error. Leer responses.ts
   para saber que mensaje recibe el usuario.
6. Volver al cliente consumidor para entender navegacion, reintento y estado
   visual. En OTP, leer timers al final: son una ayuda de UI, no seguridad.

| Necesidad | Donde revisar primero | No olvidar |
| --- | --- | --- |
| Permitir una operacion del backend | proxy-policy y consumidor HTTP | Denegar rutas desconocidas y propositos cruzados; no exponer mailer generico |
| Cambiar campos de una solicitud | API publica server del feature y su schema | No duplicar DTO completo en seguridad; mantener contrato externo |
| Cambiar tipo/tamano de archivo | Politica del archivo y validador compartido; preflight multipart del BFF | Extension, MIME, firma y diferencia entre tamano del body y del archivo |
| Cambiar vigencia/intentos/reenvio OTP | otp.ts, respuesta request y session.ts | Contadores browser dependen de tiempos devueltos; cookie y codigo tienen TTL distintos |
| Cambiar cookies | Definiciones y helpers de session.ts | Nombres, path y atributos afectan todos los consumidores; no convertirlas en storage cliente |
| Cambiar mensajes de error | PUBLIC_MESSAGES en responses.ts | No devolver error.message tecnico ni payload del proveedor |
| Cambiar destino/template de correo | notifications y request OTP | Destinatario de notificacion procede de sesion, no del body; conservar adaptacion legacy |
| Agregar endpoint | Route Handler y handleSecurityRoute | El wrapper no autoriza: declarar guardas, contrato, efectos, consumidores y pruebas |

No crear una nueva clase, capa o service por agregar un comentario o endpoint.
Los comentarios explican responsabilidades y motivos no obvios; esta guia explica
el recorrido. Los contratos detallados siguen en api-contracts, no se copian aqui
todos los schemas de negocio.

## 8. Limites conocidos, no resueltos en esta entrega

- Una sesion de consulta valida no demuestra propiedad de cada certificado o
  constancia digital: falta comparar el recurso con el DNI server-side. El BFF
  comprueba tipo de sesion; una comprobacion cliente no reemplaza autorizacion.
- CAPTCHA y documento permiten consultar, no autentican al titular del DNI.
- Notificaciones verifica proposito y email, no que la referencia pertenezca a
  esa sesion. La aceptacion digital permite un boolean y fecha del cliente;
  no atribuirle una marca de tiempo autoritativa.
- OTP almacena intentos/envios en cookie. Borrarla o restaurar una copia antigua
  limita las garantias de cuota y uso unico; no hay estado duradero contra replay.
- readJsonBody limita Content-Length declarado, no bytes realmente consumidos.
  El upload exige Content-Length y revisa despues el File real; no es un parser
  multipart streaming ni una prueba de propiedad de las URLs cargadas.
- Upload repite parte de metadata en BFF y validador tecnico. Se documenta,
  no se elimina: cambiarlo podria alterar codigos/status de error existentes.
- El cliente browser espera 15 s; cada llamada CIUNAC dispone de 15 s, CAPTCHA
  de 10 s, y algunas operaciones encadenan varias llamadas. El timeout cliente
  no demuestra que una escritura no ocurrio. No reintentar creaciones a ciegas.
- La verificacion CAPTCHA exige success=true pero no compara hostname por su
  cuenta. La configuracion de dominios del proveedor sigue siendo relevante.
- no-store protege las lecturas frente a cache de fetch; no elimina datos de
  historial del navegador, URLs de descarga externas o registros de infraestructura.

## 9. Pruebas y verificacion de esta entrega

Suites de referencia:

- [Unitarias de seguridad](../../../tests/unit/security): OTP, politica del proxy y voucher.
- [Contratos de rutas de seguridad](../../../tests/integration/security-route-contracts.test.ts): cookies, consulta, OTP y notificacion.
- [Integracion del proxy](../../../tests/integration/ciunac-proxy-route.test.ts): permisos, email, tipo, precio y validadores.
- [Fronteras HTTP/seguridad](../../../tests/integration/http-and-security-boundaries.test.ts): CAPTCHA, cifrado, entorno y errores.
- [Transporte browser](../../../tests/integration/browser-http.test.ts): headers, ausencia y propagacion de errores.

Las pruebas usan proveedores simulados y configuracion aislada, no credenciales
reales ni llamadas de produccion. Un test de control local no prueba una garantia
server-side de propiedad que aun no existe.

Esta entrega solo agrega comentarios a 23 archivos TypeScript y documentacion.
La comparacion del AST sin comentarios con la captura previa confirma equivalencia
del codigo. Las siete suites dirigidas pasan: **147/147 pruebas**.
Lint y type-check correctos. Las 51 funciones exportadas de API/seguridad tienen
comentario de responsabilidad. Se verificaron 95 enlaces locales de la guia y
sus cuatro documentos de entrada, sin destinos inexistentes ni bloques Markdown
sin cerrar. Los cuatro diagramas Mermaid se revisaron como codigo; no se
renderizaron, porque no hay renderer local instalado.

git diff --check correcto, con advertencias LF/CRLF de la configuracion del repo.
No se repitieron build ni E2E completos: la equivalencia del AST confirma que
esta entrega no cambia el codigo ejecutable. No se actualizaron dependencias,
variables de entorno, contratos HTTP ni validadores de negocio.

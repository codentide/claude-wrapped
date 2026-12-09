# Claude Wrapped

Tu año con Claude Code contado como un story al estilo Spotify Wrapped, en español: horas, racha, herramientas, modelos, tu palabra del año, groserías, karma, `rm -rf` y tu arquetipo. Claude escribe los remates a partir de tus números y todo se abre como un único HTML local.

## Instalar

En Claude Code:

```
/plugin marketplace add codentide/claude-wrapped
/plugin install wrapped@codentide
```

Y después:

```
/wrapped:claude-wrapped-2026
```

Requiere Node 20 o superior.

Para recibir las versiones nuevas sin hacer nada: `/plugin` → Marketplaces → `codentide` → activar la actualización automática. Si no, actualiza a mano con `/plugin marketplace update codentide`.

## Privacidad

- Todo corre en tu máquina. El HTML no usa internet (CSP `default-src 'none'`) y no manda datos a ningún lado.
- El script lee `~/.claude` en modo solo lectura y saca **solo números agregados** a `stats.json`. Claude lee ese archivo, nunca tus conversaciones.
- Al empezar, la skill te pregunta si incluir dos slides privadas: tu batalla del año (el nombre de una tarea) y tu momento más bochornoso (uno de tus mensajes). La respuesta recomendada es sí, y aun así quedan solo en tu HTML local. Con `--no-private` no pregunta y no las incluye.
- Los nombres de tus skills y comandos propios nunca aparecen.
- La tarjeta para compartir (botón **Guardar imagen**) lleva solo números y tu arquetipo.

## Historial incompleto

Claude Code borra los logs viejos según `cleanupPeriodDays` en `~/.claude/settings.json` (30 días por defecto). El plugin avisa si tu historial está recortado; no cambia la configuración.

## Uso sin el plugin

```
node plugins/claude-wrapped/bin/wrapped.mjs --open        # tu Wrapped con textos de plantilla
node plugins/claude-wrapped/bin/wrapped.mjs --demo --open # datos de ejemplo
```

Detalles del CLI y del formato de `stats.json`: [plugins/claude-wrapped/README.md](plugins/claude-wrapped/README.md).

## Licencia

MIT. Fuentes, formas, librería de export y obras de arte de terceros: [THIRD_PARTY_NOTICES.md](plugins/claude-wrapped/THIRD_PARTY_NOTICES.md).

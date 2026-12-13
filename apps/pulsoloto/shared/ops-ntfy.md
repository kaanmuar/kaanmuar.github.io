# PulsoLoto ops — paging con ntfy

Documentación para operaciones (ola W5). Los journeys **no** llaman a la red; esto es la guía para humanos en incidentes.

## Tema

- **Tópico:** `pulsoloto-ops`
- **URL pública (suscribir):** `https://ntfy.sh/pulsoloto-ops`
- **Publicar (ejemplo):** `curl -d "mensaje" https://ntfy.sh/pulsoloto-ops`

## Cuándo paginar

| Severidad | Acción |
|-----------|--------|
| Kill switch activado (`pl.kill.v1` / admin W6) | Publicar en `pulsoloto-ops` + activar banner en app |
| Catálogo / scraper caído > 15 min | Mensaje `system` + enlace al runbook |
| Pago Pro (Wompi) error rate alto | Mensaje con txn sample (sin PII) |

## Formato sugerido del mensaje

```
[PulsoLoto] INCIDENCIA — <título corto>
Estado: investigando | mitigado | resuelto
Impacto: generación | hub | pagos
Acción: kill switch ON/OFF
```

## Relación con la app

- **In-app:** `PulsoIncidence` lee `pl.kill.v1` (demo local / admin futuro).
- **Push FCM (W7):** mismas categorías que `PulsoAlerts` (`draw_reminder`, `system`, `rg`, `marketing`).
- **GoAlert:** en producción, enrutar `pulsoloto-ops` a guardia vía webhook ntfy → GoAlert (config fuera de repo).

## Prueba manual (opcional)

```bash
curl -H "Title: PulsoLoto test" -d "Ping desde runbook W5" https://ntfy.sh/pulsoloto-ops
```

No ejecutar en CI ni en `npm test:wave5`.
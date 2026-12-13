# PulsoLoto Maestro flows (W14)

End-to-end UI checks for the ritual path (onboarding or `localStorage` bootstrap → home → optional generate).

## Prerequisites

- [Maestro CLI](https://docs.maestro.dev) (Java 17+)
- Static web root served on **8810** (default `npm run serve` from `apps/pulsoloto`)

## Run from `apps/pulsoloto`

```bash
npm run serve
# separate terminal:
maestro test maestro/flows/pulsoloto-ritual.yaml
```

### Options (env)

| Variable | Default | Effect |
|----------|---------|--------|
| `PL_BASE` | `http://127.0.0.1:8810` | App origin |
| `PL_BOOTSTRAP` | `0` | `1` = seed `localStorage` via `evalScript` and reload (skip tap onboarding) |
| `PL_MAESTRO_GEN` | `0` | `1` = tap **Generar mi semilla** after home assertions |

Examples:

```bash
PL_BOOTSTRAP=1 maestro test maestro/flows/pulsoloto-ritual.yaml
PL_BOOTSTRAP=1 PL_MAESTRO_GEN=1 maestro test maestro/flows/pulsoloto-ritual.yaml
```

## Capacitor

`appId` in the flow matches `capacitor/capacitor.config.json` (`co.pulsoloto.app`) for native runs after `npx @capacitor/cli sync`. Local smoke uses `openLink` against the dev server.

Native scaffold hints: `bash scripts/capacitor-scaffold.sh` (no npm install in CI).
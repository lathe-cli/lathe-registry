# SmartX CloudTower (`occtl`)

This recipe generates the unofficial `occtl` CLI and agent Skill for SmartX CloudTower 4.9. This project is not affiliated with, endorsed by, or supported by SmartX. The pinned OpenAPI specification in `specs/sources.yaml` and the overlay in `overlays/tower.yaml` are the source of truth.

## Module

The `tower` module covers 577 operations across 130 resource groups. The overlay sets `{}` as the default body for list queries and adds flags for pagination and name filters. It also formats CPU frequencies and byte counts in tables.

The four read-only workflows return the following JSON results.

| Command | Result |
| --- | --- |
| `occtl cluster-overview -o json` | An object with `clusters`, `hosts`, and `vms` arrays of up to 20 items each. |
| `occtl locate-vm --cluster prod --vm web-01 -o json` | An array of VMs named `web-01` in the `prod` cluster. |
| `occtl snapshot-prep --vm web-01 -o json` | An object with a `vm` array of VMs named `web-01` and a `snapshots` array of their snapshots. |
| `occtl cluster-health -o json` | An object with up to 20 clusters in `clusters` and up to 20 active alerts (`ended: false`) in `alerts`. |

## Authentication

For 573 operations, CloudTower uses the raw session token as an API key in the `Authorization` header without a `Bearer` prefix. Three operations are public (`Login`, `CreateRootUser`, and `GetApiVersion`). `GetResourceChanges` (`GET /v2/api/resource-changes`) uses HTTP Basic authentication.

Set `OCCTL_HOST` to the CloudTower URL without `/v2/api`. Export `OCCTL_USERNAME` and `OCCTL_PASSWORD` before you run the example. Use `LDAP` for directory accounts or `LOCAL` for local accounts. The example reads the password from the environment and sends the login JSON through standard input.

```sh
export OCCTL_HOST="https://tower.example.com"

jq -n '{username: env.OCCTL_USERNAME, password: env.OCCTL_PASSWORD, source: "LDAP"}' \
  | occtl user login --file - -o json \
  | jq -r '.data.token' \
  | occtl auth login --hostname "$OCCTL_HOST" --auth-type apikey --with-token
```

The `user login` command calls `POST /v2/api/login`. The `auth login` command tests the token with `POST /v2/api/get-my-info` and requires a nonempty `id`. Run `occtl auth status --hostname "$OCCTL_HOST" -o json` to inspect the active host and credential source.

## Install the Skill

The generated binary embeds the `occtl` agent Skill. Install the Skill for your user scope with one command.

```sh
occtl skill install --scope user --agent codex --yes
```

Pass `--scope project` to install into the current repository. Pass `--dry-run` to preview the target paths before writing files.

## Agent workflow

Find operations with `search`. Inspect each operation with `commands show`. Use `--body-path` to explore nested filters.

```sh
occtl commands --json
occtl search "vm snapshot" --json
occtl commands show vmsnapshot create-vm-snapshot --json
occtl commands show vm get-vms --body-path where.cluster --json
```

Read `auth.required`, `mutation`, and `dry_run` from `commands show` before you execute an operation. For operations with `mutation: write`, use `--dry-run` to preview the HTTP method, URL, and JSON body. The preview sends no request.

## Upgrading

When SmartX publishes a new specification, update `pinned_tag` and its `as of` date in `specs/sources.yaml`. Run `node scripts/gate.mjs --recipes cloudtower` to make sure that all 577 operations, the overlay, and the smoke search still pass. If an upstream operation renames or removes a curated field, update `overlays/tower.yaml`.

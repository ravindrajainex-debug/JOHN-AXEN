# Backup Manifest — 2026-12-06

## File

`John_Axen_Backup_2026-12-06.zip`

## Included

- `src/` application code, assets, and static mobile preview
- `scripts/serve.ps1`
- `sources/` supplied CDR/PDF logo references
- root `assets/` logo copies
- `README.md`, `PROJECT.md`
- QA, deployment, image, and AI automation handover documents (at the backup archive root)
- `.gitignore` and `.env.example`

## Not included intentionally

- Passwords, API keys, payment secrets, or provider credentials
- Customer browser localStorage/session data
- Database dump — no database exists in this demo
- Private production uploads — no production storage exists

## Restore verification

The archive was extracted into a separate temporary directory and its core
`src/index.html`, JavaScript, styles, assets, and server script were checked.
The handover documents are restored at the archive root.
Run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/serve.ps1 -Port 8787
```

Then open `http://127.0.0.1:8787/`.

For production, a real backup must additionally include a database dump,
object-storage version/export, provider configuration, and encrypted secret
references. A scheduled retention policy cannot be configured until hosting,
database, and storage accounts are supplied.

# SLA Insights - Zabbix SLA & Availability Reporting Platform

SLA Insights is a modern, lightweight, full-stack enterprise platform that integrates with Zabbix (7.0 LTS and compatible versions) via its native JSON-RPC API to provide centralized SLA reporting, availability analytics, and SLA source-of-truth mapping.

## Key Features

- **Centralized SLA Reporting**: Track SLO targets vs achieved SLIs, uptime, downtime, excluded downtimes, and error budgets.
- **SLA Source-of-Truth Mapping**: Resolve end-to-end monitoring topology: SLA → Service → Child Services → Problem Tags → Triggers → Items → Hosts.
- **Availability Reporting**: Reconstruct host and trigger availability percentage with horizontal progress bars and expandable outage details.
- **Report Exports**: Download comprehensive reports in Excel (.xlsx) and CSV formats.
- **Local Authentication & Role-Based Access**: Platform Admin and Admin roles with secure password hashing and first-login password change enforcement.
- **Zabbix API Integration**: Connect to multiple Zabbix servers with connection testing and token authentication.
- **Audit Logging**: Immutable security event trail.

## Deployment via Docker Compose

1. Clone or copy the repository to your Ubuntu VM.
2. Run the application stack using Docker Compose:

```bash
docker compose up -d --build
```

3. Access the platform in your browser at `http://<your-vm-ip>:3000`.

## Default First-Login Credentials

- **Username**: `admin`
- **Password**: `Admin@123`
- **Role**: Platform Admin (Forces password change on first login)

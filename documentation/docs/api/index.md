# API Reference

Switchboard exposes a REST API through the Customer API service (port 3000).

The [Customer API OpenAPI 3.1 specification](https://github.com/cryptuon/switchboard/blob/main/packages/services/customer-api/openapi.yaml) lists the routes, request schemas and responses. The service does not provide fee estimates or a WebSocket endpoint.

## Base URL

Use the service root, such as `http://localhost:3000` for local development. The paths below include their prefixes.

## Authentication

The service currently sets up routes before initializing authentication. It skips the conditional `/auth` routes and uses the unauthenticated fallback for deployment and customer creation. Token refresh returns 501 even when the auth routes are mounted and a refresh token is supplied.

## Quick Reference

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Check service health |
| GET | `/metrics` | Read Prometheus metrics when enabled |
| GET | `/info` | Read service information |
| POST | `/auth/register` | Register a user (conditional) |
| POST | `/auth/login` | Sign in (conditional) |
| POST | `/auth/refresh` | Request token refresh (conditional, unimplemented) |
| POST | `/api/v1/deploy` | Start a deployment |
| GET | `/api/v1/deploy/{deploymentId}/status` | Check deployment status |
| GET | `/api/v1/chains` | List chains |
| GET | `/api/v1/transactions` | List transactions |
| GET | `/api/v1/metrics/streaming` | Read streaming metrics |
| GET | `/api/v1/billing/plans` | List plans when Stripe is configured |
| POST | `/api/v1/billing/customers` | Create a customer when Stripe is configured |

## Response Format

Core Engine returns the following JSON envelopes for application requests. Service information, health, metrics and rate limit responses use separate schemas.

### Success Response

```json
{
  "success": true,
  "data": {
    // Response data
  }
}
```

### Error Response

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human readable message"
  }
}
```

## Rate Limiting

The Customer API limits requests under `/api`. A 429 response includes `retryAfter` in seconds.

## Pagination

Use `GET /api/v1/transactions?page=1&limit=20` to request a page of transactions. The response contains records in `data.data` and page information in `data.pagination`.

## Next Steps

- [Authentication](authentication.md) - Learn about API authentication
- [Endpoints](endpoints.md) - Detailed endpoint documentation

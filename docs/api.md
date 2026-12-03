# Wild West Bank API: Interface Document for Clearinghouses

## Document Overview

Welcome to Wild West Bank 🤠! We're excited to work with you. This document will help you connect with our bank so that you can submit requests of withdrawals or deposits on behalf of your customers. We are assuming that you have previously been authorized to do business with us.

## URL

`https://<your-function-id>.lambda-url.<region>.on.aws/`

The original deployment's URL is not published here. Deploy your own copy (see the README) and use its Lambda function URL.

Request contract:

- Method: `POST`
- Header: `Content-Type: application/json`
- Field names are case-sensitive and must match exactly as documented.

## Parameters

- `cch_name`: Clearinghouse name assigned by Wild West Bank 🤠. (string, required)
- `cch_token`: Clearinghouse token assigned by Wild West Bank 🤠. (string, required)
- `account_holder_name`: Customer account holder full name (must match exactly, including spaces, for example `Pecos Bill`). (string, required)
- `account_number`: Customer account number. (string, required)
- `transaction_type`: Must be `withdrawal` or `deposit`. (string, required)
- `card_type`: Must be `credit` or `debit`. (string, required)
- `amount`: Transaction amount (for example, `150.75`). Must be numeric and greater than or equal to `0`. (string or number, required)

## Authentication and Security

Whenever you make any requests, you must include your clearinghouse name (`cch_name`) and clearinghouse token (`cch_token`) in the request body so we can authenticate the transaction.

All requests must be sent over HTTPS.

## Example

Here is an example POST using curl:

```bash
curl -X POST "$LAMBDA_URL" \
  -H "Content-Type: application/json" \
  -d '{
    "cch_name": "sample_cch",
    "cch_token": "replace-me",
    "account_holder_name": "Pecos Bill",
    "account_number": "1234567890",
    "transaction_type": "withdrawal",
    "card_type": "debit",
    "amount": "150.75"
  }'
```

## Response

The API responds with a JSON structure:

```json
{
  "statusCode": 200,
  "headers": {
    "Content-Type": "application/json"
  },
  "body": "{\"message\":\"Approved.\"}"
}
```

The `body` field is a JSON string — parse it in your client to access `message`.

HTTP status codes:

- `200` — transaction approved
- `400` — transaction declined (funds or bank/card info)
- `401` — clearinghouse not authorized (invalid `cch_name`/`cch_token`)
- `500` — internal server error

The `message` field will always be exactly one of these four strings:

- `Approved.`
- `Declined - Insufficient Funds.`
- `Declined - Invalid Bank or Card Information.`
- `Error - Clearinghouse not authorized.`

## Request Processing Order

The API processes requests in this order:

1. Parse request body.
2. Validate required fields are present.
3. Authenticate `cch_name` and `cch_token`.
4. Validate account exists and transaction inputs are valid.
5. Process transaction and update balances in the database.

## Behavior Rules

- `withdrawal + debit`: deduct from checking balance.
- `withdrawal + credit`: increase credit used.
- `deposit + debit`: add to checking balance.
- `deposit + credit`: reduce credit used.

